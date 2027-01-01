import {IUH_FACEBOOK_PAGES,assessFacebookPost,diffFacebookPosts,formatFacebookNotification,REGISTRATION_FILTER_VERSION} from '../../src/facebook-events.js';
import {sql,get,put,budgetQuery,drain,LIMITS} from './storage.mjs';
import {approvedGroups} from './groups.mjs';
import {loadFacebookSession} from './facebook-session.mjs';
import {verifyFacebookRegistration} from './registration.mjs';

export const FACEBOOK_MIN_GAP_MS=2*60*1000;
export const FACEBOOK_MAX_GAP_MS=3*60*1000;
export const FACEBOOK_QUIET_START_VN=0;
export const FACEBOOK_QUIET_END_VN=6;
export const FACEBOOK_PRIORITY_INTERVAL_MS=60*60*1000;
export const FACEBOOK_STANDARD_INTERVAL_MS=90*60*1000;
export const FACEBOOK_MAX_BACKOFF_MS=12*3600*1000;
export const FACEBOOK_INTERVAL_MS=FACEBOOK_STANDARD_INTERVAL_MS;
const PAGE_JITTER_MS=5*60*1000;
const GUARD_ALERT_COOLDOWN_MS=6*3600*1000;
const PRIORITY_SLUGS=new Set([
  'doanthanhnien.iuh',
  'hoisinhvienIUH',
  'FEET.IUH',
  'doankhoathuongmaivadulich.iuh',
  'doanhoikhoacntt.iuh',
  'dknn.iuh',
  'doanhoikhoacongnghenhietlanh',
  'doictxhiuh',
  'fceiuh',
  'doankhoacokhi.iuh',
]);
const BROWSER_HEADERS={
  accept:'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'accept-language':'vi-VN,vi;q=0.9,en-US;q=0.8,en;q=0.7',
  'user-agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'sec-fetch-dest':'document',
  'sec-fetch-mode':'navigate',
  'sec-fetch-site':'none',
  'sec-fetch-user':'?1',
  'upgrade-insecure-requests':'1',
};
const MAX_BODY=5000000,MAX_SCRIPT=1500000;
const slugOf=page=>{const parts=new URL(page.url).pathname.split('/').filter(Boolean);return parts[0]==='groups'?'group-'+parts[1]:parts[0];};
const keyOf=page=>'facebook:'+slugOf(page);
const sourceIntervalMs=page=>PRIORITY_SLUGS.has(slugOf(page))?FACEBOOK_PRIORITY_INTERVAL_MS:FACEBOOK_STANDARD_INTERVAL_MS;
export const isQuietHoursVn=(now=Date.now())=>{
  const vnHour=new Date(now+7*3600000).getUTCHours();
  return vnHour>=FACEBOOK_QUIET_START_VN&&vnHour<FACEBOOK_QUIET_END_VN;
};
const vnTimeText=ms=>new Date(ms+7*3600000).toISOString().slice(0,16).replace('T',' ')+' (giờ VN)';
const timestamp=value=>{
  if(typeof value==='number'){
    const time=new Date(value<1e12?value*1000:value);
    return Number.isFinite(time.getTime())?time.toISOString():null;
  }
  if(typeof value!=='string'||!value.trim())return null;
  const time=Date.parse(value);return Number.isFinite(time)?new Date(time).toISOString():null;
};

// Parse only public structured post objects, never page descriptions, comments or scripts as code.
function storyLinks(message,story){
  const links=[];
  for(const range of message?.ranges||[]){const entity=range.entity||{};const url=entity.url||entity.external_url||entity.web_link?.url;if(typeof url==='string')links.push({url,offset:range.offset,length:range.length});}
  const stack=[story.attachments,story.comet_sections?.content?.story?.attachments];let visited=0;
  while(stack.length&&visited++<300&&links.length<20){const node=stack.pop();if(!node||typeof node!=='object')continue;
    const context=typeof node.title==='string'?node.title:node.title?.text||node.description?.text||'';
    const url=node.external_url||node.url||node.target?.external_url||node.target?.url;
    if(typeof url==='string'&&context)links.push({url,context});
    for(const child of Object.values(node))if(child&&typeof child==='object')stack.push(child);
  }
  return links.slice(0,20);
}

