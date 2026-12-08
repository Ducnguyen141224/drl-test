import {createHash} from 'node:crypto';
export function readyToConnect(config,proof,now=Date.now()){
  const keys=['IUH_RELAY_URL','IUH_RELAY_SECRET','IUH_RELAY_FUNCTION_KEY'];
  if(!config||Object.keys(config).length!==3||keys.some(key=>typeof config[key]!=='string'||!config[key])||!/^[a-f0-9]{64}$/u.test(config.IUH_RELAY_SECRET))throw Error('Relay configuration incomplete');
  const url=new URL(config.IUH_RELAY_URL);
  if(url.protocol!=='https:'||!/^iuh-relay-[a-z0-9]{8,16}\.azurewebsites\.net$/u.test(url.hostname)||url.pathname!=='/api/iuh'||url.username||url.password||url.port||url.search||url.hash)throw Error('Relay endpoint rejected');
  const age=now-Date.parse(proof?.checkedAt),billingAge=now-Date.parse(proof?.subscriptionCheckedAt),hash=createHash('sha256').update(JSON.stringify(config)).digest('hex');
  if(proof?.ok!==true||proof.url!==config.IUH_RELAY_URL||!Number.isFinite(age)||age< -60000||age>1800000||!Number.isFinite(billingAge)||billingAge< -60000||billingAge>1800000||proof.studentOffer!==true||proof.spendingLimit!=='On'||proof.configHash!==hash||proof.missingKeyRejected!==true||proof.wrongBearerRejected!==true||proof.formStatus!==200||proof.captchaStatus!==200)throw Error('Fresh successful Azure and student subscription validation is required before changing the Worker');
  return config;
}
