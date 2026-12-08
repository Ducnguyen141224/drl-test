import {sql,get,LIMITS,enqueue,drain,telegram} from './storage.mjs';
import {claimCommand,warnLimit} from './quota.mjs';

const clean=value=>String(value||'').replace(/[\p{Cc}\p{Cf}]/gu,'').replace(/\s+/gu,' ').trim().slice(0,80);
export const groupId=value=>Number.isSafeInteger(Number(value))&&Number(value)<0&&/^-[1-9]\d*$/u.test(String(value));
export function approvedGroups(value={}){
  if(!value||typeof value!=='object'||Array.isArray(value))return [];
  return Object.entries(value).filter(([id,g])=>groupId(id)&&g&&typeof g==='object').slice(0,LIMITS.groups).map(([id,g])=>({id,title:clean(g.title)||'Nhóm Telegram'}));
}
export function groupList(value){
  const groups=approvedGroups(value);
  return ['👥 Nhóm nhận thông báo: '+groups.length+'/'+LIMITS.groups,...groups.map((g,i)=>`${i+1}. ${g.title} (${g.id})`),'Thêm bot vào nhóm, rồi chính chủ bot gửi /batnhom để bật hoặc /tatnhom để tắt.','Không còn truy cập nhóm: gửi /tatnhom ID_NHOM trong chat riêng để gỡ.','Đăng nhập và cảnh báo phiên chỉ gửi riêng cho chủ bot.'].join('\n');
}
export async function disableGroup(env,id){
  if(!groupId(id))throw Error('Invalid group');
  await env.DB.batch([sql(env,"UPDATE kv SET value=json_remove(value,?) WHERE key='groups'",'$.'+JSON.stringify(String(id))),sql(env,'DELETE FROM outbox WHERE chat=?',String(id))]);
}
export function isMembershipNotice(update,now=Date.now()){
  const m=update?.message;
  const user=u=>u&&Number.isSafeInteger(u.id)&&u.id>0;
  return ['group','supergroup'].includes(m?.chat?.type)&&groupId(m.chat.id)
    &&Number.isSafeInteger(update.update_id)&&update.update_id>=0
    &&Number.isSafeInteger(m.message_id)&&m.message_id>0
    &&Number.isSafeInteger(m.date)&&m.date*1000<=now+60000&&now-m.date*1000<48*3600000
    &&m.text===undefined&&m.caption===undefined&&!m.forward_origin&&!m.forward_date
    &&((Array.isArray(m.new_chat_members)&&m.new_chat_members.length>0&&m.new_chat_members.every(user))||user(m.left_chat_member));
}
export async function cleanMembershipNotice(env,update){
  if(!isMembershipNotice(update))return;
  const m=update.message,id=String(m.chat.id),path='$.'+JSON.stringify(id);
  const day=new Date().toISOString().slice(0,10),claim=crypto.randomUUID();
  // Claim and charge atomically, only while the group remains approved. Keep one
  // bounded high-water mark per group, not an unbounded table of deleted messages.
  const rows=await env.DB.batch([
    sql(env,`UPDATE kv SET value=json_set(value,?,?,?,?) WHERE key='groups'
      AND json_type(value,?)='object'
      AND COALESCE(json_extract(value,?),-1)<?
      AND COALESCE((SELECT CASE WHEN day=? THEN n ELSE 0 END FROM budget WHERE kind='cleanup'),0)<?
      RETURNING key`,path+'.cleanupUpdate',update.update_id,path+'.cleanupClaim',claim,path,path+'.cleanupUpdate',update.update_id,day,LIMITS.cleanup),
    sql(env,`INSERT INTO budget(kind,day,n) SELECT 'cleanup',?,1 WHERE EXISTS
      (SELECT 1 FROM kv WHERE key='groups' AND json_extract(value,?)=?)
      ON CONFLICT(kind) DO UPDATE SET day=excluded.day,n=CASE WHEN budget.day=excluded.day THEN budget.n+1 ELSE 1 END`,day,path+'.cleanupClaim',claim),
  ]);
  if(!rows[0].results.length)return;
  // Best effort once: no deletion backlog, retries, alerts or event delivery drain.
  // Permission errors must not break Telegram webhook processing or IUH polling.
  try{await telegram(env,'deleteMessage',{chat_id:id,message_id:m.message_id});}catch{}
}
export async function groupCommand(env,update){
  const m=update.message,chat=m?.chat;
  // Never trust a group's identity, anonymous admin, forward or another member as the owner.
  if(!['group','supergroup'].includes(chat?.type)||!groupId(chat.id)||m.sender_chat||m.forward_origin||m.forward_from||m.forward_from_chat||m.forward_date||m.from?.is_bot||String(m.from?.id)!==String(env.OWNER_CHAT_ID)||typeof m.text!=='string'||!Number.isSafeInteger(update.update_id))return;
  const token=m.text.trim().split(/\s/u)[0],match=token.match(/^\/(batnhom|tatnhom)(?:@([a-zA-Z0-9_]+))?$/iu);
  if(!match)return; // Ignore all /dangnhap, /status and member commands in groups without DB access.
  if(match[2]){const me=await telegram(env,'getMe',{});if(me.username?.toLowerCase()!==match[2].toLowerCase())return;}
  if(update.update_id<await get(env,'min_update',-1))return;
  const claimed=await claimCommand(env,{chat:String(env.OWNER_CHAT_ID),updateId:update.update_id,command:'/'+match[1].toLowerCase(),profile:m.from});
  if(!claimed.accepted){await warnLimit(env,String(env.OWNER_CHAT_ID),claimed);return;}
  const id=String(chat.id),path='$.'+JSON.stringify(id),enable=match[1].toLowerCase()==='batnhom';let text;
  if(enable){
    const value=JSON.stringify({title:clean(chat.title)||'Nhóm Telegram'});
    const changed=await sql(env,`INSERT INTO kv(key,value) VALUES ('groups',json_object(?,json(?)))
      ON CONFLICT(key) DO UPDATE SET value=json_set(kv.value,?,json(?))
      WHERE json_type(kv.value,?) IS NOT NULL OR (SELECT count(*) FROM json_each(kv.value))<? RETURNING key`,id,value,path,value,path,LIMITS.groups).first();
    text=changed?'✅ Đã bật thông báo sự kiện IUH mới và mở lại đăng ký cho nhóm này. Bot tự kiểm tra mỗi phút. Chủ bot gửi /tatnhom trong nhóm để tắt.':`Đã đạt giới hạn ${LIMITS.groups} nhóm nhận thông báo. Chủ bot xem /nhom trong chat riêng.`;
  }else{
    await disableGroup(env,id);
    text='Đã tắt thông báo sự kiện IUH cho nhóm này. Chủ bot gửi /batnhom trong nhóm để bật lại.';
  }
  await enqueue(env,`group-reply:${update.update_id}`,id,text);
  await drain(env);
}