function extractData(root,page){
  const stack=[root],posts=[],formCandidates=[],observations=[],disqualified=[];const reasons={};let visited=0,publicPostCount=0;
  while(stack.length&&visited++<20000&&posts.length<30){
    const value=stack.pop();if(!value||typeof value!=='object')continue;
    const type=value['@type']||value.__typename;
    if(type==='Comment'||type==='User')continue;
    const structured=['SocialMediaPosting','BlogPosting','Article'].includes(type);
    const story=type==='Story'&&(value.post_id||value.url||value.permalink_url);
    if(structured||story){
      const content=value.comet_sections?.content?.story||value;
      const id=value.post_id;
      const url=value.permalink_url||value.url||(id?`${page.url}/posts/${id}`:null);
      const rawUrl=typeof url==='string'?url:url?.['@id'];
      const message=content.message||value.message;
      const text=structured?(value.articleBody||value.text||value.description):message?.text;
      // Require an actual post permalink, not a page URL with a keyword in its description.
      let permalink=false;try{const u=new URL(rawUrl);permalink=u.protocol==='https:'&&['www.facebook.com','facebook.com','m.facebook.com'].includes(u.hostname)&&!u.username&&!u.password&&!u.port&&(/\/(?:posts|videos)\/[\w-]+\/?$/u.test(u.pathname)||(/\/(?:story|permalink)\.php$/u.test(u.pathname)&&u.searchParams.has('story_fbid')));}catch{}
      if(permalink&&typeof text==='string'){
        publicPostCount++;
        const raw={text:text.slice(0,20001),url:rawUrl,page:page.name,postedAt:timestamp(value.creation_time||value.datePublished||content.creation_time),links:storyLinks(message,value)};
        const assessed=assessFacebookPost(raw,{allowFormPointsCheck:true});reasons[assessed.reason]=(reasons[assessed.reason]||0)+1;
        if(assessed.post)posts.push(assessed.post);
        else if(assessed.candidateForFormPoints&&formCandidates.length<10)formCandidates.push(assessed.candidateForFormPoints);
        else disqualified.push(rawUrl);
        if(observations.length<25)observations.push({...raw,reason:assessed.reason,candidate:assessed.post||null,formCandidate:assessed.candidateForFormPoints||null});
      }
      // A nested shared post/comment is not a separate post published by this page.
      continue;
    }
    for(const [key,child] of Object.entries(value))if(!['comments','feedback','attachments','recommended_posts'].includes(key)&&child&&typeof child==='object')stack.push(child);
  }
  return {posts:diffFacebookPosts([],posts),formCandidates:diffFacebookPosts([],formCandidates),publicPostCount,observations,disqualified,reasons};
}
export const postsFromData=(root,page)=>extractData(root,page).posts;

export async function readFacebookPage(response,page,{audit=false}={}){
  if(!response.ok){
    let outcome=response.status===429?'rate_limited':'http_error',redirectTarget=null;
    if(response.status>=300&&response.status<400){
      outcome='redirect_blocked';
      try{const target=new URL(response.headers.get('location'),page.url);redirectTarget=target.origin+target.pathname;if(['facebook.com','www.facebook.com'].includes(target.hostname)){
        if(/^\/checkpoint/u.test(target.pathname))outcome='checkpoint_required';
        else if(/^\/(?:login|privacy\/consent)/u.test(target.pathname))outcome='login_required';
        else if(/^\/unsupportedbrowser/u.test(target.pathname))outcome='browser_required';
      }}catch{}
    }
    await response.body?.cancel();return {posts:[],outcome,httpStatus:response.status,redirectTarget};
  }
  if(!/text\/html/iu.test(response.headers.get('content-type')||'')){await response.body?.cancel();return {posts:[],outcome:'unsupported_content'};}
  const posts=[],formCandidates=[],observations=[],disqualified=[];const reasons={};let script='',size=0,total=0,overflow=false,publicPostCount=0,maxScript=0,parsedScripts=0;
  const parser=new HTMLRewriter().on('script[type="application/ld+json"], script[type="application/json"]',{
    element(){script='';size=0;},
    text(chunk){
      size+=chunk.text.length;
      maxScript=Math.max(maxScript,size);
      if(size<=MAX_SCRIPT)script+=chunk.text;
      if(chunk.lastInTextNode&&size<=MAX_SCRIPT){
        if(/"(?:Story|SocialMediaPosting|BlogPosting|Article)"/u.test(script))try{
          const parsed=extractData(JSON.parse(script),page);parsedScripts++;posts.push(...parsed.posts);formCandidates.push(...parsed.formCandidates);publicPostCount+=parsed.publicPostCount;
          disqualified.push(...parsed.disqualified);if(audit)observations.push(...parsed.observations);
          for(const [reason,count] of Object.entries(parsed.reasons))reasons[reason]=(reasons[reason]||0)+count;
        }catch{}
        script='';size=0;
      }
    }
  }).transform(response);
  const reader=parser.body.getReader();
  try{while(true){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>MAX_BODY){overflow=true;await reader.cancel();break;}}}finally{reader.releaseLock();}
  const diagnostics={bytesRead:total,maxScriptChars:maxScript,parsedScripts,publicPosts:publicPostCount,filterReasons:reasons};
  if(overflow)return {posts:[],formCandidates:[],outcome:'response_too_large',diagnostics};
  return {posts:diffFacebookPosts([],posts).slice(0,25),formCandidates:diffFacebookPosts([],formCandidates).slice(0,10),outcome:publicPostCount?'ready':'no_public_posts',diagnostics,disqualified,...(audit?{observations:observations.slice(0,25)}:{})};
}

