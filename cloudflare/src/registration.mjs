import {fold,registrationUrl,pointsEvidence,REGISTRATION_FILTER_VERSION} from '../../src/facebook-events.js';

const ignored=new Set('dang ky ki tham gia thamdu form phieu don google forms cho cac sinh vien trong tai nam truong iuh thong bao quyen loi diem ren luyen ghi nhan duoc se cong han ngay chuong trinh hoat dong nhung cua voi va khi ban doan hoi khoa dai hoc nghiep thanh pho chi minh'.split(' '));
const generic=new Set('hoi thao toa dam cuoc thi tap huan su kien du thi'.split(' '));
function matchesEvent(post,title){
  const words=value=>new Set(fold(value).match(/[a-z0-9]{3,}/gu)?.filter(word=>!ignored.has(word))||[]);
  const source=words(post.title+' '+post.content.slice(0,1200)),target=words(title);
  const sourceYears=post.title.match(/\b20\d{2}\b/gu)||[],targetYears=title.match(/\b20\d{2}\b/gu)||[];
  if(sourceYears.length&&targetYears.length&&!sourceYears.some(year=>targetYears.includes(year)))return false;
  const overlap=[...target].filter(word=>source.has(word)&&!/^\d+$/u.test(word));
  return overlap.length>=2&&overlap.some(word=>/[a-z]/u.test(word)&&!generic.has(word));
}

async function inspectForm(response,url,{allowEvidenceSubmit=false}={}){
  if(response.status===401||response.status===403){await response.body?.cancel();return {status:'requires_login',httpStatus:response.status};}
  if(!response.ok){await response.body?.cancel();return {status:'unavailable',httpStatus:response.status};}
  if(!/text\/html/iu.test(response.headers.get('content-type')||'')){await response.body?.cancel();return {status:'unsupported_content'};}
  let title='',body='',skip=0,hasForm=false,questions=0,size=0,overflow=false;
  const addBreak=()=>{if(!skip&&body.length<60000)body+='\n';};
  const document=new HTMLRewriter()
    .on('title',{text(chunk){if(title.length<500)title+=chunk.text;}})
    .on('body',{text(chunk){if(!skip&&body.length<60000)body+=chunk.text;}})
    .on('script,style',{element(element){skip++;element.onEndTag(()=>skip--);}})
    .on('div,p,li,tr,h1,h2,h3,h4,section',{element(element){addBreak();element.onEndTag(addBreak);}})
    .on('br',{element(){addBreak();}})
    .on('form',{element(element){try{const action=new URL(element.getAttribute('action'),url);if(action.hostname==='docs.google.com'&&/\/formResponse$/u.test(action.pathname)&&(element.getAttribute('method')||'get').toLowerCase()==='post')hasForm=true;}catch{}}})
    .on('input:not([type="hidden"]),textarea,select,[role="listitem"],[role="radiogroup"]',{element(){questions++;}})
    .transform(response);
  const reader=document.body.getReader();
  try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>1000000){overflow=true;await reader.cancel();break;}}}finally{reader.releaseLock();}
  const text=fold(body),heading=title.replace(/\s+/gu,' ').trim().slice(0,300);
  if(/no longer accepting responses|not accepting responses|form has been closed|bieu mau.{0,40}(?:khong con|ngung|khong).{0,30}nhan (?:cau tra loi|phan hoi)|da dong (?:bieu mau|dang ky)/u.test(text))return {status:'closed',title:heading};
  if(overflow)return {status:'response_too_large'};
  if(/you need permission|request access|ban can co quyen|you need to sign in|can dang nhap de (?:dien|tra loi)/u.test(text))return {status:'requires_login',title:heading};
  const blockedHeading=allowEvidenceSubmit
    ?/\b(?:khao sat|danh gia|phan hoi|diem danh|check.?in|quyen gop|ung ho|nhan giay chung nhan)\b/u
    :/\b(?:khao sat|danh gia|phan hoi|binh chon|vote|diem danh|check.?in|quyen gop|ung ho|nhan giay chung nhan)\b/u;
  if(blockedHeading.test(fold(heading)))return {status:'not_registration',title:heading};
  if(!hasForm||!questions)return {status:'unverified_form',title:heading};
  const formPoints=pointsEvidence(body);
  return {status:'open',title:heading,...(formPoints?{pointsEvidence:formPoints}:{})};
}

// Never submit a form or forward the Facebook session to registration providers.
export async function verifyFacebookRegistration(post,{now=Date.now()}={}){
  if(post?.filterVersion!==REGISTRATION_FILTER_VERSION||post.registrationCandidates?.length!==1)return {status:'not_a_candidate'};
  if(post.deadline?.expires<=now)return {status:'expired'};
  let url=registrationUrl(post.sourceRegistrationUrl);
  if(!url)return {status:'unsupported_link'};
  const sourceUrl=url,signal=AbortSignal.timeout(6000);
  try{
    for(let hop=0;hop<=3;hop++){
      const response=await fetch(url,{method:'GET',headers:{accept:'text/html','user-agent':'IUH-Activity-Link-Check/1.0'},redirect:'manual',credentials:'omit',signal});
      if(response.status>=300&&response.status<400){
        const location=response.headers.get('location');await response.body?.cancel();
        let next;try{next=new URL(location,url);}catch{return {status:'invalid_redirect'};}
        if(next.hostname==='accounts.google.com')return {status:'requires_login'};
        if(next.hostname==='docs.google.com'&&/\/closedform\/?$/u.test(next.pathname))return {status:'closed'};
        const allowed=registrationUrl(next.href);if(!allowed)return {status:'redirect_rejected'};
        if(hop===3)return {status:'redirect_limit'};
        url=allowed;continue;
      }
      // Microsoft Forms requires client rendering; do not label it verified from a shell.
      if(new URL(url).hostname!=='docs.google.com'){await response.body?.cancel();return {status:'requires_browser'};}
      const inspected=await inspectForm(response,url,{allowEvidenceSubmit:Boolean(post.isEvidenceSubmission)});
      if(inspected.status!=='open')return {...inspected,sourceUrl};
      if(!matchesEvent(post,inspected.title))return {status:'title_mismatch',title:inspected.title,sourceUrl};
      const needsFormPoints=!post.pointsEvidence||post.pointsSource==='form';
      if(needsFormPoints&&!inspected.pointsEvidence)return {status:'no_confirmed_training_points',title:inspected.title,sourceUrl};
      return {...inspected,url,sourceUrl,checkedAt:new Date(now).toISOString(),...(needsFormPoints?{pointsEvidence:inspected.pointsEvidence,pointsSource:'form'}:{})};
    }
  }catch{return {status:'unavailable'};}
}

export async function verifiedFacebookPost(post,options){
  const verification=await verifyFacebookRegistration(post,options);
  if(verification.status!=='open')return null;
  return {...post,pointsEvidence:verification.pointsEvidence||post.pointsEvidence,pointsSource:verification.pointsSource||post.pointsSource||'post',registrationUrl:verification.url,registrationVerification:verification,registrationKey:post.id+'|'+post.sourceRegistrationUrl};
}
