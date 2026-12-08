// Optional transport. Credentials live in Worker Secrets, never the URL query.
// A configured relay failure never retries directly (especially login POSTs).
import {bounded} from './iuh.mjs';
export async function relayRequest(url,options,env){
  let endpoint;
  try{endpoint=new URL(env.IUH_RELAY_URL);}catch{throw Error('relay configuration');}
  const azure=endpoint.hostname.endsWith('.azurewebsites.net'),vercel=/^iuh-drl-relay(?:-[a-z0-9]+)*\.vercel\.app$/u.test(endpoint.hostname);
  if(endpoint.protocol!=='https:'||(!azure&&!vercel)||endpoint.username||endpoint.password||endpoint.port||endpoint.pathname!=='/api/iuh'||endpoint.search||endpoint.hash||!/^[a-f0-9]{64}$/u.test(env.IUH_RELAY_SECRET||'')||(azure&&!env.IUH_RELAY_FUNCTION_KEY))throw Error('relay configuration');
  const headers=Object.fromEntries(options.headers);
  const reply=await fetch(endpoint,{method:'POST',redirect:'manual',signal:AbortSignal.timeout(20000),headers:{authorization:`Bearer ${env.IUH_RELAY_SECRET}`,...(azure?{'x-functions-key':env.IUH_RELAY_FUNCTION_KEY}:{}),'content-type':'application/json'},body:JSON.stringify({path:url.pathname+url.search,method:options.method,headers,...(options.body!==undefined?{body:options.body}:{})})});
  if(reply.status===526){await reply.body?.cancel();return new Response(null,{status:526});}
  if(!reply.ok){await reply.body?.cancel();throw Error('relay unavailable');}
  const data=await (await bounded(reply,1400000)).json();
  if(!Number.isInteger(data.status)||data.status<200||data.status>599||!Array.isArray(data.headers)||data.headers.length>64||typeof data.body!=='string'||data.body.length>1333336||data.body.length%4!==0||!/^[A-Za-z0-9+/]*={0,2}$/u.test(data.body))throw Error('relay response');
  const resultHeaders=new Headers();
  const trace=reply.headers.get('x-vercel-id');
  if(typeof trace==='string'&&/^[a-zA-Z0-9:=-]{1,160}$/u.test(trace)){
    resultHeaders.set('x-bot-relay-request',trace);
    const region=trace.split(':')[0];if(/^[a-z]{3}[0-9]$/u.test(region))resultHeaders.set('x-bot-relay-region',region);
  }
  for(const entry of data.headers){
    if(!Array.isArray(entry)||entry.length!==2||!['content-type','location','set-cookie'].includes(entry[0])||typeof entry[1]!=='string'||entry[1].length>20000)throw Error('relay headers');
    resultHeaders.append(...entry);
  }
  const bytes=Uint8Array.from(atob(data.body),c=>c.charCodeAt(0));
  if(bytes.length>1000000)throw Error('relay size');
  return new Response([204,205,304].includes(data.status)?null:bytes,{status:data.status,headers:resultHeaders});
}
