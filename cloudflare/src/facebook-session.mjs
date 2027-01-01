import {validateFacebookCookie} from '../../src/facebook-session.js';
import {seal,unseal} from './crypto-login.mjs';
import {sql,get,put} from './storage.mjs';

export async function saveFacebookSession(env,input,now=Date.now()){
  let cookie;
  try{cookie=validateFacebookCookie(input?.cookie);}catch{return {error:'Phiên Facebook không hợp lệ; hãy đăng nhập tài khoản dành cho bot trong cửa sổ riêng.',status:400};}
  if(!Number.isFinite(input.expires)||input.expires<=now||input.expires>now+30*86400000+60000)return {error:'Thời hạn phiên Facebook không hợp lệ.',status:400};
  const account=cookie.match(/(?:^|; )c_user=(\d+)/u)[1];
  const metadata={savedAt:new Date(now).toISOString(),expires:input.expires,accountHint:'…'+account.slice(-4),verified:false};
  const encrypted=await seal({purpose:'facebook-session',expires:input.expires,cookie},env.SESSION_KEY);
  await env.DB.batch([put(env,'facebookSession',encrypted),put(env,'facebookSessionStatus',metadata),
    put(env,'facebookPace',{nextAt:0,lastAt:now,guardUntil:0,guardReason:null,guardStrikes:0,alertedAt:null}),
    // Retry sources after a newly selected account is supplied; never reset seen IDs.
    sql(env,"UPDATE kv SET value=json_set(value,'$.nextAt',0,'$.failures',0) WHERE key LIKE 'facebook:%'")]);
  return {stored:true,...metadata};
}
export async function loadFacebookSession(env){
  const saved=await get(env,'facebookSession');
  if(!saved)return {cookie:'',state:'not_configured'};
  try{const session=await unseal(saved,env.SESSION_KEY,'facebook-session');return {cookie:session.cookie,state:'stored'};}
  catch{return {cookie:'',state:'expired'};}
}
export async function deleteFacebookSession(env){
  await sql(env,"DELETE FROM kv WHERE key IN ('facebookSession','facebookSessionStatus')").run();
  return {removed:true};
}

export async function createFacebookPair(env,accountId,now=Date.now()){
  if(typeof accountId!=='string'||!/^\d{1,30}$/u.test(accountId))return {error:'Cần chọn đúng tài khoản Facebook dành cho bot.',status:400};
  const pair={id:crypto.randomUUID(),accountId,expires:now+15*60000};
  await put(env,'facebookPair',pair).run();
  return {token:await seal({purpose:'facebook-pair',...pair},env.SESSION_KEY),expires:pair.expires,accountHint:'…'+accountId.slice(-4)};
}

export async function syncFacebookSession(env,token,input){
  let pair,cookie;
  try{pair=await unseal(token,env.SESSION_KEY,'facebook-pair');}catch{return {error:'Liên kết đồng bộ đã hết hạn hoặc không hợp lệ.',status:401};}
  try{cookie=validateFacebookCookie(input?.cookie);}catch{return {error:'Hãy đăng nhập đầy đủ tài khoản Facebook dành cho bot.',status:400};}
  const account=cookie.match(/(?:^|; )c_user=(\d+)/u)[1];
  if(account!==pair.accountId)return {error:'Đây không phải tài khoản Facebook đã chọn. Chưa lưu hoặc thay đổi phiên.',status:409};
  const now=Date.now();
  if(!Number.isFinite(input.expires)||input.expires<=now||input.expires>now+30*86400000+60000)return {error:'Thời hạn phiên không hợp lệ.',status:400};
  const claim={id:pair.id,accountId:pair.accountId,expires:pair.expires};
  const claimed=await sql(env,"DELETE FROM kv WHERE key='facebookPair' AND value=? RETURNING key",JSON.stringify(claim)).first();
  if(!claimed)return {error:'Liên kết đồng bộ đã được sử dụng hoặc thay thế.',status:409};
  return saveFacebookSession(env,{cookie,expires:input.expires});
}
