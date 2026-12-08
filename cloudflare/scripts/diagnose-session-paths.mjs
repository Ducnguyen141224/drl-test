// Read-only comparison. Cookie is decrypted in memory, never printed or written.
import fs from 'node:fs/promises';
import {unseal} from '../src/crypto-login.mjs';
import {fetchIuh,EVENTS,isLoginRefresh} from '../src/iuh.mjs';
import {requestIuh} from '../../vercel-relay/src/relay.mjs';
import {makeIuhAgent} from '../../vercel-relay/src/tls.mjs';
const config=JSON.parse(await fs.readFile(new URL('../wrangler.json',import.meta.url),'utf8'));
const secrets=JSON.parse(await fs.readFile(new URL('../.private/cloud-secrets.json',import.meta.url),'utf8'));
const relay=JSON.parse(await fs.readFile(new URL('../../vercel-relay/.private/relay-secrets.json',import.meta.url),'utf8'));
const auth=await fs.readFile(`${process.env.APPDATA}/xdg.config/.wrangler/config/default.toml`,'utf8');
const token=auth.match(/^oauth_token\s*=\s*"([^"\r\n]+)"/mu)?.[1];if(!token)throw Error('Wrangler login required');
const reply=await fetch(`https://api.cloudflare.com/client/v4/accounts/${config.account_id}/d1/database/${config.d1_databases[0].database_id}/query`,{method:'POST',headers:{authorization:`Bearer ${token}`,'content-type':'application/json'},body:JSON.stringify({sql:'SELECT key,value FROM kv WHERE key IN (?,?)',params:['session','sessionRecovery']}),signal:AbortSignal.timeout(15000)});
const data=await reply.json();if(!reply.ok||!data.success)throw Error('D1 read unavailable');
const values=Object.fromEntries(data.result[0].results.map(r=>[r.key,JSON.parse(r.value)]));
const saved=values.session||(values.sessionRecovery?.until>Date.now()?values.sessionRecovery.saved:null);
if(!saved){console.log(JSON.stringify({hasCookie:false,requiresLogin:true}));}else{
const session=await unseal(saved,secrets.SESSION_KEY,'cookie'),agent=makeIuhAgent();
function summary(label,status,html,headers){
  const refresh=[...html.matchAll(/<meta\b[^>]*>/giu)].some(([tag])=>/http-equiv\s*=\s*['"]?refresh\b/iu.test(tag)&&isLoginRefresh(tag.match(/\bcontent\s*=\s*(["'])(.*?)\1/iu)?.[2]));
  return {label,at:new Date().toISOString(),status,bytes:Buffer.byteLength(html),hasTable:/<table\b[^>]*\bclass\s*=\s*["'][^"']*\btblDoanvien\b/iu.test(html),hasPassword:/<input\b[^>]*\btype\s*=\s*["']?password\b/iu.test(html),loginRefresh:refresh,relayTrace:headers?.get('x-bot-relay-request')||null};
}
async function cloud(label){
  try{const r=await fetchIuh(EVENTS,session.cookie,{},relay);console.log(JSON.stringify({...summary(label,r.response.status,await r.response.text(),r.response.headers),cookieChanged:r.cookie!==session.cookie}));}
  catch{console.log(JSON.stringify({label,error:'relay_unavailable'}));}
}
try{
  console.log(JSON.stringify({hasCookie:true,source:values.session?'active':'bounded-recovery',savedAt:new Date(session.expires-365*86400000).toISOString()}));
  await cloud('relay-before');
  try{
    // Identical Node HTTPS code and headers as the deployed relay, different network.
    const r=await requestIuh({path:EVENTS,method:'GET',headers:{cookie:session.cookie}},{agent});
    console.log(JSON.stringify(summary('direct-same-node-client',r.status,Buffer.from(r.body,'base64').toString('utf8'))));
  }catch{console.log(JSON.stringify({label:'direct-same-node-client',error:'direct_unavailable'}));}
  await cloud('relay-after');
}finally{agent.destroy();}
}
