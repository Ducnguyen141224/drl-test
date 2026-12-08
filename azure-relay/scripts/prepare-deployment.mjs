import fs from 'node:fs/promises';
import {createHash,randomBytes} from 'node:crypto';
import {subscriptionGuard,deploymentPlan} from '../deploy/plan.mjs';
const [subscriptionFile,subscriptionId,location]=process.argv.slice(2),root=new URL('../.private/',import.meta.url);
try{
  const subscription=JSON.parse((await fs.readFile(subscriptionFile,'utf8')).replace(/^\uFEFF/u,''));
  subscriptionGuard(subscription,subscriptionId);
  const suffix=createHash('sha256').update(subscriptionId).digest('hex').slice(0,12),appName='iuh-relay-'+suffix,storageName='iuhrelay'+suffix;
  const plan=deploymentPlan({appName,storageName,location});
  await fs.mkdir(root,{recursive:true});
  let secret,previous={};
  try{previous=JSON.parse(await fs.readFile(new URL('relay-secrets.json',root),'utf8'));secret=previous.IUH_RELAY_SECRET;}catch{}
  if(!/^[a-f0-9]{64}$/u.test(secret||''))secret=randomBytes(32).toString('hex');
  const endpoint=`https://${appName}.azurewebsites.net/api/iuh`;
  await fs.writeFile(new URL('relay-secrets.json',root),JSON.stringify({IUH_RELAY_URL:endpoint,IUH_RELAY_SECRET:secret,...(previous.IUH_RELAY_URL===endpoint&&previous.IUH_RELAY_SECRET===secret&&typeof previous.IUH_RELAY_FUNCTION_KEY==='string'?{IUH_RELAY_FUNCTION_KEY:previous.IUH_RELAY_FUNCTION_KEY}:{})}),{mode:0o600});
  await fs.writeFile(new URL('azure-template.json',root),JSON.stringify(plan,null,2));
  await fs.writeFile(new URL('subscription-proof.json',root),JSON.stringify({checkedAt:new Date().toISOString(),subscriptionId,subscription,endpoint}));
  await fs.writeFile(new URL('azure-parameters.json',root),JSON.stringify({$schema:'https://schema.management.azure.com/schemas/2019-04-01/deploymentParameters.json#',contentVersion:'1.0.0.0',parameters:{relaySecret:{value:secret}}}),{mode:0o600});
  // No secret is returned to PowerShell or terminal logs.
  console.log(JSON.stringify({appName,storageName,location,resourceGroup:'rg-iuh-relay',studentOffer:true,spendingLimit:'On',plan:'Windows Consumption Y1',maxInstances:1,dailyMemoryTimeQuota:3600}));
}catch(e){console.error(e.message?.startsWith('Requires ')?e.message:'Deployment preparation refused');process.exitCode=1;}
