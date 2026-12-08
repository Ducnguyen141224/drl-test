import {fetchIuh} from '../../cloudflare/src/iuh.mjs';
import {prepareCaptcha,authErrorResponse} from '../../cloudflare/src/auth.mjs';
export default {async fetch(request,env){
  try{
    const input=await request.json();
    if(input.operation==='captcha')return Response.json(await prepareCaptcha({id:'test-ticket',expires:Date.now()+60000},'test-secret',env));
    const result=await fetchIuh(input.path,input.cookie||'',input.options||{},env);
    return Response.json({status:result.response.status,cookie:result.cookie,pathname:result.pathname,text:await result.response.text()});
  }catch(e){return authErrorResponse(e);}
}};