async function verifyPost(env,post,now){
  if(!await budgetQuery(env,'facebookLink').first())return {status:'budget_exceeded'};
  return verifyFacebookRegistration(post,{now});
}

export async function auditFacebookSource(env,index=0){
  if(!Number.isInteger(index)||index<0||index>=IUH_FACEBOOK_PAGES.length)return {error:'Invalid source',status:400};
  if(!await budgetQuery(env,'facebook').first())return {budgetExceeded:true};
  const source=IUH_FACEBOOK_PAGES[index],session=await loadFacebookSession(env);
  const read=await readFacebookPage(await fetchPublicPage(source,session.cookie),source,{audit:true});
  const observations=[];let checks=0;
  for(const observation of read.observations||[]){
    const target=observation.candidate||observation.formCandidate;
    const verification=target&&checks++<2?await verifyPost(env,target,Date.now()):null;
    observations.push({...observation,verification});
  }
  return {source,index,outcome:read.outcome,httpStatus:read.httpStatus||null,redirectTarget:read.redirectTarget||null,diagnostics:read.diagnostics,observations,readOnly:true};
}

async function fetchPublicPage(page,cookie=''){
  const signal=AbortSignal.timeout(8000),allowed=new URL(page.url);
  let address=page.url+'/',seen=new Set();
  for(let hop=0;hop<3;hop++){
    const response=await fetch(address,{headers:{...BROWSER_HEADERS,...(cookie?{cookie}:{})},redirect:'manual',signal});
    if(response.status<300||response.status>=400)return response;
    let target;try{target=new URL(response.headers.get('location'),address);}catch{return response;}
    // Allow only normal canonical redirects for this exact public page. Login,
    // checkpoint, other pages/hosts and credential-bearing URLs remain closed.
    if(hop===2||target.protocol!=='https:'||target.hostname!==allowed.hostname||target.port||target.username||target.password||target.pathname.replace(/\/+$/u,'').toLowerCase()!==allowed.pathname.toLowerCase()||seen.has(target.href))return response;
    await response.body?.cancel();seen.add(address);address=target.href;
  }
}

