// Isolated regression check. No real credentials, upstream requests or Telegram messages.
import {build} from 'esbuild';
import {Miniflare} from 'miniflare';
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
const root=new URL('../',import.meta.url);
await build({entryPoints:[new URL('test/harness.mjs',root).pathname.replace(/^\/([A-Za-z]:)/,'$1')],outfile:new URL('.private/meta-diagnosis-worker.mjs',root).pathname.replace(/^\/([A-Za-z]:)/,'$1'),bundle:true,format:'esm',platform:'browser',target:'es2022'});
const sent=[];
const mf=new Miniflare({modules:true,scriptPath:new URL('.private/meta-diagnosis-worker.mjs',root).pathname.replace(/^\/([A-Za-z]:)/,'$1'),compatibilityDate:'2026-07-01',d1Databases:['DB'],bindings:{FREE_ONLY:'true',TELEGRAM_TOKEN:'fake',OWNER_CHAT_ID:'1',SESSION_KEY:'fake',WEBHOOK_SECRET:'fake',ADMIN_SECRET:'fake'},outboundService:async request=>{
  if(new URL(request.url).hostname==='api.telegram.org'){sent.push(await request.json());return Response.json({ok:true,result:{message_id:1}});}
  return new Response("<html><head><meta http-equiv='refresh' content='0;URL=login.html'></head><body></body></html>",{headers:{'content-type':'text/html'}});
}});
const call=(path,body,headers={})=>mf.dispatchFetch('https://bot.test'+path,{method:body===undefined?'GET':'POST',headers:{'content-type':'application/json',...headers},body:body===undefined?undefined:JSON.stringify(body)});
try{
  const db=await mf.getD1Database('DB');
  for(const statement of (await fs.readFile(new URL('schema.sql',root),'utf8')).split(';').map(s=>s.trim()).filter(Boolean))await db.prepare(statement).run();
  await call('/__seed');
  const polled=await (await call('/__poll')).json();
  assert.equal(polled.auth,'expired');
  assert.equal(await db.prepare("SELECT value FROM kv WHERE key='session'").first(),null);
  assert.equal(sent.length,1);assert.ok(sent[0].text.includes('Phiên IUH đã hết hạn'));
  await call('/__poll');assert.equal(sent.length,1);
  await call('/telegram',{update_id:1,message:{chat:{id:1,type:'private'},text:'/dangnhap'}},{'x-telegram-bot-api-secret-token':'fake'});
  assert.ok(sent.at(-1).entities[0].url.includes('/login#ticket='));
  assert.equal((await db.prepare('SELECT count(*) AS n FROM tickets').first()).n,1);
  console.log(JSON.stringify({regressionPassed:true,metaRefreshRecognized:true,expiredSessionRemoved:true,loginTicketCreated:true,expiryAlertSentOnce:true}));
}finally{await mf.dispose();}
