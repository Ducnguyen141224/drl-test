// Read public IUH pages only; no credentials, cloud DB writes, login submission,
// Telegram sends or ticket consumption. HTML and temporary cookies stay in memory.
import {build} from 'esbuild';
import {Miniflare} from 'miniflare';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {fetchIuh} from '../src/iuh.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const bundle=path.join(root,'.private/login-parser-diagnostic.mjs');
await build({stdin:{contents:`import {inspectLogin} from './src/crypto-login.mjs';export default {async fetch(req){try{const form=await inspectLogin(new Response(await req.text()));return Response.json({parsed:true,action:form.action,method:form.method,hiddenNames:Object.keys(form.hidden),submitNames:Object.keys(form.submit)});}catch(e){return Response.json({parsed:false,error:e.message==='Unexpected login form'?'Unexpected login form':'Parser failure'});}}};`,resolveDir:root},outfile:bundle,bundle:true,format:'esm',platform:'browser',target:'es2022'});
const mf=new Miniflare({modules:true,scriptPath:bundle,compatibilityDate:'2026-07-01'});
try{
  const start=Date.now(),login=await fetchIuh('/login.html');
  const parsed=await (await mf.dispatchFetch('https://local.test/inspect',{method:'POST',body:await login.response.text()})).json();
  console.log(JSON.stringify({stage:'login-form',status:login.response.status,elapsedMs:Date.now()-start,...parsed}));
  const captchaStart=Date.now(),captcha=await fetchIuh('/components/com_contact/captcha.php',login.cookie);
  const bytes=new Uint8Array(await captcha.response.arrayBuffer());
  console.log(JSON.stringify({stage:'captcha',status:captcha.response.status,contentType:captcha.response.headers.get('content-type'),elapsedMs:Date.now()-captchaStart,bytes:bytes.length,isJpeg:bytes[0]===255&&bytes[1]===216,isPng:bytes[0]===137&&bytes[1]===80}));
}catch(e){console.log(JSON.stringify({diagnosticError:e.name,errorCode:e.cause?.code||null}));process.exitCode=1;}
finally{await mf.dispose();}
