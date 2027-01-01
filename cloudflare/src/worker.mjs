import {fetchIuh,parseEvents,EVENTS} from './iuh.mjs';
import {normalize,observe,formatEvent} from './core.mjs';
import {seal,unseal} from './crypto-login.mjs';
import {sql,get,put,budgetQuery,enqueue,drain,LIMITS} from './storage.mjs';
import {handleAuth,createTicket,json,readJson,prepareCaptcha,authErrorResponse} from './auth.mjs';
import {claimCommand,warnLimit,QUOTA_POLICY} from './quota.mjs';
import {profileOf,subscriberText} from './profiles.mjs';
import {approvedGroups,groupCommand,groupList,groupId,disableGroup,cleanMembershipNotice,isMembershipNotice} from './groups.mjs';
import {newSessionProbe,endSessionProbe,publicSessionProbe,keepSessionAlive} from './session-probe.mjs';
import {inspectSession,sessionHealth,publicSessionHealth,RECOVERY_MS,RECOVERY_GAP_MS} from './session-health.mjs';
import {pollFacebook,facebookStatus,auditFacebookSource} from './facebook.mjs';
import {saveFacebookSession,deleteFacebookSession,createFacebookPair,syncFacebookSession} from './facebook-session.mjs';

export async function scheduledPoll(env,{now=Date.now()}={}){
  // A missing IUH session must not stop the public Facebook source or durable deliveries.
  try{await poll(env,{deliver:false,now});}finally{
    try{await pollFacebook(env,{deliver:false,now});}finally{await drain(env);}
  }
}

