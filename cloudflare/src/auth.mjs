import {seal,unseal,inspectLogin,loginPage} from './crypto-login.mjs';
import {sql,put,budget,enqueue} from './storage.mjs';
import {ORIGIN,EVENTS,fetchIuh,parseEvents} from './iuh.mjs';
export const json=(v,status=200)=>Response.json(v,{status,headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}});
const authStages={
  FORM_FETCH:'Không kết nối được tới trang đăng nhập IUH. Hãy thử lại sau ít phút.',
  FORM_HTTP:'Trang đăng nhập IUH đang từ chối hoặc gặp lỗi.',
  FORM_TLS:'Không xác minh được chứng chỉ HTTPS của IUH khi lấy trang đăng nhập. Chưa thể đăng nhập an toàn; không phải lỗi mật khẩu. Cần phía IUH kiểm tra chứng chỉ.',
  FORM_PARSE:'Không đọc được biểu mẫu đăng nhập IUH; cần kiểm tra mẫu trang.',
  FORM_ORIGIN:'Biểu mẫu IUH chuyển tới địa chỉ không được phép; đã dừng để bảo vệ thông tin.',
  CAPTCHA_ORIGIN:'Đường dẫn CAPTCHA IUH không hợp lệ hoặc chưa được hỗ trợ; đã dừng kết nối.',
  CAPTCHA_FETCH:'Không tải được ảnh CAPTCHA từ IUH. Hãy thử lại sau ít phút.',
  CAPTCHA_HTTP:'Máy chủ CAPTCHA IUH đang từ chối hoặc gặp lỗi.',
  CAPTCHA_TLS:'Không xác minh được chứng chỉ HTTPS của IUH khi tải CAPTCHA. Đã dừng kết nối để bảo vệ thông tin.',
  CAPTCHA_TYPE:'IUH không trả về ảnh CAPTCHA hợp lệ.',
  CAPTCHA_SIZE:'Ảnh CAPTCHA không hợp lệ hoặc vượt giới hạn an toàn.',
  CAPTCHA_ENCODE:'Không xử lý được ảnh CAPTCHA trên máy chủ bot.',
  SESSION_SEAL:'Không tạo được phiên CAPTCHA bảo mật trên máy chủ bot.',
  LOGIN_POST:'Không gửi được yêu cầu đăng nhập tới IUH. Lấy liên kết /dangnhap mới; không tự gửi lại mật khẩu.',
  LOGIN_HTTP:'Máy chủ IUH gặp lỗi khi nhận đăng nhập. Lấy liên kết /dangnhap mới.',
  LOGIN_TLS:'Không xác minh được chứng chỉ HTTPS của IUH khi gửi đăng nhập. Đã dừng; không tự gửi lại mật khẩu.',
  VERIFY_FETCH:'Chưa xác minh được kết quả đăng nhập từ IUH. Lấy liên kết /dangnhap mới.',
  VERIFY_HTTP:'Trang xác minh IUH đang từ chối hoặc gặp lỗi. Chưa thể kết luận mật khẩu/CAPTCHA sai.',
  VERIFY_TLS:'Không xác minh được chứng chỉ HTTPS của IUH khi kiểm tra phiên. Chưa thể kết luận đăng nhập thành công.',
  VERIFY_PARSE:'Không đọc được trang xác minh đăng nhập IUH. Lấy liên kết /dangnhap mới.',
  PROCESSING:'Lỗi xử lý đăng nhập trên máy chủ bot. Thử lại hoặc lấy liên kết /dangnhap mới.',
};
function authFailure(code,upstreamStatus){const e=Error(code);e.authCode=code;if(Number.isInteger(upstreamStatus))e.upstreamStatus=upstreamStatus;return e;}
function checkUpstream(response,httpCode,tlsCode){if(!response.ok)throw authFailure([525,526].includes(response.status)?tlsCode:httpCode,response.status);}
async function step(code,fn){try{return await fn();}catch(e){if(e?.authCode)throw e;throw authFailure(code);}}
export function authErrorResponse(error){
  const code=Object.hasOwn(authStages,error?.authCode)?error.authCode:'PROCESSING';
  return json({error:authStages[code]+` [${code}]`,code,...(Number.isInteger(error?.upstreamStatus)?{upstreamStatus:error.upstreamStatus}:{})},503);
}
export async function prepareCaptcha(ticket,secret,env={}){
  const login=await step('FORM_FETCH',()=>fetchIuh('/login.html','',{},env));
  checkUpstream(login.response,'FORM_HTTP','FORM_TLS');
  const form=await step('FORM_PARSE',()=>inspectLogin(login.response));
  if(new URL(form.action,ORIGIN+'/login.html').origin!==ORIGIN)throw authFailure('FORM_ORIGIN');
  let captchaPath;
  try {
    const captchaUrl=new URL(form.captchaSrc||'/components/com_contact/captcha.php',ORIGIN+'/login.html');
    if(captchaUrl.origin!==ORIGIN||captchaUrl.username||captchaUrl.password||captchaUrl.search||captchaUrl.hash||!['/captcha/captcha.php','/components/com_contact/captcha.php'].includes(captchaUrl.pathname))throw Error('CAPTCHA origin');
    captchaPath=captchaUrl.pathname;
  }catch{throw authFailure('CAPTCHA_ORIGIN');}
  const captcha=await step('CAPTCHA_FETCH',()=>fetchIuh(captchaPath,login.cookie,{},env));
  checkUpstream(captcha.response,'CAPTCHA_HTTP','CAPTCHA_TLS');
  const type=captcha.response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase();
  if(!['image/jpeg','image/png','image/gif'].includes(type))throw authFailure('CAPTCHA_TYPE');
  const bytes=new Uint8Array(await step('CAPTCHA_FETCH',()=>captcha.response.arrayBuffer()));
  if(!bytes.length||bytes.length>50000)throw authFailure('CAPTCHA_SIZE');
  const image=await step('CAPTCHA_ENCODE',()=>`data:${type};base64,${btoa(String.fromCharCode(...bytes))}`);
  const session=await step('SESSION_SEAL',()=>seal({purpose:'captcha',expires:ticket.expires,ticketId:ticket.id,form,cookie:captcha.cookie},secret));
  return {captcha:image,session,imageType:type,imageBytes:bytes.length};
}
export async function readJson(request,max=20000){
  const reader=request.body?.getReader();let size=0,text='';const decoder=new TextDecoder();
  if(reader)try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>max)throw Error('payload limit');text+=decoder.decode(value,{stream:true});}}finally{await reader.cancel();}
  return JSON.parse(text+decoder.decode());
}
export async function createTicket(env,origin){
  await sql(env,'DELETE FROM tickets WHERE expires<?',Date.now()).run();
  const id=crypto.randomUUID(),expires=Date.now()+600000;
  await sql(env,'INSERT INTO tickets(id,expires) VALUES (?,?)',id,expires).run();
  return `${origin}/login#ticket=${encodeURIComponent(await seal({purpose:'login',id,expires},env.SESSION_KEY))}`;
}
export async function handleAuth(request,env){
  try{return await handleAuthInner(request,env);}catch(e){return authErrorResponse(e);}
}
async function handleAuthInner(request,env){
  const url=new URL(request.url);
  if(url.pathname==='/login'&&request.method==='GET')return loginPage();
  if(request.method!=='POST'||!['/auth/begin','/auth/submit'].includes(url.pathname))return json({error:'Not found'},404);
  if(request.headers.get('origin')!==url.origin)return json({error:'Origin rejected'},403);
  let input,ticket;
  try{input=await readJson(request);ticket=await unseal(input.ticket,env.SESSION_KEY,'login');}catch{return json({error:'Liên kết hết hạn hoặc không hợp lệ. Gửi /dangnhap để lấy liên kết mới.'},401);}
  if(!await budget(env,'auth'))return json({error:'Đã đạt giới hạn đăng nhập hôm nay.'},429);
  const record=await sql(env,'SELECT * FROM tickets WHERE id=? AND expires>? AND used=0',ticket.id,Date.now()).first();
  if(!record)return json({error:'Liên kết đã dùng hoặc hết hạn. Gửi /dangnhap.'},401);
  if(url.pathname==='/auth/begin'){
    const claimed=await sql(env,'UPDATE tickets SET begins=begins+1 WHERE id=? AND used=0 AND begins<5 RETURNING id',ticket.id).first();
    if(!claimed)return json({error:'Đã lấy CAPTCHA quá nhiều lần. Gửi /dangnhap.'},429);
    const {captcha,session}=await prepareCaptcha(ticket,env.SESSION_KEY,env);
    return json({captcha,session});
  }
  let session;try{session=await unseal(input.session,env.SESSION_KEY,'captcha');}catch{return json({error:'CAPTCHA hết hạn. Lấy ảnh mới.'},401);}
  if(session.ticketId!==ticket.id)return json({error:'Session mismatch'},403);
  if(![input.mssv,input.password,input.security_code].every(v=>typeof v==='string'&&v.length>0&&v.length<=200))return json({error:'Thiếu thông tin.'},400);
  // Consumed before contacting IUH: concurrent/replayed submissions cannot reuse credentials.
  const claimed=await sql(env,'UPDATE tickets SET used=1,attempts=attempts+1 WHERE id=? AND used=0 AND expires>? RETURNING id',ticket.id,Date.now()).first();
  if(!claimed)return json({error:'Liên kết đã dùng. Gửi /dangnhap để thử lại.'},409);
  const body=new URLSearchParams({...session.form.hidden,...session.form.submit,mssv:input.mssv.trim(),password:input.password,security_code:input.security_code.trim()});
  const result=await step('LOGIN_POST',()=>fetchIuh(new URL(session.form.action,ORIGIN+'/login.html').href,session.cookie,{method:'POST',body:body.toString(),headers:{'content-type':'application/x-www-form-urlencoded',origin:ORIGIN,referer:ORIGIN+'/login.html'}},env));
  checkUpstream(result.response,'LOGIN_HTTP','LOGIN_TLS');
  await result.response.body?.cancel();
  const page=await step('VERIFY_FETCH',()=>fetchIuh(EVENTS,result.cookie,{},env));
  checkUpstream(page.response,'VERIFY_HTTP','VERIFY_TLS');
  const parsed=await step('VERIFY_PARSE',()=>parseEvents(page.response));
  if(!page.response.ok||!parsed.hasTable)return json({error:'Đăng nhập thất bại (mật khẩu/CAPTCHA). Gửi /dangnhap để thử lại; bot không lưu mật khẩu.'},422);
  const saved=await seal({purpose:'cookie',expires:Date.now()+365*86400000,cookie:page.cookie},env.SESSION_KEY);
  await env.DB.batch([put(env,'session',saved),sql(env,"DELETE FROM kv WHERE key IN ('sessionRecovery','sessionHealth')"),sql(env,'DELETE FROM tickets')]);
  await enqueue(env,'login:'+ticket.id,env.OWNER_CHAT_ID,'✅ Đã đăng nhập IUH. Bot sẽ tự kiểm tra mỗi phút; bạn có thể tắt máy.',{login:true});
  return json({ok:true,message:'Đã lưu phiên mã hóa. Bot tự theo dõi mỗi phút. Có thể đóng trang này.',eventCount:parsed.events.length});
}
