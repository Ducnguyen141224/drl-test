import {createRelay} from '../src/relay.mjs';
// Native Node.js runtime, not the Edge runtime. Secrets never go into a URL.
const handle=createRelay({secret:process.env.IUH_RELAY_SECRET});
export default {async fetch(request){
  const result=await handle(request);
  return Response.json(result.jsonBody,{status:result.status,headers:result.headers});
}};