export async function poll(env,{force=false,deliver=true,onError=()=>{},now=Date.now()}={}){
  if(env.FREE_ONLY!=='true')return {disabled:true};
  const leaseUntil=now+180000,sendQueued=()=>deliver?drain(env):Promise.resolve();
  // Read state in the same transaction after claiming the lease, never from a stale pre-lock snapshot.
  const claims=await env.DB.batch([budgetQuery(env,'cron'),sql(env,"UPDATE leases SET until_ms=? WHERE id='cron' AND until_ms<=? RETURNING id",leaseUntil,now),sql(env,"SELECT key,value FROM kv WHERE key IN ('active','session','state','groups','sessionProbe','sessionHealth','sessionRecovery')")]);
  const acquired=claims[1].results.length>0;
  if(!claims[0].results.length){if(acquired)await sql(env,"UPDATE leases SET until_ms=0 WHERE id='cron' AND until_ms=?",leaseUntil).run();return {budgetExceeded:true};}
  if(!acquired)return {busy:true};
  let released=false;
  try{
    const values=Object.fromEntries(claims[2].results.map(r=>[r.key,JSON.parse(r.value)]));
    if(!force&&!values.active)return {active:false};
    let saved=values.session;let state=values.state||{};
    const recovery=values.sessionRecovery;
    if(!saved&&recovery){
      if(recovery.until<=now)await sql(env,"DELETE FROM kv WHERE key='sessionRecovery' AND value=?",JSON.stringify(recovery)).run();
      else if(now>=recovery.nextAt){
        const updated={...recovery,nextAt:now+RECOVERY_GAP_MS,attempts:(recovery.attempts||0)+1};
        await sql(env,"UPDATE kv SET value=? WHERE key='sessionRecovery' AND value=?",JSON.stringify(updated),JSON.stringify(recovery)).run();
        try{
          const oldSession=await unseal(recovery.saved,env.SESSION_KEY,'cookie');
          const checked=await inspectSession(oldSession.cookie,env,{retry:false});
          const health=sessionHealth(values.sessionHealth,oldSession,checked,now);
          if(checked.outcome==='ready'){
            const restored=await env.DB.batch([
              sql(env,"INSERT INTO kv(key,value) SELECT 'session',? WHERE NOT EXISTS(SELECT 1 FROM kv WHERE key='session') AND EXISTS(SELECT 1 FROM kv WHERE key='sessionRecovery' AND value=?)",JSON.stringify(recovery.saved),JSON.stringify(updated)),
              sql(env,"INSERT INTO kv(key,value) SELECT 'sessionHealth',? WHERE EXISTS(SELECT 1 FROM kv WHERE key='session' AND value=?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",JSON.stringify(health),JSON.stringify(recovery.saved)),
              sql(env,"DELETE FROM kv WHERE key='sessionRecovery' AND value=?",JSON.stringify(updated))
            ]);
            if(restored[0].meta.changes){saved=recovery.saved;values.sessionHealth=health;await enqueue(env,'session-recovered:'+now,env.OWNER_CHAT_ID,'✅ Đã đọc lại được IUH bằng phiên cũ. Bot tiếp tục theo dõi sự kiện; bạn không cần đăng nhập lại.');}
          }else await sql(env,"INSERT INTO kv(key,value) SELECT 'sessionHealth',? WHERE EXISTS(SELECT 1 FROM kv WHERE key='sessionRecovery' AND value=?) AND NOT EXISTS(SELECT 1 FROM kv WHERE key='session') ON CONFLICT(key) DO UPDATE SET value=excluded.value",JSON.stringify(health),JSON.stringify(updated)).run();
        }catch{/* Keep the encrypted recovery cookie only until its bounded deadline. */}
      }
    }
    if(!saved){if(values.sessionProbe?.enabled)await put(env,'sessionProbe',{...values.sessionProbe,enabled:false,outcome:'no_session',finishedAt:now}).run();await sendQueued();return {auth:'expired'};}
    let session;
    try{session=await unseal(saved,env.SESSION_KEY,'cookie');}catch{
      const deleted=await sql(env,'DELETE FROM kv WHERE key=? AND value=?','session',JSON.stringify(saved)).run();
      if(deleted.meta.changes)await enqueue(env,'auth-invalid:'+now,env.OWNER_CHAT_ID,'🔐 Phiên IUH lưu trữ không còn hợp lệ. Gửi /dangnhap để đăng nhập lại bằng CAPTCHA.',{login:true});
      await sendQueued();return {auth:'expired'};
    }
    const checked=await inspectSession(session.cookie,env);
    const health=sessionHealth(values.sessionHealth,session,checked,now);
    await sql(env,"INSERT INTO kv(key,value) SELECT 'sessionHealth',? WHERE EXISTS(SELECT 1 FROM kv WHERE key='session' AND value=?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",JSON.stringify(health),JSON.stringify(saved)).run();
    const {upstream,parsed}=checked;
    if(checked.outcome!=='ready'){
      if(checked.outcome==='login_required'){
        if(!health.confirmed){state.lastError='Đang xác minh lại phiên IUH; chưa yêu cầu đăng nhập lại';await put(env,'state',state).run();await sendQueued();return {auth:'checking'};}
        const removed=await env.DB.batch([
          sql(env,"INSERT INTO kv(key,value) SELECT 'sessionRecovery',? WHERE EXISTS(SELECT 1 FROM kv WHERE key='session' AND value=?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",JSON.stringify({saved,until:now+RECOVERY_MS,nextAt:now+RECOVERY_GAP_MS,attempts:0}),JSON.stringify(saved)),
          sql(env,'DELETE FROM kv WHERE key=? AND value=?','session',JSON.stringify(saved))
        ]);
        const deleted=removed[1];
        if(deleted.meta.changes)await enqueue(env,'auth:'+now,env.OWNER_CHAT_ID,'🔐 Phiên IUH đã hết hạn. Bấm /dangnhap để lấy liên kết đăng nhập và tự nhập CAPTCHA trên điện thoại. Bot không lưu mật khẩu.',{login:true});
        if(deleted.meta.changes){const ended=endSessionProbe(values.sessionProbe,session,'iuh_session_expired',now);if(ended)await put(env,'sessionProbe',ended).run();}
        state.lastError='Phiên IUH hết hạn';await put(env,'state',state).run();await sendQueued();return {auth:'expired'};
      }
      throw Error('session verification unavailable');
    }
    if(!upstream.response.ok)throw Error('upstream unavailable');
    const events=await Promise.all(parsed.events.map(normalize));
    const observation=observe(state,events);state=observation.state;
    // Durable pending observations keep a large burst from being dropped by the delivery cap.
    const pending=[...(state.pending||[]),...observation.notices];if(pending.length>200)throw Error('notification backlog');
    let recipients=[],count=0;
    if(pending.length){
      recipients=(await sql(env,'SELECT chat FROM subscribers WHERE active=1 LIMIT ?',LIMITS.subscribers).all()).results.map(r=>r.chat);
      recipients=[...new Set([...approvedGroups(values.groups).map(g=>g.id),...recipients])];
      if(!recipients.includes(String(env.OWNER_CHAT_ID)))recipients.unshift(String(env.OWNER_CHAT_ID));
      const room=Math.max(0,LIMITS.publicOutbox-((await sql(env,'SELECT count(*) AS n FROM outbox').first()).n));
      count=Math.min(2,Math.floor(room/Math.max(1,recipients.length)),pending.length);
    }
    const writes=[];
    const kept=await keepSessionAlive(values.sessionProbe,session,upstream.cookie,env);
    upstream.cookie=kept.cookie;
    if(kept.probe)writes.push(put(env,'sessionProbe',kept.probe));
    if(kept.notice)writes.push(sql(env,'INSERT OR IGNORE INTO outbox(id,chat,text,priority) SELECT ?,?,?,1 WHERE (SELECT count(*) FROM outbox)<?','session-probe:'+kept.probe.id,String(env.OWNER_CHAT_ID),kept.notice,LIMITS.ownerOutbox));
    for(const notice of pending.splice(0,count)){
      const sequence=state.sequence=(state.sequence||0)+1;
      const text=formatEvent(notice.event,notice.type==='reopened'?'🔔 Hoạt động IUH vừa mở lại đăng ký':'🎯 Hoạt động điểm rèn luyện IUH mới');
      writes.push(sql(env,"INSERT OR IGNORE INTO outbox(id,chat,text,priority) SELECT ?||':'||recipient.value,recipient.value,?,CASE WHEN recipient.value=? THEN 1 ELSE 0 END FROM json_each(?) AS recipient WHERE recipient.value NOT LIKE '-%' OR EXISTS(SELECT 1 FROM kv WHERE key='groups' AND json_type(kv.value,'$.'||json_quote(CAST(recipient.value AS TEXT))) IS NOT NULL)",`${sequence}:${notice.type}:${notice.event.id}`,text,String(env.OWNER_CHAT_ID),JSON.stringify(recipients)));
    }
    state.pending=pending;writes.push(put(env,'state',state));
    if(upstream.cookie!==session.cookie){const updated=await seal({...session,cookie:upstream.cookie},env.SESSION_KEY);writes.push(sql(env,'UPDATE kv SET value=? WHERE key=? AND value=?',JSON.stringify(updated),'session',JSON.stringify(saved)));}
    // D1 batch is atomic; do not write the baseline without its notification outbox.
    writes.push(sql(env,"UPDATE leases SET until_ms=0 WHERE id='cron' AND until_ms=?",leaseUntil));
    await env.DB.batch(writes);released=true;
    await sendQueued();return {auth:'ready',events:events.length,checkedAt:state.checkedAt};
  }catch(error){
    onError(error);
    const state=await get(env,'state',{});state.lastError='IUH hoặc dịch vụ tạm lỗi; bot sẽ thử ở lượt sau';state.attemptedAt=new Date().toISOString();await put(env,'state',state).run();
    await sendQueued();return {error:'upstream temporarily unavailable'};
  }finally{if(!released)await sql(env,"UPDATE leases SET until_ms=0 WHERE id='cron' AND until_ms=?",leaseUntil).run();}
}

