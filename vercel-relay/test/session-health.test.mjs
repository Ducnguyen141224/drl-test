import test from 'node:test';
import assert from 'node:assert/strict';
import {inspectSession,sessionHealth,publicSessionHealth} from '../../cloudflare/src/session-health.mjs';
const session={expires:4000000000000},base=100000000;
const parse=async r=>{const t=await r.text();return {hasTable:t==='table',hasLogin:t==='login',events:[]};};
const page=(text,cookie='original',status=200)=>({pathname:'/doanvien.html@211@Tra-cuu',cookie,response:new Response(text,{status})});

test('an anonymous rotation is retried with the original cookie and a valid second response recovers',async()=>{
  const cookies=[];const request=async(path,cookie)=>{cookies.push(cookie);return cookies.length===1?page('login','anonymous'):page('table');};
  const r=await inspectSession('original',{}, {request,parse});
  assert.equal(r.outcome,'ready');assert.deepEqual(cookies,['original','original']);assert.equal(r.upstream.cookie,'original');assert.equal(r.samples.length,2);assert.equal(r.samples[0].cookieChanged,true);
  assert.ok(!JSON.stringify(r.samples).includes('original'));assert.ok(!JSON.stringify(r.samples).includes('anonymous'));
});
test('two login replies in one invocation do not count as two independent expiry confirmations',async()=>{
  const r=await inspectSession('original',{}, {request:async()=>page('login'),parse});
  assert.equal(r.outcome,'login_required');assert.equal(r.samples.length,2);
  const h=sessionHealth(null,session,r,base);assert.equal(h.negativeChecks,1);assert.equal(h.confirmed,false);
});
test('expiry requires three negative observations separated by at least 30 seconds, spam cannot accelerate it',()=>{
  const r={outcome:'login_required',samples:[]};let h=sessionHealth(null,session,r,base);
  for(let i=1;i<=20;i++)h=sessionHealth(h,session,r,base+i*1000);
  assert.equal(h.negativeChecks,1);h=sessionHealth(h,session,r,base+30000);assert.equal(h.negativeChecks,2);assert.equal(h.confirmed,false);
  h=sessionHealth(h,session,r,base+60000);assert.equal(h.confirmed,true);
});
test('successful and unknown responses break negative streak; a replacement session does not inherit evidence',()=>{
  const bad={outcome:'login_required',samples:[]},good={outcome:'ready',samples:[]};let h=sessionHealth(null,session,bad,base);
  h=sessionHealth(h,session,good,base+60000);assert.equal(h.negativeChecks,0);assert.equal(h.recoveries,1);
  h=sessionHealth(h,session,bad,base+120000);h=sessionHealth(h,session,{outcome:'unknown',samples:[]},base+180000);assert.equal(h.negativeChecks,0);
  h=sessionHealth(h,{expires:session.expires+1},bad,base+240000);assert.equal(h.negativeChecks,1);assert.equal(h.history.length,1);
});
test('HTTP 5xx with a login form, missing table and transport errors remain unknown and expose no exception text',async()=>{
  for(const request of [async()=>page('login','x',503),async()=>page('maintenance'),async()=>{throw Error('private cookie password');}]){
    const r=await inspectSession('original',{}, {request,parse});assert.equal(r.outcome,'unknown');assert.ok(!JSON.stringify(r.samples).includes('private'));
  }
  let calls=0;const request=async()=>{if(++calls===1)return page('login');throw Error('private response');};
  const r=await inspectSession('original',{}, {request,parse});assert.equal(r.outcome,'unknown');assert.equal(r.samples.at(-1).error,'retry_unavailable');
});
test('bounded history and public status omit the session binding; untrusted relay headers are filtered',async()=>{
  const request=async()=>{const p=page('table');p.response.headers.set('x-bot-relay-region','secret');p.response.headers.set('x-bot-relay-request','private cookie with spaces');return p;};
  const r=await inspectSession('original',{}, {request,parse});assert.equal(r.samples[0].relayRegion,null);assert.equal(r.samples[0].relayRequest,null);
  let h;for(let i=0;i<30;i++)h=sessionHealth(h,session,r,base+i*60000);
  assert.equal(h.history.length,16);assert.equal(publicSessionHealth(h).binding,undefined);
});
