// Read-only timing review: no credentials/content posted, no Telegram send or DB writes.
import fs from 'node:fs/promises';
const config=JSON.parse(await fs.readFile(new URL('../wrangler.json',import.meta.url),'utf8'));
const auth=await fs.readFile(`${process.env.APPDATA}/xdg.config/.wrangler/config/default.toml`,'utf8');
const token=auth.match(/^oauth_token\s*=\s*"([^"\r\n]+)"/mu)?.[1];
const r=await fetch(`https://api.cloudflare.com/client/v4/accounts/${config.account_id}/d1/database/${config.d1_databases[0].database_id}/query`,{method:'POST',headers:{authorization:`Bearer ${token}`,'content-type':'application/json'},body:JSON.stringify({sql:"SELECT value FROM kv WHERE key='state'; SELECT count(*) AS total,sum(active=1) AS active FROM subscribers; SELECT priority,attempts,count(*) AS n FROM outbox GROUP BY priority,attempts;"}),signal:AbortSignal.timeout(15000)});
const d=await r.json();if(!r.ok||!d.success)throw Error(`Read-only D1 HTTP ${r.status}`);
const state=JSON.parse(d.result[0].results[0]?.value||'{}');
const event=e=>({id:e.id,name:e.name,capacity:e.capacity,status:e.status,canRegister:e.canRegister,deadline:e.deadline});
console.log(JSON.stringify({at:new Date().toISOString(),state:{checkedAt:state.checkedAt,attemptedAt:state.attemptedAt,lastError:state.lastError,initialized:state.initialized,sequence:state.sequence,pending:(state.pending||[]).map(n=>({type:n.type,event:event(n.event)})),events:Object.values(state.events||{}).map(event),history:Object.values(state.history||{}).map(event)},subscribers:d.result[1].results,outbox:d.result[2].results}));
