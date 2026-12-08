const clean=value=>String(value||'').replace(/[\p{Cc}\p{Cf}]/gu,'').replace(/\s+/gu,' ').trim().slice(0,80);
export function profileOf(value={}){
  return {firstName:clean(value.first_name??value.firstName),lastName:clean(value.last_name??value.lastName),username:String(value.username||'').replace(/[^a-zA-Z0-9_]/g,'').slice(0,32)};
}
export function subscriberText(rows,owner){
  const members=rows.filter(r=>String(r.chat)!==String(owner));
  return [`👥 Người đăng ký: ${members.length}`,`Tổng người nhận kể cả chủ bot: ${members.length+1}`,
    ...members.slice(0,20).map((r,i)=>{
      const p=profileOf(r),name=[p.firstName,p.lastName].filter(Boolean).join(' ').slice(0,80)||'Không có tên';
      return `${i+1}. ${name}${p.username?` (@${p.username})`:''}`;
    }),members.length>20?`Đang hiển thị 20/${members.length} người gần nhất.`:''].filter(Boolean).join('\n');
}
