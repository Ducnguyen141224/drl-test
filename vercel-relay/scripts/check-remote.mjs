import fs from 'node:fs/promises';
import path from 'node:path';
import {guard,privateRoot} from './client.mjs';
import {configHash,endpointOf,TEAM} from '../deploy/readiness.mjs';
async function boundedJson(response){
  const reader=response.body?.getReader(),chunks=[];let bytes=0;
  if(reader)try{for(;;){const {done,value}=await reader.read();if(done)break;bytes+=value.length;if(bytes>1400000)throw Error('Relay reply too large');chunks.push(value);}}finally{await reader.cancel();}
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
export async function checkRemote(){
  await fs.mkdir(privateRoot,{recursive:true});
  const proofFile=path.join(privateRoot,'vercel-live.json');
  await fs.writeFile(proofFile,JSON.stringify({ok:false,checkedAt:new Date().toISOString()}));
  const plan=await guard(),config=JSON.parse(await fs.readFile(path.join(privateRoot,'relay-secrets.json'),'utf8')),url=endpointOf(config.IUH_RELAY_URL);
  if(!/^[a-f0-9]{64}$/u.test(config.IUH_RELAY_SECRET||''))throw Error('Relay secret is missing');
  const unauthorized=await fetch(url,{method:'POST',headers:{'content-type':'application/json'},body:'{}',redirect:'error',signal:AbortSignal.timeout(25000)});
  const denied=await boundedJson(unauthorized);
  if(unauthorized.status!==401||denied.error!=='UNAUTHORIZED')throw Error('Unauthenticated relay check failed');
  const start=Date.now();
  async function call(path,cookie=''){
    const response=await fetch(url,{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+config.IUH_RELAY_SECRET},body:JSON.stringify({path,method:'GET',headers:cookie?{cookie}:{}}),redirect:'error',signal:AbortSignal.timeout(25000)});
    const data=await boundedJson(response);
    if(!response.ok||data.status!==200||!Array.isArray(data.headers)||typeof data.body!=='string')throw Error('Vercel could not read the IUH public page');
    return data;
  }
  const form=await call('/login.html');
  if(!/type\s*=\s*["']?password/iu.test(Buffer.from(form.body,'base64').toString()))throw Error('Login form not recognized');
  const formHtml=Buffer.from(form.body,'base64').toString();
  const imageTags=[...formHtml.matchAll(/<img\b[^>]*>/giu)].map(m=>m[0]);
  const image=imageTags.find(tag=>/\bid\s*=\s*["']captcha["']/iu.test(tag));
  const src=image?.match(/\bsrc\s*=\s*["']([^"']+)["']/iu)?.[1]||'/components/com_contact/captcha.php';
  const captchaUrl=new URL(src,'https://doantn.iuh.edu.vn/login.html');
  if(captchaUrl.origin!=='https://doantn.iuh.edu.vn'||captchaUrl.username||captchaUrl.password||captchaUrl.search||captchaUrl.hash||!['/captcha/captcha.php','/components/com_contact/captcha.php'].includes(captchaUrl.pathname))throw Error('CAPTCHA path rejected');
  const cookie=form.headers.filter(([name])=>name==='set-cookie').map(([,value])=>value.split(';')[0]).join('; ');
  const captcha=await call(captchaUrl.pathname,cookie),bytes=Buffer.from(captcha.body,'base64'),type=captcha.headers.find(([name])=>name==='content-type')?.[1]?.split(';')[0];
  if(!['image/jpeg','image/png','image/gif'].includes(type)||!bytes.length||bytes.length>50000)throw Error('CAPTCHA invalid');
  const proof={ok:true,url:config.IUH_RELAY_URL,teamSlug:TEAM,plan:'hobby',planCheckedAt:plan.checkedAt,checkedAt:new Date().toISOString(),configHash:configHash(config),missingSecretRejected:true,formStatus:200,captchaStatus:200,imageType:type,imageBytes:bytes.length,elapsedMs:Date.now()-start};
  await fs.writeFile(proofFile,JSON.stringify(proof));return proof;
}
if(process.argv[1]?.replaceAll('\\','/').endsWith('/check-remote.mjs')){
  try{const result=await checkRemote();console.log(JSON.stringify({...result,configHash:undefined}));}
  catch(e){console.error(JSON.stringify({ok:false,error:e.message}));process.exitCode=1;}
}
