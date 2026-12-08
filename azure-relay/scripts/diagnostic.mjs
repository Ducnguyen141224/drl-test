// Public-page diagnostic only. No password submission or persisted cookies.
import {createRelay} from '../src/relay.mjs';
import {randomBytes} from 'node:crypto';
const secret=randomBytes(32).toString('hex'),handle=createRelay({secret});
async function call(path,cookie=''){
  const start=Date.now();
  const r=await handle(new Request('https://relay.test/api/iuh',{method:'POST',headers:{authorization:'Bearer '+secret,'content-type':'application/json'},body:JSON.stringify({path,method:'GET',headers:cookie?{cookie}:{}})}));
  const data=r.jsonBody;
  if(r.status!==200)throw Error(data.error);
  return {...data,elapsedMs:Date.now()-start,bytes:Buffer.from(data.body,'base64')};
}
try{
  const form=await call('/login.html');
  const cookie=form.headers.filter(([name])=>name==='set-cookie').map(([,v])=>v.split(';')[0]).join('; ');
  console.log(JSON.stringify({stage:'form',status:form.status,elapsedMs:form.elapsedMs,bytes:form.bytes.length,hasPasswordInput:/type\s*=\s*["']?password/iu.test(form.bytes.toString())}));
  const captcha=await call('/components/com_contact/captcha.php',cookie),type=captcha.headers.find(([name])=>name==='content-type')?.[1];
  console.log(JSON.stringify({stage:'captcha',status:captcha.status,elapsedMs:captcha.elapsedMs,bytes:captcha.bytes.length,type,isJpeg:captcha.bytes[0]===255&&captcha.bytes[1]===216}));
  if(form.status!==200||captcha.status!==200||!type?.startsWith('image/'))process.exitCode=1;
}catch{console.error(JSON.stringify({error:'Public relay diagnostic failed'}));process.exitCode=1;}
