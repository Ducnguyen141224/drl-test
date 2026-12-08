import fs from 'node:fs/promises';
import path from 'node:path';
import {randomBytes,randomUUID} from 'node:crypto';
import {root,privateRoot,cli,api,guard} from './client.mjs';
import {TEAM,PROJECT} from '../deploy/readiness.mjs';
import {checkRemote} from './check-remote.mjs';
const action=process.argv[2];
try{
  if(action==='plan')console.log(JSON.stringify(await guard()));
  else if(action==='deploy'){
    const plan=await guard();console.log(JSON.stringify({phase:'Hobby verified',slug:plan.slug,plan:plan.plan}));
    const projects=await api('/v9/projects?limit=100');let project=(projects.projects||[]).find(p=>p.name===PROJECT);
    if(!project){await cli(['project','create',PROJECT,'--scope',TEAM]);project=await api('/v9/projects/'+PROJECT);}
    if(project.name!==PROJECT||project.accountId!==plan.teamId)throw Error('Project ownership mismatch');
    await fs.writeFile(path.join(privateRoot,'project.json'),JSON.stringify({id:project.id,name:PROJECT,teamId:plan.teamId}));
    let secret;
    try{secret=JSON.parse(await fs.readFile(path.join(privateRoot,'relay-secrets.json'),'utf8')).IUH_RELAY_SECRET;}catch{}
    if(!/^[a-f0-9]{64}$/u.test(secret||''))secret=randomBytes(32).toString('hex');
    const config={IUH_RELAY_URL:`https://${PROJECT}.vercel.app/api/iuh`,IUH_RELAY_SECRET:secret};
    await fs.writeFile(path.join(privateRoot,'relay-secrets.json'),JSON.stringify(config),{mode:0o600});
    await cli(['env','add','IUH_RELAY_SECRET','--environment','production','--sensitive','--yes','--force','--project',PROJECT,'--scope',TEAM],{input:secret+'\n'});
    const stage=path.join(privateRoot,'deploy-'+randomUUID());await fs.mkdir(stage,{recursive:true});
    const allowed=['api','src','certs','package.json','vercel.json'];
    for(const name of allowed)await fs.cp(path.join(root,name),path.join(stage,name),{recursive:true});
    // Upload a fresh allowlisted staging folder, never the repository or .private.
    await guard();console.log(JSON.stringify({phase:'Uploading isolated relay',sourceItems:allowed.length}));
    const result=await cli(['deploy','--prod','--yes','--project',PROJECT,'--scope',TEAM,'--json'],{cwd:stage});
    await fs.writeFile(path.join(privateRoot,'deployment-result.json'),result,{mode:0o600});
    console.log(JSON.stringify({deployed:true,endpoint:config.IUH_RELAY_URL}));
    const checked=await checkRemote();console.log(JSON.stringify({...checked,configHash:undefined}));
  }else if(action==='check'){
    const checked=await checkRemote();console.log(JSON.stringify({...checked,configHash:undefined}));
  }else if(action==='status'){
    const plan=await guard(),project=await api('/v9/projects/'+PROJECT);
    console.log(JSON.stringify({plan:plan.plan,team:plan.slug,project:project.name,id:project.id,production:project.targets?.production?.readyState}));
  }else throw Error('Allowed actions: plan, deploy, check, status');
}catch(e){console.error(JSON.stringify({ok:false,error:e.message}));process.exitCode=1;}
