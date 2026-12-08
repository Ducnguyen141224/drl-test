import test from 'node:test';
import assert from 'node:assert/strict';
import {subscriptionGuard,deploymentPlan} from '../deploy/plan.mjs';
import {readyToConnect} from '../deploy/readiness.mjs';
import {createHash} from 'node:crypto';
const id='11111111-1111-1111-1111-111111111111',subscription={subscriptionId:id,state:'Enabled',subscriptionPolicies:{quotaId:'AzureForStudents_2018-01-01',spendingLimit:'On'}};
test('deployment guard accepts only the selected student offer with spending protection',()=>{
  assert.equal(subscriptionGuard(subscription,id).spendingLimit,'On');
  for(const bad of [{...subscription,subscriptionId:'different'},{...subscription,state:'Disabled'},{...subscription,subscriptionPolicies:{quotaId:'PayAsYouGo_2014-09-01',spendingLimit:'Off'}},{...subscription,subscriptionPolicies:{quotaId:'AzureForStudents_2018-01-01',spendingLimit:'Off'}},{...subscription,subscriptionPolicies:{quotaId:'AzureForStudentsStarter',spendingLimit:'On'}},{...subscription,subscriptionPolicies:{}},{}])assert.throws(()=>subscriptionGuard(bad,id));
});
test('deployment plan limits resources, scale, daily execution and credential exposure',()=>{
  const plan=deploymentPlan({appName:'iuh-relay-12345678',storageName:'iuhrelay12345678',location:'southeastasia'}),resources=plan.resources;
  assert.equal(resources.length,5);assert.equal(resources.filter(r=>r.type==='Microsoft.Storage/storageAccounts').length,1);
  assert.equal(resources.find(r=>r.type==='Microsoft.Web/serverfarms').sku.name,'Y1');
  const app=resources.find(r=>r.type==='Microsoft.Web/sites');assert.equal(app.properties.httpsOnly,true);assert.equal(app.properties.dailyMemoryTimeQuota,3600);assert.equal(app.properties.siteConfig.functionAppScaleLimit,1);assert.equal(app.properties.siteConfig.alwaysOn,false);assert.equal(app.properties.siteConfig.httpLoggingEnabled,false);assert.equal(app.properties.siteConfig.ftpsState,'Disabled');
  assert.equal(resources.filter(r=>r.type==='Microsoft.Web/sites/basicPublishingCredentialsPolicies'&&r.properties.allow===false).length,2);
  assert.equal(plan.parameters.relaySecret.type,'secureString');assert.ok(!JSON.stringify(plan.outputs).includes('relaySecret'));
  assert.ok(!resources.some(r=>/insights|marketplace|virtualMachines|vaults|database/iu.test(r.type)));
});
test('deployment plan rejects arbitrary names and unreviewed regions',()=>{
  assert.throws(()=>deploymentPlan({appName:'other-app',storageName:'iuhrelay12345678',location:'southeastasia'}));
  assert.throws(()=>deploymentPlan({appName:'iuh-relay-12345678',storageName:'iuhrelay12345678',location:'unreviewed'}));
});
test('Worker switch refuses stale, mismatched, incomplete or unsuccessful live evidence',()=>{
  const config={IUH_RELAY_URL:'https://iuh-relay-12345678.azurewebsites.net/api/iuh',IUH_RELAY_SECRET:'a'.repeat(64),IUH_RELAY_FUNCTION_KEY:'test-function-key'},now=Date.now(),proof={ok:true,url:config.IUH_RELAY_URL,checkedAt:new Date(now).toISOString(),subscriptionCheckedAt:new Date(now).toISOString(),studentOffer:true,spendingLimit:'On',configHash:createHash('sha256').update(JSON.stringify(config)).digest('hex'),missingKeyRejected:true,wrongBearerRejected:true,formStatus:200,captchaStatus:200};
  assert.equal(readyToConnect(config,proof,now),config);
  for(const bad of [{...proof,ok:false},{...proof,checkedAt:new Date(now-1800001).toISOString()},{...proof,checkedAt:new Date(now+61000).toISOString()},{...proof,subscriptionCheckedAt:new Date(now-1800001).toISOString()},{...proof,spendingLimit:'Off'},{...proof,studentOffer:false},{...proof,configHash:'different'},{...proof,missingKeyRejected:false},{...proof,captchaStatus:503},{...proof,url:'https://other.test/api/iuh'}])assert.throws(()=>readyToConnect(config,bad,now));
  assert.throws(()=>readyToConnect({...config,IUH_RELAY_FUNCTION_KEY:''},proof,now));
  assert.throws(()=>readyToConnect({...config,IUH_RELAY_URL:'http://iuh-relay-12345678.azurewebsites.net/api/iuh'},proof,now));
});