export async function command(env,update,origin){
  const message=update.message,chat=message?.chat;
  if(['group','supergroup'].includes(chat?.type)){
    if(isMembershipNotice(update))await cleanMembershipNotice(env,update);
    else await groupCommand(env,update);
    return;
  }
  if(chat?.type!=='private'||typeof message.text!=='string'||!Number.isSafeInteger(update.update_id))return;
  const id=String(chat.id),cmd=message.text.trim().split(/\s/u)[0].split('@')[0].toLowerCase();
  if(!cmd.startsWith('/'))return;
  const imported=await get(env,'min_update',-1);if(update.update_id<imported)return;
  const claimed=await claimCommand(env,{chat:id,updateId:update.update_id,command:cmd,profile:message.from||chat});
  if(!claimed.accepted){await warnLimit(env,id,claimed);return;}
  const owner=claimed.owner;let text;
  if(cmd==='/start'){
    await sql(env,'UPDATE subscribers SET active=1 WHERE chat=?',id).run();text='✅ Đã bật thông báo sự kiện IUH mới và mở lại đăng ký. Bot tự kiểm tra mỗi phút, không cần treo máy.\n/status — trạng thái\n/events — sự kiện\n/stop — ngừng nhận';
  }else if(cmd==='/stop'){
    if(!owner){await env.DB.batch([sql(env,'UPDATE subscribers SET active=0 WHERE chat=?',id),sql(env,'DELETE FROM outbox WHERE chat=?',id)]);text='Đã ngừng nhận thông báo. Gửi /start để bật lại.';}else text='Chủ bot luôn nhận cảnh báo vận hành. /pause để tạm dừng kiểm tra, /resume để bật lại.';
  }else if(cmd==='/status'){
    const state=await get(env,'state',{}),session=await get(env,'session');
    const queue=owner?await sql(env,'SELECT count(*) AS n,sum(attempts>=5) AS failed FROM outbox').first():null;
    const quota=await sql(env,'SELECT commands,logins FROM command_limits WHERE chat=?',id).first();
    text=`📋 Trạng thái bot IUH\nTheo dõi: ${await get(env,'active',false)?'bật (mỗi phút)':'tạm dừng'}\nPhiên IUH: ${session?'đã lưu (lần kiểm tra gần nhất bên dưới)':'cần chủ bot /dangnhap'}\nKiểm tra thành công: ${state.checkedAt||'chưa có'}\nSự kiện: ${Object.keys(state.events||{}).length}\nQuota lệnh hôm nay: ${quota.commands}/${owner?LIMITS.ownerCommand:LIMITS.userCommands}${owner?`; /dangnhap: ${quota.logins}/${LIMITS.ownerLogin}`:''}\nĐặt lại 07:00 giờ Việt Nam. Thông báo tự động không trừ quota lệnh.\n${queue?`Hàng đợi: ${queue.n}; cần kiểm tra thủ công: ${queue.failed||0}\n`:''}${state.lastError||''}`;
  }else if(cmd==='/events'){
    const state=await get(env,'state',{});text=Object.values(state.events||{}).slice(0,3).map(e=>formatEvent(e)).join('\n\n')||'Chưa có dữ liệu sự kiện.';
  }else if(cmd==='/facebook'){
    const status=await facebookStatus(env);
    const ready=status.pages.filter(page=>page.outcome==='ready').length;
    const checked=status.pages.filter(page=>page.checkedAt).length;
    const pacing=status.pacing;
    const guardLine=pacing?.guarded?`\n⚠️ Đang tạm dừng bảo vệ tài khoản (${pacing.guardReason}) đến ${new Date(pacing.guardUntil+7*3600000).toISOString().slice(0,16).replace('T',' ')} (giờ VN).`:'';
    text=`📘 Facebook IUH: ${status.pages.length} nguồn; đã kiểm tra ${checked}, đọc được dữ liệu ${ready}.\nQuét luân phiên 1 nguồn mỗi ${pacing.minGapMinutes}–${pacing.maxGapMinutes} phút (nghỉ đêm ${pacing.quietHoursVn} giờ VN); trang chính ~${pacing.priorityIntervalMinutes} phút, nguồn khác ~${pacing.standardIntervalMinutes} phút, giãn tối đa ${pacing.maxBackoffHours} giờ khi lỗi.${guardLine}\nTrang chưa trả bài công khai không được coi là đã đọc thành công.`;
    const labels={ready:'đọc được dữ liệu',not_checked:'chưa kiểm tra',no_public_posts:'chưa nhận được dữ liệu bài viết',checkpoint_required:'Facebook yêu cầu checkpoint',login_required:'Facebook yêu cầu đăng nhập',browser_required:'Facebook yêu cầu trình duyệt',redirect_blocked:'chuyển hướng không được hỗ trợ',rate_limited:'Facebook giới hạn lượt đọc',http_error:'nguồn trả lỗi',fetch_error:'chưa kết nối được',response_too_large:'dữ liệu vượt giới hạn đọc',unsupported_content:'nguồn chưa trả trang HTML'};
    if(owner)text+='\n'+status.pages.map(page=>`${page.name}: ${labels[page.outcome]||'chưa đọc được dữ liệu'}; ${page.postCount} bài phù hợp`).join('\n');
  }else if(owner&&(cmd==='/dangnhap'||cmd==='/login')){
    // Verify with IUH, not merely the presence of a saved cookie. Unknown errors
    // must not invalidate a session or trigger an unnecessary login.
    const checked=await poll(env,{force:true,deliver:false});
    if(checked.auth==='ready')text='✅ Bạn đã đăng nhập IUH. Phiên vẫn hoạt động, không cần đăng nhập lại.';
    else if(checked.auth==='expired'&&!await get(env,'session'))text='🔐 Chưa đăng nhập hoặc phiên đã hết hạn. Liên kết riêng hết hạn sau 10 phút, dùng một lần. Tự nhập mật khẩu/CAPTCHA tại đây; không gửi mật khẩu qua Telegram.\n'+await createTicket(env,origin);
    else text='⚠️ Chưa xác minh được phiên IUH (đang kiểm tra hoặc dịch vụ tạm lỗi). Chưa tạo liên kết đăng nhập để tránh đăng nhập lại không cần thiết. Hãy thử /dangnhap sau ít nhất 30 giây.';
  }else if(owner&&(cmd==='/pause'||cmd==='/resume')){
    if(cmd==='/resume'){
      await env.DB.batch([put(env,'active',true),put(env,'facebookPace',{nextAt:0,lastAt:0,guardUntil:0,guardReason:null,guardStrikes:0,alertedAt:null})]);
      text='Đã bật theo dõi IUH mỗi phút và mở lại quét Facebook (nhịp 2–3 phút, nghỉ đêm 00:00–06:00 giờ VN).';
    }else{
      await put(env,'active',false).run();
      text='Đã tạm dừng quét IUH và Facebook. Webhook vẫn nhận lệnh; gửi /resume để bật lại.';
    }
  }else if(owner&&cmd==='/nhom'){
    text=groupList(await get(env,'groups',{}));
  }else if(owner&&cmd==='/tatnhom'){
    const parts=message.text.trim().split(/\s/u);
    if(parts.length!==2||!groupId(parts[1]))text='Gửi /tatnhom ID_NHOM trong chat riêng để gỡ nhóm. Xem ID bằng /nhom; hoặc gửi /tatnhom ngay trong nhóm đó.';
    else {await disableGroup(env,parts[1]);text='Đã tắt thông báo sự kiện IUH cho nhóm '+parts[1]+'.';}
  }else if(owner&&cmd==='/subscribers'){
    const rows=(await sql(env,'SELECT chat,first_name,last_name,username FROM subscribers WHERE active=1 ORDER BY last_command DESC,chat LIMIT ?',LIMITS.subscribers+1).all()).results;
    text=subscriberText(rows,env.OWNER_CHAT_ID);
  }else {text='/start — nhận thông báo\n/status — trạng thái\n/events — sự kiện\n/stop — ngừng nhận\n/help — trợ giúp'+(owner?'\n/dangnhap — đăng nhập IUH bằng CAPTCHA\n/subscribers — số người đăng ký\n/nhom — nhóm nhận thông báo\n/pause — tạm dừng\n/resume — bật theo dõi\nQuota riêng: 100 lệnh/ngày, cách nhau 3 giây; /dangnhap 10 lần/ngày, cách nhau 30 giây.':'\nQuota: 20 lệnh/ngày, cách nhau 5 giây.')+'\nĐặt lại 07:00 giờ Việt Nam; thông báo tự động không trừ quota lệnh.';}
  await enqueue(env,`${claimed.login?'reply-login':'reply'}:${update.update_id}`,id,text,{login:claimed.login});
  await drain(env);
}

