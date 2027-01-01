import {facebookSessionPayload} from './facebook-session.js';
const status=document.querySelector('#status'),button=document.querySelector('#sync'),account=document.querySelector('#account');
const config=await (await fetch('./config.json')).json();
const worker='https://iuh-drl-cloud.iuh-cloudflare-probe.workers.dev';
if(config.worker!==worker)throw Error('Địa chỉ bot không hợp lệ.');
account.textContent='Chỉ đồng bộ tài khoản đã chọn, có ID kết thúc bằng …'+config.accountId.slice(-4)+'.';
button.disabled=Date.now()>=config.expires;
if(button.disabled)status.textContent='Quyền đồng bộ đã hết hạn. Hãy tạo lại gói đồng bộ.';
button.addEventListener('click',async()=>{
  button.disabled=true;status.textContent='Đang đồng bộ…';
  try{
    const cookies=await chrome.cookies.getAll({domain:'facebook.com'});
    const user=cookies.find(cookie=>cookie.name==='c_user'&&cookie.domain==='.facebook.com');
    if(user?.value!==config.accountId)throw Error('Profile Chrome này đang dùng tài khoản khác. Chưa gửi hoặc lưu phiên. Hãy chọn đúng tài khoản mới.');
    const payload=facebookSessionPayload(cookies);
    const response=await fetch(worker+'/facebook/session-sync',{method:'POST',headers:{authorization:'Bearer '+config.token,'content-type':'application/json'},body:JSON.stringify(payload),redirect:'error',signal:AbortSignal.timeout(20000)});
    const result=await response.json();
    if(!response.ok||!result.stored)throw Error(result.error||'Chưa đồng bộ được phiên.');
    status.textContent='Đã lưu phiên mã hóa của tài khoản '+result.accountHint+' vào bot. Cần kiểm tra trực tiếp xem Facebook có chấp nhận phiên từ Cloudflare không. Bạn có thể gỡ tiện ích này sau khi đồng bộ.';
  }catch(error){status.textContent=error.message;button.disabled=Date.now()>=config.expires;}
});
