import {createHash} from 'node:crypto';
export const TEAM='duc-nguyen1412-s-projects';
export const PROJECT='iuh-drl-relay-ducnguyen141224';
export function hobbyGuard(team){
  if(team?.slug!==TEAM||typeof team.id!=='string'||team.billing?.plan!=='hobby')throw Error('Only the selected Vercel Hobby team is allowed; paid plans and unknown billing states are refused');
  return {teamId:team.id,slug:team.slug,plan:'hobby'};
}
export function endpointOf(value){
  const url=new URL(value);
  if(url.protocol!=='https:'||url.hostname!==PROJECT+'.vercel.app'||url.pathname!=='/api/iuh'||url.username||url.password||url.port||url.search||url.hash)throw Error('Vercel relay endpoint rejected');
  return url;
}
export function configHash(config){return createHash('sha256').update(JSON.stringify(config)).digest('hex');}
export function readyToConnect(config,proof,now=Date.now()){
  if(!config||Object.keys(config).length!==2||typeof config.IUH_RELAY_URL!=='string'||!/^[a-f0-9]{64}$/u.test(config.IUH_RELAY_SECRET||''))throw Error('Vercel configuration incomplete');
  endpointOf(config.IUH_RELAY_URL);
  const age=now-Date.parse(proof?.checkedAt),planAge=now-Date.parse(proof?.planCheckedAt);
  if(proof?.ok!==true||proof.url!==config.IUH_RELAY_URL||proof.teamSlug!==TEAM||proof.plan!=='hobby'||!Number.isFinite(age)||age< -60000||age>1800000||!Number.isFinite(planAge)||planAge< -60000||planAge>1800000||proof.configHash!==configHash(config)||proof.missingSecretRejected!==true||proof.formStatus!==200||proof.captchaStatus!==200)throw Error('Fresh Vercel Hobby and successful IUH validation required before changing the Worker');
  return config;
}