export async function facebookStatus(env,now=Date.now()){
  const rows=(await sql(env,"SELECT key,value FROM kv WHERE key IN ('facebookPace','facebookSessionStatus') OR key LIKE 'facebook:%'").all()).results;
  const states=Object.fromEntries(rows.map(r=>[r.key,JSON.parse(r.value)]));
  const session=states.facebookSessionStatus||null;
  const pace=states.facebookPace||{};
  const guarded=Boolean(pace.guardUntil&&pace.guardUntil>now);
  return {
    session:session?{stored:true,...session}:{stored:false},
    intervalMinutes:FACEBOOK_INTERVAL_MS/60000,
    pacing:{
      profile:'fast_guarded',
      minGapMinutes:FACEBOOK_MIN_GAP_MS/60000,
      maxGapMinutes:FACEBOOK_MAX_GAP_MS/60000,
      quietHoursVn:'00:00-06:00',
      quietNow:isQuietHoursVn(now),
      priorityIntervalMinutes:FACEBOOK_PRIORITY_INTERVAL_MS/60000,
      standardIntervalMinutes:FACEBOOK_STANDARD_INTERVAL_MS/60000,
      maxBackoffHours:FACEBOOK_MAX_BACKOFF_MS/3600000,
      nextAllowedAt:pace.nextAt||null,
      guarded,
      guardReason:guarded?pace.guardReason:null,
      guardUntil:guarded?pace.guardUntil:null,
      guardStrikes:pace.guardStrikes||0,
    },
    pages:IUH_FACEBOOK_PAGES.map(page=>{
      const state=states[keyOf(page)]||{};
      return {name:page.name,url:page.url,priority:PRIORITY_SLUGS.has(slugOf(page)),outcome:state.outcome||'not_checked',checkedAt:state.checkedAt||null,lastSuccessAt:state.lastSuccessAt||null,nextAt:state.nextAt||null,postCount:state.filterVersion===REGISTRATION_FILTER_VERSION?state.posts?.length||0:0,pending:state.filterVersion===REGISTRATION_FILTER_VERSION?state.pending?.length||0:0,httpStatus:state.httpStatus||null,filterReasons:state.filterReasons||{},linkChecks:state.filterVersion===REGISTRATION_FILTER_VERSION?state.linkChecks||[]:[]};
    }),
  };
}

