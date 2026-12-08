import test from 'node:test';
import assert from 'node:assert/strict';
import {createRelay,validateInput} from '../src/relay.mjs';
import {makeIuhAgent} from '../src/tls.mjs';
const secret='a'.repeat(64),good={path:'/login.html',method:'GET',headers:{}};
const request=(input=good,headers={})=>new Request('https://relay.test/api/iuh',{method:'POST',headers:{authorization:'Bearer '+secret,'content-type':'application/json',...headers},body:JSON.stringify(input)});
test('requires a strong secret and refuses unauthorized traffic before any upstream request',async()=>{
  let calls=0;const upstream=async()=>{calls++;return {};};
  assert.equal((await createRelay({secret,upstream})(request(good,{authorization:'Bearer wrong'}))).status,401);
  assert.equal((await createRelay({secret:'weak',upstream})(request())).status,401);
  assert.equal((await createRelay({secret,upstream})(new Request('https://relay.test'))).status,405);
  assert.equal(calls,0);
});
test('blocks arbitrary hosts, paths, query actions, headers and non-login writes',()=>{
  for(const path of ['https://example.com/','//127.0.0.1/','/login.html?x=1','/doanvien.html@212@Dang-ky','/../login.html','/components/com_contact/captcha.php?x=1'])assert.throws(()=>validateInput({...good,path}));
  assert.throws(()=>validateInput({...good,path:'/doanvien.html@211@Tra-cuu',method:'POST'}));
  for(const headers of [{host:'example.com'},{authorization:'private'},{cookie:'a=1\r\nx: y'},{origin:'http://doantn.iuh.edu.vn'},{referer:'https://evil.test/'},{'content-type':'application/json'}])assert.throws(()=>validateInput({...good,headers}));
  assert.throws(()=>validateInput({...good,url:'https://evil.test/'}));
  assert.throws(()=>validateInput({...good,body:'forbidden'}));
});
test('checks streaming request size and content type before the upstream',async()=>{
  let calls=0;const handler=createRelay({secret,upstream:async()=>{calls++;return {};}});
  assert.equal((await handler(request(good,{'content-type':'text/plain'}))).status,415);
  assert.equal((await handler(request({...good,padding:'x'.repeat(24001)}))).status,413);
  assert.equal(calls,0);
});
test('keeps independent Set-Cookie headers and binary CAPTCHA bytes in the envelope',async()=>{
  const binary=Buffer.from([255,216,0,1,255,217]);
  const handler=createRelay({secret,upstream:async()=>({status:200,headers:[['set-cookie','a=1; Secure'],['set-cookie','b=2; HttpOnly'],['content-type','image/jpeg']],body:binary.toString('base64')})});
  const reply=await handler(request());
  assert.equal(reply.status,200);assert.deepEqual(Buffer.from(reply.jsonBody.body,'base64'),binary);assert.equal(reply.jsonBody.headers.length,3);assert.equal(reply.headers['cache-control'],'no-store');
});
test('does not retry a login POST after transport failure or expose credentials',async()=>{
  let calls=0;const handler=createRelay({secret,upstream:async()=>{calls++;throw Error('password=private-password; cookie=private-cookie');}});
  const reply=await handler(request({path:'/login.html',method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:'password=private-password'}));
  assert.equal(reply.status,502);assert.equal(calls,1);assert.deepEqual(reply.jsonBody,{error:'UPSTREAM_UNAVAILABLE'});
});
test('classifies TLS verification failure without weakening validation',async()=>{
  const handler=createRelay({secret,upstream:async()=>{throw Object.assign(Error('private'),{code:'UNABLE_TO_VERIFY_LEAF_SIGNATURE'});}});
  assert.equal((await handler(request())).status,526);
  const agent=makeIuhAgent();try{assert.equal(agent.options.rejectUnauthorized,true);assert.equal(agent.options.minVersion,'TLSv1.2');assert.ok(agent.options.ca.length>1);}finally{agent.destroy();}
});
test('per-instance rate limit blocks more upstream work and resets next minute',async()=>{
  let time=0,calls=0;const handler=createRelay({secret,now:()=>time,upstream:async()=>{calls++;return {status:200,headers:[],body:''};}});
  for(let i=0;i<30;i++)assert.equal((await handler(request())).status,200);
  assert.equal((await handler(request())).status,429);assert.equal(calls,30);
  time=60000;assert.equal((await handler(request())).status,200);
});
