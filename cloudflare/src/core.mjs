import { EVENT_URL } from './iuh.mjs';
import {cleanDetail} from './event-details.mjs';
export async function normalize(raw) {
  const name=(raw.name||'').replace(/\s*\(\d+\s*\/\s*\d+\)\s*$/u,'').trim();
  const capacity=(raw.name||'').match(/\((\d+)\s*\/\s*(\d+)\)\s*$/u);
  const status=(raw.status||'').trim();
  const id=raw.id||[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode([name,raw.semester,raw.deadline].join('\0'))))].map(b=>b.toString(16).padStart(2,'0')).join('').slice(0,16);
  return {id:String(id),name,semester:raw.semester,points:raw.points,deadline:raw.deadline,status,
    eventTime:cleanDetail(raw.eventTime),location:cleanDetail(raw.location),
    capacity:capacity?{registered:Number(capacity[1]),limit:Number(capacity[2])}:null,
    canRegister:Boolean(raw.hasRegistrationControl||/đăng ký|tham gia/iu.test(status))&&!['đã đủ số lượng','hết số lượng','hết hạn','đã kết thúc','đã đăng ký'].some(x=>status.toLowerCase().includes(x))};
}
export function observe(previous,events) {
  const history={...(previous.history||previous.events||{})}, notices=[];
  for(const e of events) {
    const old=history[e.id]; if(!old && previous.initialized)notices.push({type:'new',event:e});
    else if(old&&!old.canRegister&&e.canRegister)notices.push({type:'reopened',event:e});
    history[e.id]=e;
  }
  if(Object.keys(history).length>2000)throw Error('history limit');
  return {state:{...previous,history,events:Object.fromEntries(events.map(e=>[e.id,e])),initialized:true,checkedAt:new Date().toISOString(),lastError:null},notices};
}
export function formatEvent(e,heading='🎯 Hoạt động điểm rèn luyện IUH') {
  return [heading,e.name,`Điểm: ${e.points||'Chưa rõ'}`,`Học kỳ: ${e.semester||'Chưa rõ'}`,`Hạn đăng ký: ${e.deadline||'Chưa rõ'}`,`Thời gian tổ chức: ${e.eventTime||'Chưa rõ'}`,`Địa điểm: ${e.location||'Chưa rõ'}`,e.capacity?`Số lượng: ${e.capacity.registered}/${e.capacity.limit}`:'',`Trạng thái: ${e.status||'Chưa rõ'}`,EVENT_URL].filter(Boolean).join('\n').slice(0,3900);
}
