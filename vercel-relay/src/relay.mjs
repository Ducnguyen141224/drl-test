import https from 'node:https';
import {timingSafeEqual} from 'node:crypto';
import {makeIuhAgent} from './tls.mjs';

const ORIGIN='https://doantn.iuh.edu.vn';
const PATHS=new Set(['/captcha/captcha.php','/login.html','/components/com_contact/captcha.php','/doanvien.html@211@Tra-cuu','/doanvien.html','/']);
const REQUEST_LIMIT=24000,RESPONSE_LIMIT=1000000;
const responseHeaders=new Set(['content-type','location','set-cookie']);
const inputHeaders=new Set(['cookie','content-type','origin','referer']);
const fail=(code,status=400)=>Object.assign(Error(code),{code,status});
export function validateInput(input){
  if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(k=>!['path','method','headers','body'].includes(k)))throw fail('INVALID_REQUEST');
  if(typeof input.path!=='string'||!PATHS.has(input.path))throw fail('PATH_REJECTED');
  if(!['GET','POST'].includes(input.method)||(input.method==='POST'&&input.path!=='/login.html'))throw fail('METHOD_REJECTED');
  if(input.body!==undefined&&(typeof input.body!=='string'||Buffer.byteLength(input.body)>12000||input.method!=='POST'))throw fail('BODY_REJECTED');
  if(!input.headers||typeof input.headers!=='object'||Array.isArray(input.headers))throw fail('HEADERS_REJECTED');
  for(const [name,value] of Object.entries(input.headers)){
    if(!inputHeaders.has(name)||typeof value!=='string'||value.length>8192||/[\r\n\u0000]/u.test(value))throw fail('HEADERS_REJECTED');
    if(name==='origin'&&value!==ORIGIN)throw fail('HEADERS_REJECTED');
    if(name==='referer'&&value!==ORIGIN+'/login.html')throw fail('HEADERS_REJECTED');
    if(name==='content-type'&&value!=='application/x-www-form-urlencoded')throw fail('HEADERS_REJECTED');
  }
  if(input.method==='POST'&&input.headers['content-type']!=='application/x-www-form-urlencoded')throw fail('HEADERS_REJECTED');
  return input;
}
function sameSecret(actual,secret){
  if(typeof secret!=='string'||!/^[a-f0-9]{64}$/u.test(secret))return false;
  const expected=Buffer.from('Bearer '+secret),given=Buffer.from(actual||'');
  return given.length===expected.length&&timingSafeEqual(given,expected);
}
export function requestIuh(input,{agent,timeoutMs=8000}={}){
  return new Promise((resolve,reject)=>{
    // Host and URL are fixed independently of user input. Redirects are returned,
    // never followed here; the Worker validates each redirect before the next call.
    const req=https.request(new URL(input.path,ORIGIN),{agent,method:input.method,headers:{...input.headers,'accept-encoding':'identity'},rejectUnauthorized:true,signal:AbortSignal.timeout(timeoutMs)},res=>{
      const chunks=[];let size=0;
      res.on('data',chunk=>{size+=chunk.length;if(size>RESPONSE_LIMIT){res.destroy(fail('UPSTREAM_TOO_LARGE',502));return;}chunks.push(chunk);});
      res.on('error',reject);
      res.on('end',()=>{
        if(res.headers['content-encoding']&&res.headers['content-encoding']!=='identity'){reject(fail('UPSTREAM_ENCODING',502));return;}
        const headers=[];
        for(const [name,value] of Object.entries(res.headers))if(responseHeaders.has(name))for(const v of Array.isArray(value)?value:[value])if(v!==undefined)headers.push([name,String(v)]);
        if(JSON.stringify(headers).length>20000){reject(fail('UPSTREAM_HEADERS',502));return;}
        resolve({status:res.statusCode,headers,body:Buffer.concat(chunks).toString('base64')});
      });
    });
    req.on('error',reject);req.end(input.body);
  });
}
export function createRelay({secret,upstream,now=Date.now}={}){
  let agent,minute=-1,day=-1,minuteCount=0,dayCount=0;
  const reply=(status,jsonBody)=>({status,jsonBody,headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}});
  return async function handle(request){
    try{
      if(request.method!=='POST')return reply(405,{error:'METHOD_REJECTED'});
      if(!sameSecret(request.headers.get('authorization'),secret))return reply(401,{error:'UNAUTHORIZED'});
      if(!/^application\/json(?:;|$)/iu.test(request.headers.get('content-type')||''))return reply(415,{error:'CONTENT_TYPE_REJECTED'});
      if(Number(request.headers.get('content-length'))>REQUEST_LIMIT)return reply(413,{error:'REQUEST_TOO_LARGE'});
      const reader=request.body?.getReader();let size=0;const chunks=[];
      if(reader)try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>REQUEST_LIMIT)throw fail('REQUEST_TOO_LARGE',413);chunks.push(value);}}finally{await reader.cancel();}
      let input;try{input=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{throw fail('INVALID_JSON');}
      validateInput(input);
      const time=now(),m=Math.floor(time/60000),d=Math.floor(time/86400000);
      if(m!==minute){minute=m;minuteCount=0;}if(d!==day){day=d;dayCount=0;}
      if(minuteCount>=30||dayCount>=2000)return reply(429,{error:'RELAY_LIMIT'});
      minuteCount++;dayCount++;
      const result=upstream?await upstream(input):await requestIuh(input,{agent:agent??=makeIuhAgent()});
      return reply(200,result);
    }catch(e){
      if(e?.status&&['INVALID_REQUEST','PATH_REJECTED','METHOD_REJECTED','BODY_REJECTED','HEADERS_REJECTED','REQUEST_TOO_LARGE','INVALID_JSON','UPSTREAM_TOO_LARGE','UPSTREAM_ENCODING','UPSTREAM_HEADERS'].includes(e.code))return reply(e.status,{error:e.code});
      // No upstream text, credentials, cookies, exception details, or URLs in logs.
      const tls=/CERT|SELF_SIGNED|VERIFY_LEAF|TLS/iu.test(e?.code||'');
      return reply(tls?526:502,{error:tls?'UPSTREAM_TLS':'UPSTREAM_UNAVAILABLE'});
    }
  };
}
