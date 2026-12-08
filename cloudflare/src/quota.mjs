import {sql,LIMITS,enqueue,drain} from './storage.mjs';
import {profileOf} from './profiles.mjs';

export const QUOTA_POLICY=Object.freeze({userCommandsPerDay:LIMITS.userCommands,userCooldownSeconds:5,publicCommandsPerDay:LIMITS.command,ownerCommandsPerDay:LIMITS.ownerCommand,ownerCooldownSeconds:3,ownerLoginCommandsPerDay:LIMITS.ownerLogin,loginCooldownSeconds:30,resetTimeVietnam:'07:00',reservedOwnerDeliveriesPerDay:LIMITS.ownerDelivery,reservedLoginDeliveriesPerDay:LIMITS.loginDelivery});

// All three writes are one D1 transaction. A rejected or duplicate request must
// not consume either the per-chat counter or a shared/owner budget.
export async function claimCommand(env,{chat,updateId,command,profile,now=Date.now()}){
  const owner=String(chat)===String(env.OWNER_CHAT_ID);
  const login=owner&&['/dangnhap','/login'].includes(command);
  const kind=login?'ownerLogin':owner?'ownerCommand':'command';
  const limit=login?LIMITS.ownerLogin:owner?LIMITS.ownerCommand:LIMITS.userCommands;
  const cooldown=login?LIMITS.loginCooldownMs:owner?LIMITS.ownerCooldownMs:LIMITS.userCooldownMs;
  const day=new Date(now).toISOString().slice(0,10),id=String(chat);
  const old=await sql(env,'SELECT s.last_update AS previous_update,q.* FROM subscribers s LEFT JOIN command_limits q ON q.chat=s.chat WHERE s.chat=?',id).first();
  if(Math.max(old?.last_update??-1,old?.previous_update??-1)>=updateId)return {accepted:false,reason:'duplicate',owner,login};
  if((old?.[login?'last_login':'last_command']||0)>now-cooldown)return {accepted:false,reason:'cooldown',owner,login};
  if(old?.day===day&&(old[login?'logins':'commands']||0)>=limit)return {accepted:false,reason:'user-limit',owner,login,day};
  const claim=crypto.randomUUID();
  const p=profileOf(profile);
  const counter=login?'logins':'commands',stamp=login?'last_login':'last_command';
  const rows=await env.DB.batch([
    sql(env,`INSERT INTO command_limits(chat,day,commands,logins,last_command,last_login,last_update,claim)
      SELECT ?,?,?,?,?,?,?,? WHERE
      COALESCE((SELECT CASE WHEN day=? THEN n ELSE 0 END FROM budget WHERE kind=?),0)<?
      AND (?=1 OR EXISTS(SELECT 1 FROM subscribers WHERE chat=?) OR (SELECT count(*) FROM subscribers)<?)
      ON CONFLICT(chat) DO UPDATE SET
        day=excluded.day,
        commands=CASE WHEN command_limits.day=excluded.day THEN command_limits.commands+? ELSE ? END,
        logins=CASE WHEN command_limits.day=excluded.day THEN command_limits.logins+? ELSE ? END,
        ${stamp}=excluded.${stamp},last_update=excluded.last_update,claim=excluded.claim
      WHERE command_limits.last_update<excluded.last_update AND command_limits.${stamp}<=?
        AND (command_limits.day<>excluded.day OR command_limits.${counter}<?)
      RETURNING chat`,id,day,login?0:1,login?1:0,login?0:now,login?now:0,updateId,claim,day,kind,LIMITS[kind],owner?1:0,id,LIMITS.subscribers,login?0:1,login?0:1,login?1:0,login?1:0,now-cooldown,limit),
    sql(env,`INSERT INTO budget(kind,day,n) SELECT ?,?,1 WHERE EXISTS(SELECT 1 FROM command_limits WHERE chat=? AND claim=?)
      ON CONFLICT(kind) DO UPDATE SET day=excluded.day,n=CASE WHEN budget.day=excluded.day THEN budget.n+1 ELSE 1 END`,kind,day,id,claim),
    sql(env,`INSERT INTO subscribers(chat,active,last_update,last_command,first_name,last_name,username) SELECT ?,0,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM command_limits WHERE chat=? AND claim=?)
      ON CONFLICT(chat) DO UPDATE SET last_update=excluded.last_update,last_command=excluded.last_command,
        first_name=CASE WHEN ? THEN excluded.first_name ELSE subscribers.first_name END,
        last_name=CASE WHEN ? THEN excluded.last_name ELSE subscribers.last_name END,
        username=CASE WHEN ? THEN excluded.username ELSE subscribers.username END`,id,updateId,now,p.firstName,p.lastName,p.username,id,claim,profile?1:0,profile?1:0,profile?1:0),
  ]);
  if(rows[0].results.length)return {accepted:true,reason:'accepted',owner,login,day};
  // A concurrent winner may have changed the row since the initial read.
  const latest=await sql(env,'SELECT * FROM command_limits WHERE chat=?',id).first();
  const reason=latest?.last_update>=updateId?'duplicate':(latest?.[stamp]||0)>now-cooldown?'cooldown':latest?.day===day&&latest[counter]>=limit?'user-limit':'global-limit';
  return {accepted:false,reason,owner,login,day};
}

export async function warnLimit(env,chat,result){
  if(!['user-limit','global-limit'].includes(result.reason))return;
  const column=result.login?'warned_login':'warned_command';
  const warned=await sql(env,`UPDATE command_limits SET ${column}=? WHERE chat=? AND ${column}<>? RETURNING chat`,result.day,String(chat),result.day).first();
  if(!warned)return; // Once per chat/category/day; never answer every spam request.
  const message=result.login?'Đã hết quota 10 lượt /dangnhap hôm nay (gồm kiểm tra phiên và lấy liên kết).':result.owner?'Đã hết quota 100 lệnh quản trị hôm nay. /dangnhap vẫn có quota riêng.':result.reason==='global-limit'?'Quota lệnh chung cho người dùng thường đã hết hôm nay.':'Bạn đã dùng hết 20 lệnh hôm nay.';
  await enqueue(env,`quota:${column}:${result.day}:${chat}`,chat,`${message}\nHạn mức đặt lại lúc 07:00 giờ Việt Nam. Thông báo sự kiện tự động không trừ quota lệnh.`,{login:result.login});
  await drain(env);
}
