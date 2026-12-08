import fs from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {subscriptionGuard} from '../deploy/plan.mjs';
const root=new URL('../.private/',import.meta.url),proofFile=new URL('azure-live.json',root);
// Invalidate a previous result before starting: a failed check cannot leave a
// fresh-looking success record that would permit a later Worker switch.
await fs.mkdir(root,{recursive:true});
await fs.writeFile(proofFile,JSON.stringify({ok:false,checkedAt:new Date().toISOString()}));
try{
  const config=JSON.parse(await fs.readFile(new URL('relay-secrets.json',root),'utf8'));
  const billing=JSON.parse(await fs.readFile(new URL('subscription-proof.json',root),'utf8'));
  subscriptionGuard(billing.subscription,billing.subscriptionId);
  const billingAge=Date.now()-Date.parse(billing.checkedAt);
  if(billing.endpoint!==config.IUH_RELAY_URL||!Number.isFinite(billingAge)||billingAge< -60000||billingAge>1800000)throw Error('Fresh student subscription preflight required');
  const url=new URL(config.IUH_RELAY_URL);
  if(url.protocol!=='https:'||!/^iuh-relay-[a-z0-9]{8,16}\.azurewebsites\.net$/u.test(url.hostname)||url.pathname!=='/api/iuh'||url.username||url.password||url.port||url.search||url.hash||!/^[a-f0-9]{64}$/u.test(config.IUH_RELAY_SECRET)||typeof config.IUH_RELAY_FUNCTION_KEY!=='string'||!config.IUH_RELAY_FUNCTION_KEY)throw Error('config');
  const noKey=await fetch(url,{method:'POST',headers:{'content-type':'application/json'},body:'{}',redirect:'error',signal:AbortSignal.timeout(25000)});
  await noKey.body?.cancel();if(![401,403].includes(noKey.status))throw Error('Public endpoint must reject missing keys');
  const wrongBearer=await fetch(url,{method:'POST',headers:{'content-type':'application/json','x-functions-key':config.IUH_RELAY_FUNCTION_KEY,authorization:'Bearer invalid'},body:'{}',redirect:'error',signal:AbortSignal.timeout(25000)});
  await wrongBearer.body?.cancel();if(wrongBearer.status!==401)throw Error('Shared secret check failed');
  async function call(path,cookie=''){
    const response=await fetch(url,{method:'POST',headers:{'content-type':'application/json','x-functions-key':config.IUH_RELAY_FUNCTION_KEY,authorization:'Bearer '+config.IUH_RELAY_SECRET},body:JSON.stringify({path,method:'GET',headers:cookie?{cookie}:{}}),redirect:'error',signal:AbortSignal.timeout(25000)});
    const text=await response.text();if(text.length>1400000||!response.ok)throw Error('Relay unavailable');
    const d=JSON.parse(text);if(d.status!==200||!Array.isArray(d.headers)||typeof d.body!=='string')throw Error('IUH response rejected');return d;
  }
  const start=Date.now(),form=await call('/login.html');
  if(!/type\s*=\s*["']?password/iu.test(Buffer.from(form.body,'base64').toString()))throw Error('Login form missing');
  const cookie=form.headers.filter(([key])=>key==='set-cookie').map(([,value])=>value.split(';')[0]).join('; ');
  const captcha=await call('/components/com_contact/captcha.php',cookie),bytes=Buffer.from(captcha.body,'base64'),type=captcha.headers.find(([name])=>name==='content-type')?.[1]?.split(';')[0];
  if(!['image/jpeg','image/png','image/gif'].includes(type)||!bytes.length||bytes.length>50000)throw Error('CAPTCHA rejected');
  const proof={ok:true,url:config.IUH_RELAY_URL,checkedAt:new Date().toISOString(),subscriptionCheckedAt:billing.checkedAt,studentOffer:true,spendingLimit:'On',configHash:createHash('sha256').update(JSON.stringify(config)).digest('hex'),missingKeyRejected:true,wrongBearerRejected:true,formStatus:200,captchaStatus:200,imageType:type,imageBytes:bytes.length,elapsedMs:Date.now()-start};
  await fs.writeFile(proofFile,JSON.stringify(proof));console.log(JSON.stringify({...proof,configHash:undefined}));
}catch{console.error(JSON.stringify({ok:false,error:'Azure live validation failed; no login credentials submitted or Worker changes performed'}));process.exitCode=1;}
