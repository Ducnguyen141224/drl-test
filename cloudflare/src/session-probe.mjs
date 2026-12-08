import {fetchIuh,parseEvents} from './iuh.mjs';

const INTERVAL=5*60000,WINDOW=45*60000;
export function newSessionProbe(session,now=Date.now()){
  return {id:crypto.randomUUID(),enabled:true,startedAt:now,reportAt:now+WINDOW,sessionExpires:session.expires,lastKeepaliveAt:0,lastVerifiedAt:now,visits:0,failures:0,reported:false,outcome:'observing'};
}
export function endSessionProbe(probe,session,outcome,now=Date.now()){
  if(!probe?.enabled||probe.sessionExpires!==session?.expires)return null;
  return {...probe,enabled:false,outcome,finishedAt:now};
}
export function publicSessionProbe(probe,now=Date.now()){
  if(!probe)return null;
  return {enabled:probe.enabled===true,outcome:probe.outcome,startedAt:new Date(probe.startedAt).toISOString(),lastVerifiedAt:probe.lastVerifiedAt?new Date(probe.lastVerifiedAt).toISOString():null,lastKeepaliveAt:probe.lastKeepaliveAt?new Date(probe.lastKeepaliveAt).toISOString():null,visits:probe.visits,failures:probe.failures,observedMinutes:Math.max(0,Math.floor(((probe.finishedAt||now)-probe.startedAt)/60000)),reported:probe.reported===true};
}
// Only GET requests using the existing session. Never replay a login or bypass
// IUH's authentication. This experiment does not promise to extend server TTL.
export async function keepSessionAlive(probe,session,cookie,env,{now=Date.now(),request=fetchIuh,parse=parseEvents}={}){
  if(!probe?.enabled)return {cookie};
  if(probe.sessionExpires!==session.expires)return {cookie,probe:{...probe,enabled:false,outcome:'session_replaced',finishedAt:now}};
  const next={...probe,lastVerifiedAt:now};let resultCookie=cookie,notice;
  if(!next.lastKeepaliveAt||now-next.lastKeepaliveAt>=INTERVAL){
    next.lastKeepaliveAt=now;
    try{
      const home=await request('/',cookie,{},env),parsed=await parse(home.response);
      if(!home.response.ok||parsed.hasLogin||home.pathname.includes('login'))throw Error('Home not authenticated');
      // Do not replace a known-good cookie with a new anonymous session. Validate
      // any rotation against the protected event table before persisting it.
      if(home.cookie!==cookie){
        const verified=await request('/doanvien.html@211@Tra-cuu',home.cookie,{},env),page=await parse(verified.response);
        if(!verified.response.ok||!page.hasTable||page.hasLogin)throw Error('Cookie rotation unverified');
        resultCookie=verified.cookie;
      }
      next.visits++;
    }catch{next.failures++;}
  }
  if(!next.reported&&now>=next.reportAt){
    next.reported=true;
    const minutes=Math.floor((now-next.startedAt)/60000);
    next.outcome=next.visits>=6?'survived_observation':'insufficient_keepalive_evidence';
    notice=next.visits>=6
      ? `🧪 Kiểm tra giữ phiên IUH: phiên vẫn hợp lệ sau ${minutes} phút theo dõi trên máy chủ. Đã thử truy cập trang chủ ${next.visits} lần; bot tiếp tục đọc sự kiện mỗi phút. Kết quả này chưa bảo đảm phiên sẽ không hết hạn về sau.`
      : `🧪 Kiểm tra phiên IUH: phiên còn hợp lệ sau ${minutes} phút, nhưng chưa đủ lượt giữ phiên thành công để kết luận. Bot tiếp tục theo dõi.`;
  }
  return {cookie:resultCookie,probe:next,notice};
}
