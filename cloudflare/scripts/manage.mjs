import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import crypto from 'node:crypto';
import dotenv from '../../node_modules/dotenv/lib/main.js';
import {formatNotification} from '../../src/core.js';
import {profileOf} from '../src/profiles.mjs';
import {approvedGroups} from '../src/groups.mjs';
import {readyToConnect} from '../../azure-relay/deploy/readiness.mjs';
import {readyToConnect as vercelReady} from '../../vercel-relay/deploy/readiness.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),project=path.dirname(root);
const configPath=path.join(root,'wrangler.json');
const config=JSON.parse(await fs.readFile(configPath,'utf8'));
const account=config.account_id,worker=config.name;
const base=`https://${worker}.iuh-cloudflare-probe.workers.dev`;
const action=process.argv[2];
async function wrangler(args,input){
  return new Promise((resolve,reject)=>{
    const child=spawn(process.execPath,[path.join(root,'node_modules/wrangler/bin/wrangler.js'),...args],{cwd:root,windowsHide:true,stdio:['pipe','pipe','pipe'],env:{...process.env,WRANGLER_SEND_METRICS:'false'}});
    let output='';child.stdout.on('data',b=>output+=b);child.stderr.on('data',b=>output+=b);child.stdin.end(input);
    child.on('error',()=>reject(Error('Wrangler could not start')));child.on('exit',code=>code?reject(Error(`Wrangler operation failed (${code}); secrets/output suppressed`)):resolve(output));
  });
}
async function api(route,method='GET',body){
  const auth=await fs.readFile(path.join(process.env.APPDATA,'xdg.config/.wrangler/config/default.toml'),'utf8');
  const token=auth.match(/^oauth_token\s*=\s*"([^"\r\n]+)"/mu)?.[1];if(!token)throw Error('Wrangler login required');
  const r=await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}/${route}`,{method,headers:{authorization:`Bearer ${token}`,'content-type':'application/json'},body:body?JSON.stringify(body):undefined,redirect:'error'});
  const d=await r.json();if(!r.ok||!d.success)throw Error(`Cloudflare API ${r.status}: ${d.errors?.map(x=>x.code).join(',')}`);return d.result;
}
async function guard(){
  const proof=JSON.parse(await fs.readFile(path.join(root,'.private/free-plan.json'),'utf8'));
  if(proof.account!==account||proof.plan!=='Free'||Date.now()-Date.parse(proof.verifiedAt)>30*60000||Date.parse(proof.verifiedAt)>Date.now()+60000)throw Error('Fresh dashboard verification of Workers Free is required (30 minutes). Refuse deployment.');
  const allowed=['name','account_id','main','compatibility_date','workers_dev','preview_urls','observability','triggers','vars','d1_databases'];
  if(Object.keys(config).some(k=>!allowed.includes(k))||config.name!=='iuh-drl-cloud'||config.workers_dev!==true||config.preview_urls!==false||config.vars.FREE_ONLY!=='true'||JSON.stringify(config.triggers.crons)!=='["* * * * *"]'||config.d1_databases.length!==1||config.d1_databases[0].binding!=='DB')throw Error('Configuration is outside the Free-only allowlist');
  if(config.main!=='src/worker.mjs'||Object.keys(config.vars).some(k=>k!=='FREE_ONLY')||Object.keys(config.observability).some(k=>k!=='enabled')||typeof config.observability.enabled!=='boolean'||Object.keys(config.d1_databases[0]).some(k=>!['binding','database_name','database_id'].includes(k))||config.d1_databases[0].database_name!=='iuh-drl-cloud-state')throw Error('Unexpected resource or nested configuration; deployment refused');
  // OAuth lacks Billing Read. A short-lived, explicit dashboard proof is required;
  // default_usage_model=standard is NOT evidence of a Free/Paid subscription.
}
async function secrets(){return JSON.parse(await fs.readFile(path.join(root,'.private/cloud-secrets.json'),'utf8'));}
async function remote(route,method='GET',body){
  const s=await secrets();const r=await fetch(base+route,{method,headers:{authorization:`Bearer ${s.ADMIN_SECRET}`,'content-type':'application/json'},body:body?JSON.stringify(body):undefined,redirect:'error',signal:AbortSignal.timeout(55000)});
  const d=await r.json();if(!r.ok)throw Error(`Cloud operation ${route} HTTP ${r.status}`);return d;
}
async function tg(method,body={}){
  const s=await secrets();const r=await fetch(`https://api.telegram.org/bot${s.TELEGRAM_TOKEN}/${method}`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(15000)});
  const d=await r.json();if(!r.ok||!d.ok)throw Error(`Telegram ${method} failed (${d.error_code||r.status})`);return d.result;
}
try{
  if(action==='init'){
    await guard();let databases=await api('d1/database');let db=databases.find(d=>d.name==='iuh-drl-cloud-state');
    if(!db)db=await api('d1/database','POST',{name:'iuh-drl-cloud-state'});
    console.log(JSON.stringify({databaseId:db.uuid,createdOrReused:true}));
  }else if(action==='schema'){
    await guard();const id=config.d1_databases[0].database_id;if(!/^[a-f0-9-]{36}$/.test(id))throw Error('Database ID required');
    const tables=await api(`d1/database/${id}/query`,'POST',{sql:'PRAGMA table_info(outbox)'});
    if(tables[0].results.length&&!tables[0].results.some(c=>c.name==='priority'))await api(`d1/database/${id}/query`,'POST',{sql:'ALTER TABLE outbox ADD COLUMN priority INTEGER NOT NULL DEFAULT 0'});
    const columns=await api(`d1/database/${id}/query`,'POST',{sql:'PRAGMA table_info(subscribers)'});
    if(columns[0].results.length)for(const column of ['first_name','last_name','username'])if(!columns[0].results.some(c=>c.name===column))await api(`d1/database/${id}/query`,'POST',{sql:`ALTER TABLE subscribers ADD COLUMN ${column} TEXT NOT NULL DEFAULT ''`});
    const schema=await fs.readFile(path.join(root,'schema.sql'),'utf8');
    await api(`d1/database/${id}/query`,'POST',{sql:schema});
    if(tables[0].results.length){
      const s=await secrets();
      await api(`d1/database/${id}/query`,'POST',{sql:"UPDATE outbox SET priority=CASE WHEN id LIKE 'auth:%' OR id LIKE 'auth-invalid:%' OR id LIKE 'login:%' OR id LIKE 'reply-login:%' THEN 2 ELSE 1 END WHERE chat=?",params:[String(s.OWNER_CHAT_ID)]});
    }
    let legacy=[];try{legacy=JSON.parse(await fs.readFile(path.join(project,'data/subscribers.json'),'utf8')).subscribers||[];}catch(e){if(e.code!=='ENOENT')throw e;}
    const profiles=legacy.slice(0,100).map(s=>({chat:String(s.chatId),...profileOf(s)}));
    // Fill missing names only; never revive unsubscribed users or overwrite newer profiles.
    if(profiles.length)await api(`d1/database/${id}/query`,'POST',{sql:`WITH profiles AS (SELECT value AS j FROM json_each(?)) UPDATE subscribers SET
      first_name=CASE WHEN first_name='' THEN (SELECT json_extract(j,'$.firstName') FROM profiles WHERE json_extract(j,'$.chat')=subscribers.chat LIMIT 1) ELSE first_name END,
      last_name=CASE WHEN last_name='' THEN (SELECT json_extract(j,'$.lastName') FROM profiles WHERE json_extract(j,'$.chat')=subscribers.chat LIMIT 1) ELSE last_name END,
      username=CASE WHEN username='' THEN (SELECT json_extract(j,'$.username') FROM profiles WHERE json_extract(j,'$.chat')=subscribers.chat LIMIT 1) ELSE username END
      WHERE chat IN (SELECT json_extract(j,'$.chat') FROM profiles)`,params:[JSON.stringify(profiles)]});
    console.log('D1 additive schema migration ready; existing state preserved.');
  }else if(action==='profiles'){
    const id=config.d1_databases[0].database_id;
    const result=await api(`d1/database/${id}/query`,'POST',{sql:"SELECT chat FROM subscribers WHERE first_name='' AND last_name='' LIMIT 101"});
    let restored=0,unavailable=0;
    for(const row of result[0].results){
      try{
        const p=profileOf(await tg('getChat',{chat_id:row.chat}));
        await api(`d1/database/${id}/query`,'POST',{sql:"UPDATE subscribers SET first_name=?,last_name=?,username=? WHERE chat=? AND first_name='' AND last_name=''",params:[p.firstName,p.lastName,p.username,row.chat]});restored++;
      }catch{unavailable++;}
    }
    console.log(JSON.stringify({restored,unavailable}));
  }else if(action==='deploy'){
    await guard();const output=await wrangler(['deploy','--keep-vars']);
    console.log(JSON.stringify({deployed:true,url:base,version:output.match(/Current Version ID:\s*([a-f0-9-]+)/)?.[1]}));
  }else if(action==='vercel-relay-enable'){
    await guard();
    const relayRoot=path.join(project,'vercel-relay','.private');
    const candidate=vercelReady(JSON.parse(await fs.readFile(path.join(relayRoot,'relay-secrets.json'),'utf8')),JSON.parse(await fs.readFile(path.join(relayRoot,'vercel-live.json'),'utf8')));
    await wrangler(['secret','bulk'],JSON.stringify(candidate));
    const output=await wrangler(['deploy','--keep-vars']);
    try{
      const diagnostic=await remote('/admin/login-diagnostic','POST');
      if(diagnostic.ok!==true)throw Error('Relay diagnostic failed');
      console.log(JSON.stringify({relayEnabled:true,provider:'vercel',url:base,version:output.match(/Current Version ID:\s*([a-f0-9-]+)/)?.[1],imageType:diagnostic.imageType,imageBytes:diagnostic.imageBytes}));
    }catch{
      for(const name of ['IUH_RELAY_URL','IUH_RELAY_SECRET'])await wrangler(['secret','delete',name,'--force']);
      throw Error('Production Vercel validation failed; direct transport restored. No login submitted.');
    }
  }else if(action==='vercel-relay-disable'){
    await guard();
    for(const name of ['IUH_RELAY_URL','IUH_RELAY_SECRET'])await wrangler(['secret','delete',name,'--force']);
    console.log(JSON.stringify({relayEnabled:false,directTransportRestored:true}));
  }else if(action==='relay-enable'){
    await guard();
    const relayRoot=path.join(project,'azure-relay','.private');
    const candidate=readyToConnect(JSON.parse(await fs.readFile(path.join(relayRoot,'relay-secrets.json'),'utf8')),JSON.parse(await fs.readFile(path.join(relayRoot,'azure-live.json'),'utf8')));
    await wrangler(['secret','bulk'],JSON.stringify(candidate));
    const output=await wrangler(['deploy','--keep-vars']);
    try{
      const diagnostic=await remote('/admin/login-diagnostic','POST');
      if(diagnostic.ok!==true)throw Error('Relay diagnostic failed');
      console.log(JSON.stringify({relayEnabled:true,url:base,version:output.match(/Current Version ID:\s*([a-f0-9-]+)/)?.[1],imageType:diagnostic.imageType,imageBytes:diagnostic.imageBytes}));
    }catch{
      // Restore the original direct transport if the final production check fails.
      // No login POST is repeated and no IUH cookie/Telegram token is exported.
      for(const name of ['IUH_RELAY_URL','IUH_RELAY_SECRET','IUH_RELAY_FUNCTION_KEY'])await wrangler(['secret','delete',name,'--force']);
      throw Error('Production relay validation failed; direct transport restored. No login submitted.');
    }
  }else if(action==='relay-disable'){
    await guard();
    for(const name of ['IUH_RELAY_URL','IUH_RELAY_SECRET','IUH_RELAY_FUNCTION_KEY'])await wrangler(['secret','delete',name,'--force']);
    console.log(JSON.stringify({relayEnabled:false,directTransportRestored:true}));
  }else if(action==='secrets'){
    await guard();await fs.mkdir(path.join(root,'.private'),{recursive:true});
    let s;try{s=await secrets();}catch{
      const env=dotenv.parse(await fs.readFile(path.join(project,'.env')));
      if(!env.TELEGRAM_BOT_TOKEN||!env.TELEGRAM_CHAT_ID)throw Error('Missing local Telegram config');
      s={TELEGRAM_TOKEN:env.TELEGRAM_BOT_TOKEN,OWNER_CHAT_ID:env.TELEGRAM_CHAT_ID,SESSION_KEY:crypto.randomBytes(32).toString('hex'),WEBHOOK_SECRET:crypto.randomBytes(32).toString('hex'),ADMIN_SECRET:crypto.randomBytes(32).toString('hex')};
      await fs.writeFile(path.join(root,'.private/cloud-secrets.json'),JSON.stringify(s),{mode:0o600,flag:'wx'});
    }
    await wrangler(['secret','bulk'],JSON.stringify(s));console.log('Secrets uploaded. No values printed.');
  }else if(action==='preflight'){
    const auth=JSON.parse(await fs.readFile(path.join(project,'.auth/iuh-storage-state.json'),'utf8'));
    const cookie=auth.cookies.filter(c=>{const d=c.domain.replace(/^\./,'');return ('doantn.iuh.edu.vn'===d||'doantn.iuh.edu.vn'.endsWith('.'+d))&&(c.expires<=0||c.expires*1000>Date.now());}).map(c=>`${c.name}=${c.value}`).join('; ');
    console.log(JSON.stringify(await remote('/admin/preflight','POST',{cookie})));
  }else if(action==='import'){
    const s=await secrets();const auth=JSON.parse(await fs.readFile(path.join(project,'.auth/iuh-storage-state.json'),'utf8'));
    const cookie=auth.cookies.filter(c=>{const domain=c.domain.replace(/^\./,'');return ('doantn.iuh.edu.vn'===domain||'doantn.iuh.edu.vn'.endsWith('.'+domain))&&(c.expires<=0||c.expires*1000>Date.now());}).map(c=>`${c.name}=${c.value}`).join('; ');
    const state=JSON.parse(await fs.readFile(path.join(project,'data/events-state.json'),'utf8'));
    const subscribers=JSON.parse(await fs.readFile(path.join(project,'data/subscribers.json'),'utf8')).subscribers||[];
    const offset=JSON.parse(await fs.readFile(path.join(project,'data/telegram-offset.json'),'utf8')).offset;
    const recipients=[...new Set([s.OWNER_CHAT_ID,...subscribers.map(x=>String(x.chatId))])];const outbox=[];
    for(const n of state.pendingNotifications||[])for(const chat of recipients)if(!(n.deliveredTo||[]).map(String).includes(chat))outbox.push({id:`import:${n.key}:${chat}`,chat,text:formatNotification(n,'https://doantn.iuh.edu.vn/doanvien.html@211@Tra-cuu').slice(0,4000)});
    console.log(JSON.stringify(await remote('/admin/import','POST',{cookie,state,subscribers,offset,outbox})));
  }else if(action==='facebook-status')console.log(JSON.stringify(await remote('/admin/facebook/status')));
  else if(action==='facebook-check')console.log(JSON.stringify(await remote('/admin/facebook/check','POST')));
  else if(action==='session-health')console.log(JSON.stringify(await remote('/admin/session-health')));
  else if(action==='session-probe-start')console.log(JSON.stringify(await remote('/admin/session-probe/start','POST')));
  else if(action==='session-probe-stop')console.log(JSON.stringify(await remote('/admin/session-probe/stop','POST')));
  else if(action==='session-probe-status')console.log(JSON.stringify(await remote('/admin/session-probe')));
  else if(action==='check')console.log(JSON.stringify(await remote('/admin/check','POST')));
  else if(action==='test-notify')console.log(JSON.stringify(await remote('/admin/test-notify','POST')));
  else if(action==='audit'){
    const settings=await api(`workers/scripts/${worker}/settings`);
    const schedules=await api(`workers/scripts/${worker}/schedules`);
    const bindingTypes=(settings.bindings||[]).map(b=>({name:b.name,type:b.type}));
    console.log(JSON.stringify({worker,observability:settings.observability,schedules,bindingTypes}));
  }else if(action==='status'){
    const status=await remote('/admin/status');const hook=await tg('getWebhookInfo');
    console.log(JSON.stringify({...status,webhook:hook.url,webhookPending:hook.pending_update_count,webhookError:hook.last_error_message||null}));
  }else if(action==='login-diagnostic'){
    const s=await secrets(),start=Date.now();
    const r=await fetch(base+'/admin/login-diagnostic',{method:'POST',headers:{authorization:`Bearer ${s.ADMIN_SECRET}`},redirect:'error',signal:AbortSignal.timeout(25000)});
    const d=await r.json();
    console.log(JSON.stringify({status:r.status,elapsedMs:Date.now()-start,ok:d.ok===true,stage:d.stage,code:d.code,upstreamStatus:d.upstreamStatus,imageType:d.imageType,imageBytes:d.imageBytes}));
    if(!r.ok)process.exitCode=1;
  }else if(action==='group-permissions'){
    const result=await api(`d1/database/${config.d1_databases[0].database_id}/query`,'POST',{sql:"SELECT value FROM kv WHERE key='groups'"});
    const groups=approvedGroups(JSON.parse(result[0].results[0]?.value||'{}')),me=await tg('getMe'),report=[];
    for(const group of groups){
      try{const member=await tg('getChatMember',{chat_id:group.id,user_id:me.id});report.push({title:group.title,status:member.status,canDeleteMessages:member.status==='creator'||(member.status==='administrator'&&member.can_delete_messages===true)});}
      catch{report.push({title:group.title,permissionCheck:'unavailable'});}
    }
    console.log(JSON.stringify({approvedGroups:groups.length,groups:report}));
  }else if(action==='group-commands'){
    const s=await secrets(),scope={type:'chat',chat_id:s.OWNER_CHAT_ID};
    const previous=await tg('getMyCommands',{scope});
    const commands=[...previous.filter(c=>c.command!=='nhom'),{command:'nhom',description:'Xem các nhóm nhận thông báo'}];
    if(commands.length>100)throw Error('Telegram command limit exceeded');
    await tg('setMyCommands',{scope,commands});
    await tg('setMyCommands',{scope:{type:'all_group_chats'},commands:[{command:'batnhom',description:'Chủ bot bật thông báo cho nhóm'},{command:'tatnhom',description:'Chủ bot tắt thông báo cho nhóm'}]});
    const ownerMenu=await tg('getMyCommands',{scope}),groupMenu=await tg('getMyCommands',{scope:{type:'all_group_chats'}});
    if(JSON.stringify(ownerMenu)!==JSON.stringify(commands)||!['batnhom','tatnhom'].every(name=>groupMenu.some(c=>c.command===name)))throw Error('Group menus could not be verified');
    const me=await tg('getMe');
    console.log(JSON.stringify({ownerGroupMenu:true,groupMenu:true,botUsername:me.username,canJoinGroups:me.can_join_groups}));
  }else if(action==='activate'){
    await guard();const s=await secrets();
    const status=await remote('/admin/status');if(!status.hasSession||!status.checkedAt||status.lastError)throw Error('Healthy authenticated check required before cutover');
    const common=[{command:'start',description:'Bật thông báo sự kiện IUH'},{command:'status',description:'Xem trạng thái bot'},{command:'events',description:'Xem sự kiện hiện tại'},{command:'stop',description:'Ngừng nhận thông báo'},{command:'help',description:'Hướng dẫn sử dụng'}];
    await tg('setMyCommands',{commands:common});
    await tg('setMyCommands',{scope:{type:'chat',chat_id:s.OWNER_CHAT_ID},commands:[...common,{command:'dangnhap',description:'Đăng nhập IUH bằng CAPTCHA'},{command:'subscribers',description:'Số người đăng ký'},{command:'nhom',description:'Xem các nhóm nhận thông báo'},{command:'pause',description:'Tạm dừng theo dõi'},{command:'resume',description:'Bật theo dõi mỗi phút'}]});
    await tg('setChatMenuButton',{menu_button:{type:'commands'}});
    await tg('setWebhook',{url:base+'/telegram',secret_token:s.WEBHOOK_SECRET,max_connections:1,allowed_updates:['message'],drop_pending_updates:false});
    await remote('/admin/activate','POST');
    await tg('sendMessage',{chat_id:s.OWNER_CHAT_ID,text:'✅ Bot IUH đã bật theo dõi tự động mỗi 60 giây; không cần treo máy.\n🔐 Hết phiên sẽ báo /dangnhap; tự nhập CAPTCHA trên điện thoại.\n/status để kiểm tra. /pause để tạm dừng.'});
    console.log('Webhook configured, cloud monitoring activated, owner notified.');
  }else if(action==='pause'){console.log(JSON.stringify(await remote('/admin/pause','POST')));}
  else if(action==='rollback'){
    await remote('/admin/pause','POST');await tg('deleteWebhook',{drop_pending_updates:false});console.log('Cloud paused; webhook removed. Local files are unchanged. Re-enable the local task separately.');
  }else throw Error('Use init, schema, profiles, deploy, secrets, preflight, import, check, test-notify, status, audit, group-permissions, group-commands, activate, pause, rollback');
}catch(e){console.error(e.message);process.exitCode=1;}
