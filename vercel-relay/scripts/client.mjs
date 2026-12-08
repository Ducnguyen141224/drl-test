import {spawn} from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {TEAM,hobbyGuard} from '../deploy/readiness.mjs';
export const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
export const privateRoot=path.join(root,'.private');
export function cli(args,{input,cwd=root,timeout=240000}={}){
  return new Promise((resolve,reject)=>{
    const child=spawn(process.execPath,[path.join(privateRoot,'cli/node_modules/vercel/dist/index.js'),'--global-config',path.join(privateRoot,'auth'),...args],{cwd,windowsHide:true,stdio:['pipe','pipe','pipe'],env:{...process.env,VERCEL_TELEMETRY_DISABLED:'1',NO_COLOR:'1'}});
    let stdout='',stderr='';const timer=setTimeout(()=>{child.kill();reject(Error('Vercel command timed out; output suppressed'));},timeout);
    child.stdout.on('data',b=>{stdout+=b;if(stdout.length>2000000)child.kill();});child.stderr.on('data',b=>{stderr+=b;if(stderr.length>2000000)child.kill();});
    child.stdin.on('error',()=>{});child.stdin.end(input);
    child.on('error',()=>{clearTimeout(timer);reject(Error('Vercel CLI could not start'));});
    child.on('exit',code=>{clearTimeout(timer);if(code!==0){
      // The private capture supports local diagnosis without exposing credentials.
      fs.writeFile(path.join(privateRoot,'last-cli-error.log'),stderr,{mode:0o600}).catch(()=>{});
      reject(Error(`Vercel ${args[0]} failed (${code}); private output suppressed. Never upgrade the plan to retry.`));
    }else resolve(stdout);});
  });
}
export async function api(route,method='GET',body){
  if(!route.startsWith('/')||/[\r\n]/u.test(route))throw Error('Vercel API route rejected');
  const output=await cli(['api',route,'--method',method,'--raw','--scope',TEAM,...(body?['--input','-']:[])],{input:body?JSON.stringify(body):undefined});
  return JSON.parse(output);
}
export async function guard(){
  await fs.mkdir(privateRoot,{recursive:true});
  const proofFile=path.join(privateRoot,'plan.json');
  await fs.writeFile(proofFile,JSON.stringify({ok:false,checkedAt:new Date().toISOString()}));
  const result=await api('/v2/teams'),team=(result.teams||[]).find(team=>team.slug===TEAM);
  if(!team)throw Error('The selected Vercel team was not found');
  const detailed=await api('/v2/teams/'+encodeURIComponent(team.id));
  const accepted=hobbyGuard(detailed),proof={ok:true,...accepted,checkedAt:new Date().toISOString()};
  await fs.writeFile(proofFile,JSON.stringify(proof));return proof;
}
