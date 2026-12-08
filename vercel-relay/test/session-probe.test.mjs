import test from 'node:test';
import assert from 'node:assert/strict';
import {newSessionProbe,keepSessionAlive,endSessionProbe,publicSessionProbe} from '../../cloudflare/src/session-probe.mjs';
const session={expires:4000000000000,cookie:'private-cookie'},base=100000000;
const parse=async response=>({hasTable:(await response.text())==='table',hasLogin:response.headers.get('x-login')==='yes'});
test('disabled probe makes no request; replacement login stops the old experiment',async()=>{
  let calls=0;const request=async()=>{calls++;};
  assert.deepEqual(await keepSessionAlive(null,session,'cookie',{}, {request}),{cookie:'cookie'});
  const probe=newSessionProbe(session,base),result=await keepSessionAlive(probe,{expires:session.expires+1},'cookie',{}, {now:base,request});
  assert.equal(result.probe.enabled,false);assert.equal(result.probe.outcome,'session_replaced');assert.equal(calls,0);
});
test('cloud keepalive only reads homepage every five minutes and reports after 45 minutes once',async()=>{
  const requests=[];const request=async(path,cookie,options)=>{requests.push({path,cookie,options});return {response:new Response('home'),cookie,pathname:'/'};};
  let p=newSessionProbe(session,base),notices=0;
  for(let minute=0;minute<=46;minute++){
    const r=await keepSessionAlive(p,session,'cookie',{}, {now:base+minute*60000,request,parse});p=r.probe;if(r.notice)notices++;
    if(minute<45)assert.equal(r.notice,undefined);
  }
  assert.equal(requests.length,10);assert.equal(notices,1);assert.equal(p.outcome,'survived_observation');assert.equal(p.enabled,true);
  assert.ok(requests.every(x=>x.path==='/'&&Object.keys(x.options).length===0));
});
test('temporary homepage failure preserves the valid session cookie and records a bounded failure',async()=>{
  const p=newSessionProbe(session,base),r=await keepSessionAlive(p,session,'good-cookie',{}, {now:base,request:async()=>{throw Error('private details');},parse});
  assert.equal(r.cookie,'good-cookie');assert.equal(r.probe.failures,1);assert.equal(r.probe.visits,0);assert.ok(!JSON.stringify(r).includes('private details'));
});
test('rotated cookie must prove access to the protected table before being saved',async()=>{
  let mode='good';const paths=[];
  const request=async(path,cookie)=>{paths.push(path);return path==='/'?{response:new Response('home'),cookie:'rotated',pathname:'/'}:{response:new Response(mode==='good'?'table':'login'),cookie:'verified',pathname:'/doanvien.html@211@Tra-cuu'};};
  let r=await keepSessionAlive(newSessionProbe(session,base),session,'original',{}, {now:base,request,parse});assert.equal(r.cookie,'verified');assert.deepEqual(paths,['/','/doanvien.html@211@Tra-cuu']);
  mode='bad';r=await keepSessionAlive(newSessionProbe(session,base),session,'original',{}, {now:base,request,parse});assert.equal(r.cookie,'original');assert.equal(r.probe.failures,1);
});
test('server expiry ends the experiment without pretending to renew it; status omits binding and cookie',()=>{
  const p=newSessionProbe(session,base),ended=endSessionProbe(p,session,'iuh_session_expired',base+30*60000);
  assert.equal(ended.enabled,false);assert.equal(ended.outcome,'iuh_session_expired');
  const status=publicSessionProbe(ended,base+40*60000);assert.equal(status.observedMinutes,30);assert.equal(status.sessionExpires,undefined);assert.ok(!JSON.stringify(status).includes('private-cookie'));
  assert.equal(endSessionProbe(p,{expires:session.expires+1},'expired',base),null);
});
