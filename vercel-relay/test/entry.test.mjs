import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {hobbyGuard,readyToConnect,configHash,TEAM,PROJECT} from '../deploy/readiness.mjs';
test('Vercel entry rejects unauthorized calls without contacting IUH',async()=>{
  process.env.IUH_RELAY_SECRET='c'.repeat(64);
  const entry=(await import('../api/iuh.mjs')).default;
  const result=await entry.fetch(new Request('https://test.vercel.app/api/iuh',{method:'POST',headers:{'content-type':'application/json'},body:'{}'}));
  assert.equal(result.status,401);assert.equal(result.headers.get('cache-control'),'no-store');assert.deepEqual(await result.json(),{error:'UNAUTHORIZED'});
});
test('Hobby guard refuses Pro, trial, other teams and unknown billing',()=>{
  assert.equal(hobbyGuard({slug:TEAM,id:'team_test',billing:{plan:'hobby'}}).plan,'hobby');
  for(const team of [{slug:TEAM,id:'team_test',billing:{plan:'pro'}},{slug:'other',id:'team_test',billing:{plan:'hobby'}},{slug:TEAM,id:'team_test',billing:{plan:'pro',status:'trialing'}},{slug:TEAM,id:'team_test'},{}])assert.throws(()=>hobbyGuard(team));
});
test('switch requires current Hobby evidence bound to the exact secret and own endpoint',()=>{
  const config={IUH_RELAY_URL:`https://${PROJECT}.vercel.app/api/iuh`,IUH_RELAY_SECRET:'d'.repeat(64)},now=Date.now(),proof={ok:true,url:config.IUH_RELAY_URL,teamSlug:TEAM,plan:'hobby',checkedAt:new Date(now).toISOString(),planCheckedAt:new Date(now).toISOString(),configHash:configHash(config),missingSecretRejected:true,formStatus:200,captchaStatus:200};
  assert.equal(readyToConnect(config,proof,now),config);
  for(const bad of [{...proof,plan:'pro'},{...proof,planCheckedAt:new Date(now-1800001).toISOString()},{...proof,checkedAt:new Date(now+61000).toISOString()},{...proof,configHash:'wrong'},{...proof,missingSecretRejected:false},{...proof,captchaStatus:526}])assert.throws(()=>readyToConnect(config,bad,now));
  assert.throws(()=>readyToConnect({...config,IUH_RELAY_URL:'https://other.vercel.app/api/iuh'},proof,now));
});
test('deployment contains one Node function, bounded duration, no cron, integrations or secrets',async()=>{
  const config=JSON.parse(await fs.readFile(new URL('../vercel.json',import.meta.url),'utf8'));
  assert.deepEqual(config.regions,['sin1']);assert.equal(Object.keys(config.functions).length,1);assert.equal(config.functions['api/iuh.mjs'].maxDuration,15);assert.equal(config.functions['api/iuh.mjs'].includeFiles,'certs/**');
  for(const key of ['crons','env','build','builds','integrations','functionFailoverRegions'])assert.equal(config[key],undefined);
});
