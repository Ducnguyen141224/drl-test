import {assessFacebookPost,formatFacebookNotification} from '../../src/facebook-events.js';
import {verifyFacebookRegistration} from './registration.mjs';
export const LIMITS=Object.freeze({cron:1500,facebook:1500,facebookLink:1500,command:1000,ownerCommand:100,ownerLogin:10,auth:60,delivery:3000,ownerDelivery:200,loginDelivery:60,cleanup:500,subscribers:100,groups:5,outbox:1000,publicOutbox:900,ownerOutbox:980,userCommands:20,userCooldownMs:5000,ownerCooldownMs:3000,loginCooldownMs:30000});
export const sql=(env,text,...args)=>env.DB.prepare(text).bind(...args);
export async function get(env,key,fallback=null){const r=await sql(env,'SELECT value FROM kv WHERE key=?',key).first();return r?JSON.parse(r.value):fallback;}
export const put=(env,key,value)=>sql(env,'INSERT INTO kv(key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value',key,JSON.stringify(value));
export function budgetQuery(env,kind){
  const limit=LIMITS[kind]; if(!limit)throw Error('budget kind');
  return sql(env,`INSERT INTO budget(kind,day,n) VALUES (?,?,1) ON CONFLICT(kind) DO UPDATE SET day=excluded.day,n=CASE WHEN budget.day=excluded.day THEN budget.n+1 ELSE 1 END WHERE budget.day<>excluded.day OR budget.n<? RETURNING n`,kind,new Date().toISOString().slice(0,10),limit);
}
export async function budget(env,kind){return Boolean(await budgetQuery(env,kind).first());}
export async function enqueue(env,id,chat,text,{login=false}={}){
  const owner=String(chat)===String(env.OWNER_CHAT_ID),priority=owner?(login?2:1):0;
  const capacity=priority===2?LIMITS.outbox:priority===1?LIMITS.ownerOutbox:LIMITS.publicOutbox;
  return sql(env,`INSERT OR IGNORE INTO outbox(id,chat,text,priority) SELECT ?,?,?,? WHERE (SELECT count(*) FROM outbox)<?`,id,String(chat),text.slice(0,4000),priority,capacity).run();
}
export async function telegram(env,method,payload){
  const r=await fetch(`https://api.telegram.org/bot${env.TELEGRAM_TOKEN}/${method}`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(payload),signal:AbortSignal.timeout(8000),redirect:'manual'});
  if(r.status>=300&&r.status<400){await r.body?.cancel();throw Error('Telegram redirect rejected');}
  const data=await r.json();
  if(!r.ok||!data.ok){const e=Error('Telegram request failed');e.code=data.error_code;e.retryAfter=Math.min(3600,Math.max(60,data.parameters?.retry_after||60));throw e;}
  return data.result;
}
export function messagePayload(row){
  const payload={chat_id:row.chat,text:row.text,link_preview_options:{is_disabled:true}};
  const link=row.text.match(/https:\/\/[^\s]+\/login#ticket=[^\s]+/u);
  if(link){
    const label='Mở trang đăng nhập IUH';
    payload.text=row.text.slice(0,link.index)+label+row.text.slice(link.index+link[0].length);
    // Telegram offsets use UTF-16 code units, the same as JS string indices.
    payload.entities=[{type:'text_link',offset:link.index,length:label.length,url:link[0]}];
  }
  return payload;
}
export async function drain(env){
  // Small, bounded delivery batches fit the Free CPU/subrequest budget.
  const allowed=new Set([2,1,0]),registrations=new Map();let sent=0,formChecks=0;
  // Six sends plus up to three skips for exhausted priority budgets.
  for(let i=0;i<9&&sent<6&&allowed.size;i++){
    const now=Date.now(),priorities=[2,1,0].map(p=>allowed.has(p)?p:-1);
    const candidate=await sql(env,"SELECT id,priority FROM outbox WHERE priority IN (?,?,?) AND due<=? ORDER BY priority DESC,due,CASE WHEN chat LIKE '-%' THEN 0 ELSE 1 END LIMIT 1",...priorities,now).first();if(!candidate)break;
    if(candidate.id.startsWith('fb-reg:')){
      const digest=candidate.id.split(':')[1],prefix='fb-reg:'+digest+':';
      let verification=registrations.get(digest);
      if(!verification){
        const post=await get(env,'fb-registration:'+digest);
        const recheck=post?assessFacebookPost(post,{now,allowFormPointsCheck:post.pointsSource==='form'}):null;
        const validPost=Boolean(recheck&&(recheck.post||(post.pointsSource==='form'&&recheck.candidateForFormPoints&&post.pointsEvidence)));
        if(!validPost)verification={status:'invalid'};
        else if(post.registrationVerification?.status==='open'&&now-Date.parse(post.registrationVerification.checkedAt)<60000)verification=post.registrationVerification;
        else if(formChecks<1&&await budget(env,'facebookLink')){
          formChecks++;verification=await verifyFacebookRegistration(post,{now});
          if(verification.status==='open'){
            const refreshed={...post,pointsEvidence:verification.pointsEvidence||post.pointsEvidence,pointsSource:verification.pointsSource||post.pointsSource,registrationUrl:verification.url,registrationVerification:verification};
            await env.DB.batch([put(env,'fb-registration:'+digest,refreshed),sql(env,'UPDATE outbox SET text=? WHERE substr(id,1,?)=?',formatFacebookNotification(refreshed),prefix.length,prefix)]);
          }
        }else verification={status:'deferred'};
        registrations.set(digest,verification);
      }
      if(verification.status!=='open'){
        const stopped=['invalid','closed','expired','not_registration','title_mismatch','no_confirmed_training_points'].includes(verification.status);
        await sql(env,'UPDATE outbox SET due=? WHERE substr(id,1,?)=?',stopped?Number.MAX_SAFE_INTEGER:now+15*60000,prefix.length,prefix).run();continue;
      }
    }
    const kind=candidate.priority===2?'loginDelivery':candidate.priority===1?'ownerDelivery':'delivery';
    if(!await budget(env,kind)){allowed.delete(candidate.priority);continue;}
    const row=await sql(env,'UPDATE outbox SET due=?,attempts=attempts+1 WHERE id=? AND due<=? RETURNING *',now+120000,candidate.id,now).first(); if(!row)continue;
    sent++;
    try{await telegram(env,'sendMessage',messagePayload(row));await sql(env,'DELETE FROM outbox WHERE id=?',row.id).run();}
    catch(e){
      if(e.code===403){await env.DB.batch([sql(env,String(row.chat).startsWith('-')?"UPDATE kv SET value=json_remove(value,?) WHERE key='groups'":'UPDATE subscribers SET active=0 WHERE chat=?',String(row.chat).startsWith('-')?'$.'+JSON.stringify(String(row.chat)):row.chat),sql(env,'DELETE FROM outbox WHERE chat=?',row.chat)]);}
      else if(row.attempts>=5){await sql(env,'UPDATE outbox SET due=? WHERE id=?',Number.MAX_SAFE_INTEGER,row.id).run();}
      else {await sql(env,'UPDATE outbox SET due=? WHERE id=?',Date.now()+Math.max(e.retryAfter||60,60*2**row.attempts)*1000,row.id).run();}
    }
  }
}
