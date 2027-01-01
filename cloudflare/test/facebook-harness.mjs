import worker,{scheduledPoll} from '../src/worker.mjs';
import {pollFacebook,readFacebookPage,postsFromData} from '../src/facebook.mjs';
import {IUH_FACEBOOK_PAGES} from '../../src/facebook-events.js';
export default {async fetch(request,env,ctx){
  const path=new URL(request.url).pathname;
  if(path==='/scan')return Response.json(await pollFacebook(env,await request.json()));
  if(path==='/scheduled'){const body=await request.json().catch(()=>({}));await scheduledPoll(env,body);return Response.json({ok:true});}
  if(path==='/parse')return Response.json(await readFacebookPage(new Response(await request.text(),{headers:{'content-type':'text/html'}}),IUH_FACEBOOK_PAGES[0]));
  if(path==='/data')return Response.json(postsFromData(await request.json(),IUH_FACEBOOK_PAGES[0]));
  return worker.fetch(request,env,ctx);
}};