export async function pollFacebook(env,{now=Date.now(),force=false,deliver=true}={}){
  if(env.FREE_ONLY!=='true')return {active:false};
  await sql(env,"INSERT OR IGNORE INTO leases VALUES ('facebook',0)").run();
  const until=now+120000;
  if(!await sql(env,"UPDATE leases SET until_ms=? WHERE id='facebook' AND until_ms<=? RETURNING id",until,now).first())return {busy:true};
  try{
    // Re-read after obtaining the lease: simultaneous scans cannot share stale state.
    const rows=(await sql(env,"SELECT key,value FROM kv WHERE key IN ('active','facebookCursor','facebookPace','groups') OR key LIKE 'facebook:%'").all()).results;
    const values=Object.fromEntries(rows.map(row=>[row.key,JSON.parse(row.value)]));
    if(!values.active)return {active:false};
    const pace=values.facebookPace||{};
    if(!force){
      if(pace.guardUntil&&pace.guardUntil>now)return {guarded:true,guardReason:pace.guardReason,guardUntil:pace.guardUntil};
      if(isQuietHoursVn(now))return {quietHours:true,resumeAtVn:'06:00'};
      if(pace.nextAt&&pace.nextAt>now)return {paced:true,nextAt:pace.nextAt};
    }
    const cursor=values.facebookCursor||0;
    let selected,state,index;
    for(let offset=0;offset<IUH_FACEBOOK_PAGES.length;offset++){
      index=(cursor+offset)%IUH_FACEBOOK_PAGES.length;selected=IUH_FACEBOOK_PAGES[index];state=values[keyOf(selected)]||{};
      if(force||!state.nextAt||state.nextAt<=now)break;
      selected=null;
    }
    if(!selected)return {notDue:true};
    if(!await budgetQuery(env,'facebook').first())return {budgetExceeded:true};
    let result;
    try{
      const session=await loadFacebookSession(env);
      const response=await fetchPublicPage(selected,session.cookie);
      result=await readFacebookPage(response,selected);
    }catch{result={posts:[],outcome:'fetch_error'};}
    const verified=[],linkChecks=[];let verificationBudget=2;
    const toVerify=[...(result.posts||[]),...(result.formCandidates||[])].slice(0,2);
    for(const post of toVerify){
      verificationBudget--;const verification=await verifyPost(env,post,now);linkChecks.push({post:post.url,title:post.title,sourceRegistrationUrl:post.sourceRegistrationUrl,...verification});
      if(verification.status==='open')verified.push({...post,pointsEvidence:verification.pointsEvidence||post.pointsEvidence,pointsSource:verification.pointsSource||post.pointsSource||'post',registrationUrl:verification.url,registrationVerification:verification,registrationKey:post.id+'|'+post.sourceRegistrationUrl});
    }
    result.posts=verified;
    const checkedAt=new Date(now).toISOString(),ready=result.outcome==='ready';
    const failures=ready?0:Math.min(6,(state.failures||0)+1);
    const baseInterval=sourceIntervalMs(selected);
    const pageJitter=ready?Math.floor(Math.random()*PAGE_JITTER_MS):0;
    const nextPageAt=ready?now+baseInterval+pageJitter:now+Math.min(FACEBOOK_MAX_BACKOFF_MS,baseInterval*2**Math.max(0,failures-1));
    const next={...state,filterVersion:REGISTRATION_FILTER_VERSION,outcome:result.outcome,httpStatus:result.httpStatus||null,redirectTarget:result.redirectTarget||null,checkedAt,failures,filterReasons:result.diagnostics?.filterReasons||{},nextAt:nextPageAt};
    const gapMs=FACEBOOK_MIN_GAP_MS+Math.floor(Math.random()*(FACEBOOK_MAX_GAP_MS-FACEBOOK_MIN_GAP_MS+1));
    const activeGuard=Boolean(pace.guardUntil&&pace.guardUntil>now);
    const nextPace={nextAt:now+gapMs,lastAt:now,guardUntil:activeGuard?pace.guardUntil:0,guardReason:activeGuard?pace.guardReason:null,guardStrikes:0,alertedAt:activeGuard?(pace.alertedAt||null):null};
    let guardAlert=null;
    if(ready){
      nextPace.guardUntil=0;nextPace.guardReason=null;nextPace.guardStrikes=0;nextPace.alertedAt=null;
    }else if(result.outcome==='checkpoint_required'){
      nextPace.guardStrikes=1;
      nextPace.guardUntil=Math.max(nextPace.guardUntil,now+24*3600000);
      nextPace.guardReason='checkpoint_required';
      guardAlert=`⚠️ Facebook yêu cầu checkpoint trên tài khoản phụ. Bot đã tự tạm dừng quét Facebook đến ${vnTimeText(nextPace.guardUntil)} để bảo vệ tài khoản.\nHãy kiểm tra tài khoản trên trình duyệt, đồng bộ lại phiên mới hoặc gửi /resume để mở lại. Luồng IUH vẫn chạy bình thường.`;
    }else if(result.outcome==='login_required'){
      const strikes=(pace.guardStrikes||0)+1;
      nextPace.guardStrikes=strikes;
      if(strikes>=2){
        nextPace.guardUntil=Math.max(nextPace.guardUntil,now+12*3600000);
        nextPace.guardReason='login_required';
        guardAlert=`⚠️ Facebook yêu cầu đăng nhập ${strikes} lần liên tiếp. Bot đã tự tạm dừng quét Facebook đến ${vnTimeText(nextPace.guardUntil)} để tránh làm khóa tài khoản.\nĐồng bộ lại phiên mới hoặc gửi /resume để mở lại. Luồng IUH vẫn chạy bình thường.`;
      }
    }else if(result.outcome==='rate_limited'){
      const strikes=(pace.guardStrikes||0)+1;
      nextPace.guardStrikes=strikes;
      if(strikes>=2){
        nextPace.guardUntil=Math.max(nextPace.guardUntil,now+6*3600000);
        nextPace.guardReason='rate_limited';
        guardAlert=`⚠️ Facebook trả HTTP 429 (giới hạn tần suất) ${strikes} lần liên tiếp. Bot đã tự tạm dừng quét Facebook đến ${vnTimeText(nextPace.guardUntil)} để bảo vệ tài khoản.\nLuồng IUH vẫn chạy bình thường.`;
      }
    }
    // First successful read is a baseline. A failed/empty read never erases history.
    if(ready){
      const known=state.registrationSeen||[];
      const fresh=state.initialized?result.posts.filter(post=>!known.includes(post.registrationKey)):[];
      const rejected=new Set(result.disqualified||[]);
      const previous=state.filterVersion===REGISTRATION_FILTER_VERSION?(state.pending||[]).filter(post=>{
        if(rejected.has(post.url))return false;
        const recheck=assessFacebookPost(post,{now,allowFormPointsCheck:post?.pointsSource==='form'});
        return Boolean(recheck.post||(post?.pointsSource==='form'&&recheck.candidateForFormPoints));
      }):[];
      const pending=diffFacebookPosts([], [...previous,...fresh]);
      if(pending.length>40)return {backlogFull:true,page:slugOf(selected)};
      next.pending=pending;next.posts=result.posts;next.initialized=true;next.lastSuccessAt=checkedAt;
      next.seen=[...new Set([...result.posts.map(p=>p.id),...(state.seen||[])])].slice(0,500);
      next.registrationSeen=[...new Set([...result.posts.map(post=>post.registrationKey),...known])].slice(0,500);
    }
    if(state.filterVersion!==REGISTRATION_FILTER_VERSION&&!ready)next.pending=[];
    let deliverableKey=null;
    if(next.pending?.length){
      const post=next.pending[0],fresh=verified.find(item=>item.registrationKey===post.registrationKey);
      if(fresh){next.pending[0]=fresh;deliverableKey=fresh.registrationKey;}
      else if(verificationBudget>0){
        const verification=await verifyPost(env,post,now);linkChecks.push({post:post.url,status:verification.status});
        if(verification.status==='open'){next.pending[0]={...post,pointsEvidence:verification.pointsEvidence||post.pointsEvidence,pointsSource:verification.pointsSource||post.pointsSource||'post',registrationUrl:verification.url,registrationVerification:verification};deliverableKey=post.registrationKey;}
        else if(['closed','expired','title_mismatch','not_registration','no_confirmed_training_points'].includes(verification.status))next.pending.shift();
        else next.pending[0]={...post,registrationVerification:{status:'unverified'}};
      }else next.pending[0]={...post,registrationVerification:{status:'unverified'}};
    }
    const subscribers=(await sql(env,'SELECT chat FROM subscribers WHERE active=1 LIMIT ?',LIMITS.subscribers).all()).results.map(row=>row.chat);
    const groups=approvedGroups(values.groups||{}).map(group=>group.id);
    const recipients=[...new Set([String(env.OWNER_CHAT_ID),...groups,...subscribers])];
    const queue=await sql(env,'SELECT count(*) AS n FROM outbox').first();
    const count=deliverableKey&&next.pending?.[0]?.registrationKey===deliverableKey?Math.min(1,Math.floor(Math.max(0,LIMITS.publicOutbox-queue.n)/recipients.length),next.pending.length):0;
    const writes=[];
    for(const post of (next.pending||[]).splice(0,count)){
      const text=formatFacebookNotification(post);
      const digest=[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(post.registrationKey)))].map(byte=>byte.toString(16).padStart(2,'0')).join('');
      writes.push(put(env,'fb-registration:'+digest,post));
      // The state advance and recipient fanout commit together. Group revocations win at commit.
      writes.push(sql(env,"INSERT OR IGNORE INTO outbox(id,chat,text,priority) SELECT ?||':'||recipient.value,recipient.value,?,CASE WHEN recipient.value=? THEN 1 ELSE 0 END FROM json_each(?) AS recipient WHERE recipient.value NOT LIKE '-%' OR EXISTS(SELECT 1 FROM kv WHERE key='groups' AND json_type(kv.value,'$.'||json_quote(CAST(recipient.value AS TEXT))) IS NOT NULL)",'fb-reg:'+digest,text,String(env.OWNER_CHAT_ID),JSON.stringify(recipients)));
    }
    next.linkChecks=linkChecks;
    if(guardAlert&&(!pace.alertedAt||now-pace.alertedAt>GUARD_ALERT_COOLDOWN_MS)){
      const alertId='fb-guard:'+nextPace.guardReason+':'+Math.floor(now/GUARD_ALERT_COOLDOWN_MS);
      writes.push(sql(env,'INSERT OR IGNORE INTO outbox(id,chat,text,priority) SELECT ?,?,?,2 WHERE (SELECT count(*) FROM outbox)<?',alertId,String(env.OWNER_CHAT_ID),guardAlert.slice(0,4000),LIMITS.outbox));
      nextPace.alertedAt=now;
    }
    writes.push(put(env,keyOf(selected),next),put(env,'facebookCursor',(index+1)%IUH_FACEBOOK_PAGES.length),put(env,'facebookPace',nextPace));
    await env.DB.batch(writes);
    if(deliver)await drain(env);
    const guardedNow=Boolean(nextPace.guardUntil&&nextPace.guardUntil>now);
    return {page:slugOf(selected),outcome:next.outcome,httpStatus:next.httpStatus,redirectTarget:next.redirectTarget,posts:result.posts.length,queued:count,pending:(next.pending||[]).length,linkChecks,guarded:guardedNow,guardReason:guardedNow?nextPace.guardReason:null,...(result.diagnostics?{diagnostics:result.diagnostics}:{})};
  }finally{await sql(env,"UPDATE leases SET until_ms=0 WHERE id='facebook' AND until_ms=?",until).run();}
}
