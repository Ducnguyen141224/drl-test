// Destructive scenarios run ONLY in isolated Miniflare with fake credentials/upstreams.
import {Miniflare} from 'miniflare';
import {build} from 'esbuild';
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
const bundle=new URL('../.private/audit-worker.mjs',import.meta.url).pathname.replace(/^\/([A-Za-z]:)/,'$1');
await build({entryPoints:[new URL('../test/harness.mjs',import.meta.url).pathname.replace(/^\/([A-Za-z]:)/,'$1')],outfile:decodeURIComponent(bundle),bundle:true,format:'esm',platform:'browser',target:'es2022'});
let sent=0;
const mf=new Miniflare({modules:true,scriptPath:decodeURIComponent(bundle),compatibilityDate:'2026-07-01',d1Databases:['DB'],bindings:{FREE_ONLY:'true',TELEGRAM_TOKEN:'fake',OWNER_CHAT_ID:'1',SESSION_KEY:'fake',WEBHOOK_SECRET:'fake',ADMIN_SECRET:'fake'},outboundService:async req=>{
  if(new URL(req.url).hostname==='api.telegram.org'){sent++;return Response.json({ok:true,result:{message_id:1}});}
  return new Response('<form><input type="password"></form>');
}});
const call=(route,body)=>mf.dispatchFetch('https://fake.test'+route,{method:body?'POST':'GET',headers:{'content-type':'application/json','x-telegram-bot-api-secret-token':'fake'},body:body?JSON.stringify(body):undefined});
try{
  const db=await mf.getD1Database('DB');for(const q of (await fs.readFile(new URL('../schema.sql',import.meta.url),'utf8')).split(';').filter(q=>q.trim()))await db.prepare(q).run();
  await db.prepare("INSERT INTO subscribers(chat,active,last_update) VALUES ('2',1,1)").run();
  await db.prepare("INSERT INTO command_limits(chat,day,commands,claim) VALUES ('2',?,20,'test')").bind(new Date().toISOString().slice(0,10)).run();
  await call('/telegram',{update_id:10,message:{chat:{id:2,type:'private'},text:'/stop'}});
  const stopBlocked=(await db.prepare("SELECT active FROM subscribers WHERE chat='2'").first()).active===1;
  assert.equal(stopBlocked,true);console.log(JSON.stringify({finding:'stop-blocked-after-user-quota',reproduced:stopBlocked}));
  await db.prepare('DELETE FROM outbox').run();await call('/__seed');
  await db.prepare("INSERT INTO outbox(id,chat,text,due) SELECT 'full:'||value,'2','fake',? FROM json_each(?)").bind(Number.MAX_SAFE_INTEGER,JSON.stringify(Array.from({length:1000},(_,i)=>i))).run();
  assert.equal((await (await call('/__poll')).json()).auth,'expired');
  assert.equal(await db.prepare("SELECT key FROM kv WHERE key='session'").first(),null);
  assert.equal((await db.prepare("SELECT count(*) AS n FROM outbox WHERE priority=2").first()).n,0);
  await db.prepare('DELETE FROM outbox').run();const before=sent;await call('/__poll');
  const alertLost=sent===before&&(await db.prepare('SELECT count(*) AS n FROM outbox').first()).n===0;
  assert.equal(alertLost,true);console.log(JSON.stringify({finding:'expiry-alert-lost-if-all-1000-queue-slots-full',reproduced:alertLost}));
}finally{await mf.dispose();}
