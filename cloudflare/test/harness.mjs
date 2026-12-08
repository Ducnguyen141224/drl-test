import worker,{poll,command} from '../src/worker.mjs';
import {createTicket} from '../src/auth.mjs';
import {seal} from '../src/crypto-login.mjs';
import {claimCommand,warnLimit} from '../src/quota.mjs';
import {enqueue,drain} from '../src/storage.mjs';
import {parseEvents} from '../src/iuh.mjs';
export default {
  async fetch(request,env,ctx){
    const url=new URL(request.url);
    // Test-only routes are bundled from this harness, never the production entry point.
    if(url.pathname==='/__parse')return Response.json(await parseEvents(new Response((await request.json()).html)));
    if(url.pathname==='/__quota')return Response.json(await claimCommand(env,await request.json()));
    if(url.pathname==='/__warn'){const {chat,result}=await request.json();await warnLimit(env,chat,result);return Response.json({ok:true});}
    if(url.pathname==='/__enqueue'){const {id,chat,text,login}=await request.json();await enqueue(env,id,chat,text,{login});return Response.json({ok:true});}
    if(url.pathname==='/__drain'){await drain(env);return Response.json({ok:true});}
    if(url.pathname==='/__ticket')return Response.json({url:await createTicket(env,url.origin)});
    if(url.pathname==='/__seed'){
      const v=await seal({purpose:'cookie',expires:Date.now()+100000,cookie:'session=private-cookie'},env.SESSION_KEY);
      await env.DB.prepare('INSERT OR REPLACE INTO kv VALUES (?,?)').bind('session',JSON.stringify(v)).run();
      return Response.json({ok:true});
    }
    if(url.pathname==='/__poll'){const input=request.method==='POST'?await request.json():{};return Response.json(await poll(env,{force:true,now:input.now,onError:e=>console.error(e.message)}));}
    return worker.fetch(request,env,ctx);
  }
};
