import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {build} from '../../cloudflare/node_modules/esbuild/lib/main.js';
import {Miniflare} from '../../cloudflare/node_modules/miniflare/dist/src/index.js';
import {createRelay} from '../src/relay.mjs';
import {unseal} from '../../cloudflare/src/crypto-login.mjs';
const secret='b'.repeat(64),url='https://iuh-drl-relay-test.vercel.app/api/iuh';
const scriptPath=new URL('../.private/worker-test.mjs',import.meta.url).pathname.replace(/^\/([A-Za-z]:)/u,'$1');
await fs.mkdir(new URL('../.private/',import.meta.url),{recursive:true});
await build({entryPoints:[new URL('./worker-harness.mjs',import.meta.url).pathname.replace(/^\/([A-Za-z]:)/u,'$1')],outfile:scriptPath,bundle:true,format:'esm',platform:'browser',target:'es2022'});
let mode='ok';const calls=[];
const handler=createRelay({secret,upstream:async input=>{
  calls.push(input);
  if(mode==='unavailable')throw Error('private body');
  if(mode==='tls')throw Object.assign(Error('private'),{code:'CERT_HAS_EXPIRED'});
  if(mode==='external')return {status:302,headers:[['location','https://other.test/login.html']],body:''};
  if(mode==='redirect'&&input.method==='POST')return {status:302,headers:[['location','/doanvien.html@211@Tra-cuu'],['set-cookie','session=new; Secure'],['set-cookie','old=; Max-Age=0']],body:''};
  if(input.path==='/captcha/captcha.php')return {status:200,headers:[['content-type','image/jpeg']],body:Buffer.from([255,216,1,255,217]).toString('base64')};
  if(input.path==='/login.html'&&input.method==='POST'){
    const body=new URLSearchParams(input.body);assert.equal(body.get('csrf'),'csrf-fixture');assert.equal(body.get('btLogin'),'');assert.equal(body.get('security_code'),'ABCDE');
    return {status:200,headers:[],body:Buffer.from('<table class="tblDoanvien"></table>').toString('base64')};
  }
  if(mode==='bad-captcha'&&input.path==='/login.html')return {status:200,headers:[],body:Buffer.from('<form method="post" action="login.html"><input name="password" type="password"><img id="captcha" src="https://other.test/captcha.php"></form>').toString('base64')};
  if(input.path==='/login.html')return {status:200,headers:[['content-type','text/html'],['set-cookie','session=captcha; Secure']],body:Buffer.from('<form method="post" action="login.html"><input type="hidden" name="csrf" value="csrf-fixture"><img id="captcha" src="captcha/captcha.php"><input name="mssv"><input name="password" type="password"><input name="security_code"><button type="submit" name="btLogin">Đăng nhập</button></form>').toString('base64')};
  return {status:200,headers:[['content-type','text/html']],body:Buffer.from('events').toString('base64')};
}});
const mf=new Miniflare({modules:true,scriptPath,compatibilityDate:'2026-07-01',bindings:{IUH_RELAY_URL:url,IUH_RELAY_SECRET:secret},outboundService:async req=>{
  assert.equal(req.url,url);assert.equal(req.headers.get('x-functions-key'),null);
  if(mode==='relay-redirect')return new Response(null,{status:302,headers:{location:'https://other.test/'}});
  const result=await handler(req);return Response.json(result.jsonBody,{status:result.status,headers:result.headers});
}});
const invoke=async body=>mf.dispatchFetch('https://test.local/',{method:'POST',body:JSON.stringify(body)});
test('Worker -> relay -> simulated IUH preserves CAPTCHA session and byte encoding',async()=>{
  const result=await invoke({operation:'captcha'});assert.equal(result.status,200);const data=await result.json();
  assert.equal(calls.at(-1).path,'/captcha/captcha.php');assert.equal(data.imageType,'image/jpeg');assert.equal(data.imageBytes,5);assert.ok(data.session);assert.equal(calls.at(-1).headers.cookie,'session=captcha');assert.ok(data.captcha.startsWith('data:image/jpeg;base64,'));
});
test('new IUH form preserves hidden CSRF and named submit button in encrypted CAPTCHA session',async()=>{
  mode='ok';const r=await invoke({operation:'captcha'});assert.equal(r.status,200);
  const data=await r.json(),session=await unseal(data.session,'test-secret','captcha');
  assert.equal(session.form.hidden.csrf,'csrf-fixture');assert.equal(session.form.submit.btLogin,'');
  const body=new URLSearchParams({...session.form.hidden,...session.form.submit,mssv:'test-student',password:'fake-password',security_code:'ABCDE'}).toString();
  const posted=await invoke({path:'/login.html',cookie:session.cookie,options:{method:'POST',body,headers:{'content-type':'application/x-www-form-urlencoded'}}});
  assert.equal(posted.status,200);assert.ok((await posted.json()).text.includes('tblDoanvien'));
});
test('new CAPTCHA extraction refuses external image URLs before making a second request',async()=>{
  mode='bad-captcha';calls.length=0;const r=await invoke({operation:'captcha'});assert.equal(r.status,503);assert.equal((await r.json()).code,'CAPTCHA_ORIGIN');assert.equal(calls.length,1);mode='ok';
});
test('login redirect changes POST to GET, updates cookies, and removes credentials',async()=>{
  mode='redirect';calls.length=0;
  const r=await invoke({path:'/login.html',cookie:'old=value',options:{method:'POST',body:'password=private-password',headers:{'content-type':'application/x-www-form-urlencoded'}}});
  assert.equal(r.status,200);const data=await r.json();assert.equal(data.text,'events');assert.equal(data.cookie,'session=new');assert.equal(calls.length,2);assert.equal(calls[1].method,'GET');assert.equal(calls[1].body,undefined);assert.equal(calls[1].headers.cookie,'session=new');
});
test('an external redirect is refused before any second hop',async()=>{
  mode='external';calls.length=0;assert.equal((await invoke({path:'/login.html'})).status,503);assert.equal(calls.length,1);
});
test('relay failure never falls back to direct IUH or repeats a POST',async()=>{
  mode='unavailable';calls.length=0;const r=await invoke({path:'/login.html',options:{method:'POST',body:'password=private-password',headers:{'content-type':'application/x-www-form-urlencoded'}}});assert.equal(r.status,503);assert.equal(calls.length,1);assert.ok(!(await r.text()).includes('private-password'));
});
test('TLS failure remains distinguishable through both service layers',async()=>{
  mode='tls';const r=await invoke({operation:'captcha'});assert.equal(r.status,503);const d=await r.json();assert.equal(d.code,'FORM_TLS');assert.equal(d.upstreamStatus,526);
});
test('relay redirects cannot forward the shared secret or function key elsewhere',async()=>{
  mode='relay-redirect';calls.length=0;assert.equal((await invoke({operation:'captcha'})).status,503);assert.equal(calls.length,0);
});
test.after(async()=>{await mf.dispose();});
