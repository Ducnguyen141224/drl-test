// Read-only diagnosis. No login, ticket creation, state mutation or Telegram send.
// Secrets, cookies and response HTML stay in memory and are never printed.
import fs from 'node:fs/promises';
import {unseal} from '../src/crypto-login.mjs';
import {fetchIuh,EVENTS} from '../src/iuh.mjs';
const config=JSON.parse(await fs.readFile(new URL('../wrangler.json',import.meta.url),'utf8'));
const secrets=JSON.parse(await fs.readFile(new URL('../.private/cloud-secrets.json',import.meta.url),'utf8'));
const auth=await fs.readFile(`${process.env.APPDATA}/xdg.config/.wrangler/config/default.toml`,'utf8');
const token=auth.match(/^oauth_token\s*=\s*"([^"\r\n]+)"/mu)?.[1];
const result=await fetch(`https://api.cloudflare.com/client/v4/accounts/${config.account_id}/d1/database/${config.d1_databases[0].database_id}/query`,{method:'POST',headers:{authorization:`Bearer ${token}`,'content-type':'application/json'},body:JSON.stringify({sql:"SELECT key,value FROM kv WHERE key IN ('state','session'); SELECT until_ms FROM leases WHERE id='cron';"}),signal:AbortSignal.timeout(15000)});
const data=await result.json();if(!result.ok||!data.success)throw Error(`D1 read HTTP ${result.status}`);
const values=Object.fromEntries(data.result[0].results.map(r=>[r.key,JSON.parse(r.value)]));
const state=values.state||{};
console.log(JSON.stringify({at:new Date().toISOString(),state:{checkedAt:state.checkedAt,attemptedAt:state.attemptedAt,lastError:state.lastError,pendingNotices:state.pending?.length||0},leaseActive:(data.result[1].results[0]?.until_ms||0)>Date.now()}));
let cookie;
try{const session=await unseal(values.session,secrets.SESSION_KEY,'cookie');cookie=session.cookie;console.log(JSON.stringify({storedSessionDecrypts:true,localEnvelopeExpiresAt:new Date(session.expires).toISOString()}));}
catch{console.log(JSON.stringify({storedSessionDecrypts:false}));}
async function classify(label,path,cookieValue){
  const start=Date.now();
  try{
    const page=await fetchIuh(path,cookieValue),html=await page.response.text();
    console.log(JSON.stringify({label,status:page.response.status,path:page.pathname,elapsedMs:Date.now()-start,bodyLength:html.length,contentType:page.response.headers.get('content-type'),hasExpectedTable:/<table\b[^>]*\bclass\s*=\s*["'][^"']*\btblDoanvien\b/iu.test(html),hasPasswordInput:/<input\b[^>]*\btype\s*=\s*["']?password\b/iu.test(html),loginLinkPresent:/(?:href|action)\s*=\s*["'][^"']*login\.html/iu.test(html),scriptRedirectToLogin:/(?:location(?:\.href)?|location\.replace|location\.assign)[^\n<>]{0,200}login/iu.test(html),cookieChanged:cookieValue!==page.cookie}));
  }catch(error){console.log(JSON.stringify({label,elapsedMs:Date.now()-start,errorName:error.name,errorCode:error.cause?.code||null}));}
}
if(cookie!==undefined){
  await classify('local-with-saved-cloud-cookie',EVENTS,cookie);
  try{
    const r=await fetch(`https://${config.name}.iuh-cloudflare-probe.workers.dev/admin/preflight`,{method:'POST',headers:{authorization:`Bearer ${secrets.ADMIN_SECRET}`,'content-type':'application/json'},body:JSON.stringify({cookie}),redirect:'error',signal:AbortSignal.timeout(40000)});
    const d=await r.json();console.log(JSON.stringify({label:'cloud-read-only-preflight',status:r.status,authenticated:d.authenticated??null,eventCount:d.eventCount??null,genericFailure:Boolean(d.error)}));
  }catch(error){console.log(JSON.stringify({label:'cloud-read-only-preflight',errorName:error.name}));}
}
await classify('local-without-cookie',EVENTS,'');
await classify('local-login-page','/login.html','');
