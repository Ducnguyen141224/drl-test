// Worker runtime -> relay -> public IUH form/CAPTCHA. No saved credentials used.
import fs from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {randomBytes} from 'node:crypto';
import {build} from '../../cloudflare/node_modules/esbuild/lib/main.js';
import {Miniflare} from '../../cloudflare/node_modules/miniflare/dist/src/index.js';
import {createRelay} from '../src/relay.mjs';
await fs.mkdir(new URL('../.private/',import.meta.url),{recursive:true});
const scriptPath=fileURLToPath(new URL('../.private/live-worker-diagnostic.mjs',import.meta.url));
await build({entryPoints:[fileURLToPath(new URL('../test/worker-harness.mjs',import.meta.url))],outfile:scriptPath,bundle:true,format:'esm',platform:'browser',target:'es2022'});
const secret=randomBytes(32).toString('hex'),key=randomBytes(32).toString('hex'),url='https://local-test.azurewebsites.net/api/iuh',handler=createRelay({secret});
let requests=0;
const mf=new Miniflare({modules:true,scriptPath,compatibilityDate:'2026-07-01',bindings:{IUH_RELAY_URL:url,IUH_RELAY_SECRET:secret,IUH_RELAY_FUNCTION_KEY:key},outboundService:async request=>{
  if(request.url!==url||request.headers.get('x-functions-key')!==key)throw Error('Unexpected diagnostic target');
  requests++;const result=await handler(request);return Response.json(result.jsonBody,{status:result.status,headers:result.headers});
}});
try{
  const start=Date.now(),response=await mf.dispatchFetch('https://diagnostic.local/',{method:'POST',body:JSON.stringify({operation:'captcha'})}),data=await response.json();
  console.log(JSON.stringify({status:response.status,elapsedMs:Date.now()-start,requests,imageType:data.imageType,imageBytes:data.imageBytes,hasEncryptedCaptchaSession:Boolean(data.session),code:data.code,upstreamStatus:data.upstreamStatus}));
  if(response.status!==200||!data.session||requests!==2)process.exitCode=1;
}catch{console.error(JSON.stringify({error:'Worker relay diagnostic failed'}));process.exitCode=1;}
finally{await mf.dispose();}
