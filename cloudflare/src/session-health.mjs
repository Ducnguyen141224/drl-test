import {fetchIuh,parseEvents,EVENTS} from './iuh.mjs';

export const EXPIRY_CHECKS=3,EXPIRY_GAP_MS=30000,RECOVERY_MS=15*60000,RECOVERY_GAP_MS=5*60000;
// Never store response HTML, cookies, URLs, credentials or raw exceptions here.
function sample(upstream,parsed,originalCookie){
  const region=upstream.response.headers.get('x-bot-relay-region')||'',trace=upstream.response.headers.get('x-bot-relay-request')||'';
  return {status:upstream.response.status,page:upstream.pathname===EVENTS?'events':upstream.pathname==='/login.html'?'login':'other',table:parsed.hasTable===true,login:parsed.hasLogin===true,cookieChanged:upstream.cookie!==originalCookie,relayRegion:/^[a-z]{3}[0-9]$/u.test(region)?region:null,relayRequest:/^[a-zA-Z0-9:=-]{1,160}$/u.test(trace)?trace:null};
}
function classify(upstream,parsed){
  if(upstream.response.ok&&parsed.hasTable&&!parsed.hasLogin)return 'ready';
  if((upstream.response.ok||[401,403].includes(upstream.response.status))&&!parsed.hasTable&&(parsed.hasLogin||upstream.pathname==='/login.html'))return 'login_required';
  return 'unknown';
}
export async function inspectSession(cookie,env,{request=fetchIuh,parse=parseEvents,retry=true}={}){
  let upstream,parsed;
  try{upstream=await request(EVENTS,cookie,{},env);parsed=await parse(upstream.response);}catch{return {outcome:'unknown',samples:[{error:'fetch_unavailable'}]};}
  const samples=[sample(upstream,parsed,cookie)];let outcome=classify(upstream,parsed);
  if(outcome==='login_required'&&retry){
    // Retry the ORIGINAL cookie; an unauthenticated response may rotate/delete it.
    try{
      upstream=await request(EVENTS,cookie,{},env);parsed=await parse(upstream.response);
      samples.push(sample(upstream,parsed,cookie));outcome=classify(upstream,parsed);
    }catch{samples.push({error:'retry_unavailable'});outcome='unknown';}
  }
  return {outcome,upstream,parsed,samples};
}
export function sessionHealth(previous,session,observation,now=Date.now()){
  const old=previous?.binding===session.expires?previous:{binding:session.expires,negativeChecks:0,history:[],recoveries:0};
  const next={...old,lastOutcome:observation.outcome,lastObservedAt:now,history:[...(old.history||[]),{at:now,outcome:observation.outcome,samples:observation.samples}].slice(-16)};
  if(observation.outcome==='login_required'){
    if(!old.negativeChecks||now-old.lastNegativeAt>=EXPIRY_GAP_MS){
      next.negativeChecks=Math.min(EXPIRY_CHECKS,(old.negativeChecks||0)+1);next.lastNegativeAt=now;
    }
    next.firstNegativeAt=old.negativeChecks?old.firstNegativeAt:now;
  }else{
    if(observation.outcome==='ready'&&old.negativeChecks)next.recoveries=(old.recoveries||0)+1;
    next.negativeChecks=0;next.lastNegativeAt=0;next.firstNegativeAt=0;
  }
  next.confirmed=next.negativeChecks>=EXPIRY_CHECKS;
  return next;
}
export function publicSessionHealth(value){
  if(!value)return null;
  const {binding,...safe}=value;return safe;
}
