// Deployment stays fail-closed until the real Azure subscription passes this guard.
export function subscriptionGuard(subscription,expectedId){
  const policy=subscription?.subscriptionPolicies;
  if(subscription?.subscriptionId!==expectedId||subscription?.state!=='Enabled'||!/^AzureForStudents_/iu.test(policy?.quotaId||'')||policy?.spendingLimit!=='On')throw Error('Requires an Enabled Azure for Students subscription with Spending limit On. Refuse Pay-as-you-go, Starter, unknown offers and disabled subscriptions.');
  return {studentOffer:true,spendingLimit:'On'};
}
export function deploymentPlan({appName,storageName,location}){
  if(!/^iuh-relay-[a-z0-9]{8,16}$/u.test(appName)||!/^iuhrelay[a-z0-9]{8,16}$/u.test(storageName)||!['southeastasia','eastasia','australiaeast','centralindia','eastus'].includes(location))throw Error('Deployment names/location outside allowlist');
  const planName=appName+'-plan',storageId=`[resourceId('Microsoft.Storage/storageAccounts', '${storageName}')]`,planId=`[resourceId('Microsoft.Web/serverfarms', '${planName}')]`,appId=`[resourceId('Microsoft.Web/sites', '${appName}')]`;
  const connection=`[concat('DefaultEndpointsProtocol=https;AccountName=${storageName};AccountKey=', listKeys(resourceId('Microsoft.Storage/storageAccounts', '${storageName}'), '2023-05-01').keys[0].value, ';EndpointSuffix=', environment().suffixes.storage)]`;
  const tags={purpose:'iuh-relay',managedBy:'tool-drl'};
  return {
    $schema:'https://schema.management.azure.com/schemas/2019-04-01/deploymentTemplate.json#',contentVersion:'1.0.0.0',
    parameters:{relaySecret:{type:'secureString',minLength:64,maxLength:64}},
    resources:[
      {type:'Microsoft.Storage/storageAccounts',apiVersion:'2023-05-01',name:storageName,location,tags,kind:'StorageV2',sku:{name:'Standard_LRS'},properties:{supportsHttpsTrafficOnly:true,minimumTlsVersion:'TLS1_2',allowBlobPublicAccess:false,allowCrossTenantReplication:false}},
      {type:'Microsoft.Web/serverfarms',apiVersion:'2023-12-01',name:planName,location,tags,kind:'functionapp',sku:{name:'Y1',tier:'Dynamic'},properties:{reserved:false}},
      {type:'Microsoft.Web/sites',apiVersion:'2023-12-01',name:appName,location,tags,kind:'functionapp',dependsOn:[storageId,planId],properties:{serverFarmId:planId,httpsOnly:true,clientAffinityEnabled:false,dailyMemoryTimeQuota:3600,siteConfig:{alwaysOn:false,functionAppScaleLimit:1,ftpsState:'Disabled',minTlsVersion:'1.2',scmMinTlsVersion:'1.2',http20Enabled:true,httpLoggingEnabled:false,detailedErrorLoggingEnabled:false,requestTracingEnabled:false,remoteDebuggingEnabled:false,use32BitWorkerProcess:false,appSettings:[
        {name:'FUNCTIONS_EXTENSION_VERSION',value:'~4'},
        {name:'FUNCTIONS_WORKER_RUNTIME',value:'node'},
        {name:'FUNCTIONS_WORKER_PROCESS_COUNT',value:'1'},
        {name:'WEBSITE_NODE_DEFAULT_VERSION',value:'~22'},
        {name:'WEBSITE_RUN_FROM_PACKAGE',value:'1'},
        {name:'SCM_DO_BUILD_DURING_DEPLOYMENT',value:'false'},
        {name:'FUNCTIONS_REQUEST_BODY_SIZE_LIMIT',value:'24000'},
        {name:'AzureWebJobsDisableHomepage',value:'true'},
        {name:'AzureWebJobsStorage',value:connection},
        {name:'WEBSITE_CONTENTAZUREFILECONNECTIONSTRING',value:connection},
        {name:'WEBSITE_CONTENTSHARE',value:appName},
        {name:'IUH_RELAY_SECRET',value:"[parameters('relaySecret')]"}
      ]}}},
      ...['scm','ftp'].map(name=>({type:'Microsoft.Web/sites/basicPublishingCredentialsPolicies',apiVersion:'2023-12-01',name:appName+'/'+name,dependsOn:[appId],properties:{allow:false}}))
    ],
    outputs:{endpoint:{type:'string',value:`https://${appName}.azurewebsites.net/api/iuh`}}
  };
}