export default {
  async scheduled(event,env,ctx){ctx.waitUntil(scheduledPoll(env));},
  async fetch(request,env){
    const url=new URL(request.url);
    if(url.pathname==='/health')return json({service:'iuh-drl-cloud',intervalSeconds:60,freeOnlyConfiguration:env.FREE_ONLY==='true'});
    if(env.FREE_ONLY!=='true'||!env.DB||!env.SESSION_KEY||!env.TELEGRAM_TOKEN||!env.OWNER_CHAT_ID||!env.WEBHOOK_SECRET)return json({error:'Service not configured'},503);
    try{
      if(url.pathname==='/facebook/session-sync'&&request.method==='POST'){
        const token=request.headers.get('authorization')?.replace(/^Bearer /u,'');
        const result=await syncFacebookSession(env,token,await readJson(request,12000));return json(result,result.status||200);
      }
      if(url.pathname==='/telegram'&&request.method==='POST'){
        if(request.headers.get('x-telegram-bot-api-secret-token')!==env.WEBHOOK_SECRET)return json({error:'Unauthorized'},401);
        await command(env,await readJson(request),url.origin);return json({ok:true});
      }
      if(url.pathname==='/login'||url.pathname.startsWith('/auth/'))return await handleAuth(request,env);
      if(url.pathname.startsWith('/admin/')){
        if(!env.ADMIN_SECRET||request.headers.get('authorization')!==`Bearer ${env.ADMIN_SECRET}`)return json({error:'Unauthorized'},401);
        if(url.pathname==='/admin/facebook/pair'&&request.method==='POST'){
          const input=await readJson(request);const result=await createFacebookPair(env,input.accountId);return json(result,result.status||200);
        }
        if(url.pathname==='/admin/facebook/session'&&request.method==='POST'){
          const result=await saveFacebookSession(env,await readJson(request,12000));return json(result,result.status||200);
        }
        if(url.pathname==='/admin/facebook/session'&&request.method==='DELETE')return json(await deleteFacebookSession(env));
        if(url.pathname==='/admin/facebook/status'&&request.method==='GET')return json(await facebookStatus(env));
        if(url.pathname==='/admin/facebook/audit'&&request.method==='POST'){
          const input=await readJson(request);const result=await auditFacebookSource(env,input.index);return json(result,result.status||200);
        }
        if(url.pathname==='/admin/facebook/check'&&request.method==='POST')return json(await pollFacebook(env,{force:true}));
        if(url.pathname==='/admin/session-probe'&&request.method==='GET')return json({probe:publicSessionProbe(await get(env,'sessionProbe'))});
        if(url.pathname==='/admin/session-health'&&request.method==='GET'){
          const recovery=await get(env,'sessionRecovery');
          return json({health:publicSessionHealth(await get(env,'sessionHealth')),recovery:recovery?{until:recovery.until,nextAt:recovery.nextAt,attempts:recovery.attempts}:null});
        }
        if(url.pathname==='/admin/session-probe/start'&&request.method==='POST'){
          const saved=await get(env,'session');if(!saved)return json({error:'Login required'},409);
          let session;try{session=await unseal(saved,env.SESSION_KEY,'cookie');}catch{return json({error:'Login required'},409);}
          const probe=newSessionProbe(session);await put(env,'sessionProbe',probe).run();return json({probe:publicSessionProbe(probe)});
        }
        if(url.pathname==='/admin/session-probe/stop'&&request.method==='POST'){
          const probe=await get(env,'sessionProbe');if(probe?.enabled)await put(env,'sessionProbe',{...probe,enabled:false,outcome:'stopped',finishedAt:Date.now()}).run();return json({ok:true});
        }
        if(url.pathname==='/admin/login-diagnostic'&&request.method==='POST'){
          try{
            const result=await prepareCaptcha({id:'diagnostic',expires:Date.now()+60000},env.SESSION_KEY,env);
            return json({ok:true,stage:'complete',imageType:result.imageType,imageBytes:result.imageBytes});
          }catch(e){return authErrorResponse(e);}
        }
        if(url.pathname==='/admin/check'&&request.method==='POST')return json(await poll(env,{force:true}));
        if(url.pathname==='/admin/test-notify'&&request.method==='POST'){
          const id='selftest:'+crypto.randomUUID();
          await enqueue(env,id,env.OWNER_CHAT_ID,'🧪 Kiểm thử bot IUH: gửi thông báo Telegram thành công. Đây không phải thông báo sự kiện mới.');
          await drain(env);const pending=await sql(env,'SELECT id FROM outbox WHERE id=?',id).first();
          return json({acceptedByTelegram:!pending},pending?503:200);
        }
        if(url.pathname==='/admin/preflight'&&request.method==='POST'){
          const input=await readJson(request);if(typeof input.cookie!=='string'||input.cookie.length>8192)return json({error:'Invalid cookie'},400);
          const page=await fetchIuh(EVENTS,input.cookie,{},env);const parsed=await parseEvents(page.response);
          return json({authenticated:page.response.ok&&parsed.hasTable,eventCount:parsed.events.length});
        }
        if(url.pathname==='/admin/status'){
          const state=await get(env,'state',{});const queue=await sql(env,'SELECT count(*) AS n FROM outbox').first();
          return json({active:await get(env,'active',false),hasSession:Boolean(await get(env,'session')),checkedAt:state.checkedAt,lastError:state.lastError,eventCount:Object.keys(state.events||{}).length,queue:queue.n,groupCount:approvedGroups(await get(env,'groups',{})).length,facebook:await facebookStatus(env),features:{facebookPolling:true,loginSessionCheck:true,subscriberNames:true,neutralNotifications:true,groupNotifications:true,membershipCleanup:true,groupEveryonePrefix:false},quotaPolicy:QUOTA_POLICY,budgets:(await sql(env,'SELECT kind,day,n FROM budget').all()).results});
        }
        if(url.pathname==='/admin/activate'&&request.method==='POST'){await put(env,'active',true).run();return json({ok:true});}
        if(url.pathname==='/admin/pause'&&request.method==='POST'){await put(env,'active',false).run();return json({ok:true});}
        if(url.pathname==='/admin/import'&&request.method==='POST'){
          if(await get(env,'imported',false))return json({error:'Already imported'},409);
          const input=await readJson(request,500000);
          if(typeof input.cookie!=='string'||input.cookie.length>8192||!input.state||!Array.isArray(input.subscribers)||input.subscribers.length>LIMITS.subscribers)return json({error:'Invalid import'},400);
          const cipher=await seal({purpose:'cookie',expires:Date.now()+365*86400000,cookie:input.cookie},env.SESSION_KEY);
          const state={...input.state,pending:input.state.pending||[],pendingNotifications:undefined};
          if(Object.keys(state.history||{}).length>2000)return json({error:'History limit'},400);
          const writes=[put(env,'state',state),put(env,'session',cipher),put(env,'min_update',input.offset||0),put(env,'imported',true),put(env,'active',false)];
          const profiles=input.subscribers.map(s=>({chatId:String(s.chatId),...profileOf(s)}));
          writes.push(sql(env,"INSERT OR REPLACE INTO subscribers(chat,active,first_name,last_name,username) SELECT json_extract(value,'$.chatId'),1,json_extract(value,'$.firstName'),json_extract(value,'$.lastName'),json_extract(value,'$.username') FROM json_each(?)",JSON.stringify(profiles)));
          // Pending local notices are imported by the migration client as per-recipient outbox entries.
          if((input.outbox||[]).length>LIMITS.outbox)return json({error:'Import queue limit'},400);
          writes.push(sql(env,"INSERT OR IGNORE INTO outbox(id,chat,text,priority) SELECT json_extract(value,'$.id'),json_extract(value,'$.chat'),json_extract(value,'$.text'),CASE WHEN json_extract(value,'$.chat')=? THEN 1 ELSE 0 END FROM json_each(?)",String(env.OWNER_CHAT_ID),JSON.stringify(input.outbox||[])));
          await env.DB.batch(writes);return json({ok:true,subscribers:input.subscribers.length});
        }
        return json({error:'Not found'},404);
      }
      return json({error:'Not found'},404);
    }catch{return json({error:'Yêu cầu chưa hoàn tất. Không ghi log thông tin riêng tư; hãy thử lại hoặc gửi /dangnhap mới.'},503);}
  }
};
