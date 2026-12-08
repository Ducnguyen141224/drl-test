// Diagnostic only: no deployment, DDL/DML, Telegram messages or billing changes.
import fs from 'node:fs/promises';
const config=JSON.parse(await fs.readFile(new URL('../wrangler.json',import.meta.url),'utf8'));
const auth=await fs.readFile(`${process.env.APPDATA}/xdg.config/.wrangler/config/default.toml`,'utf8');
const token=auth.match(/^oauth_token\s*=\s*"([^"\r\n]+)"/mu)?.[1];
if(!token)throw Error('Wrangler login required');
const account=config.account_id,worker=config.name,db=config.d1_databases[0].database_id;
async function api(route,sql){
  const r=await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}/${route}`,{method:sql?'POST':'GET',headers:{authorization:`Bearer ${token}`,'content-type':'application/json'},body:sql?JSON.stringify({sql}):undefined,redirect:'error',signal:AbortSignal.timeout(20000)});
  const d=await r.json();if(!r.ok||!d.success)throw Error(`Read-only API HTTP ${r.status}, codes ${(d.errors||[]).map(e=>e.code).join(',')}`);return d.result;
}
const settings=await api(`workers/scripts/${worker}/settings`);
const [subdomain,deployments,database,probe,checks]=await Promise.all([
  api(`workers/scripts/${worker}/subdomain`),api(`workers/scripts/${worker}/deployments`),api(`d1/database/${db}`),api('workers/scripts/iuh-http-feasibility-probe/subdomain'),
  api(`d1/database/${db}/query`, `PRAGMA quick_check;
    SELECT count(*) AS total,sum(active=1) AS active,sum(active=1 AND first_name='' AND last_name='') AS active_without_name FROM subscribers;
    SELECT count(*) AS total,sum(priority=2) AS login_alerts,sum(attempts>=5) AS exhausted_retries FROM outbox;
    SELECT key,length(value) AS stored_bytes FROM kv WHERE key IN ('session','state','active');
    SELECT name FROM sqlite_master WHERE type='index' AND name LIKE 'outbox%';
    SELECT (SELECT count(*) FROM command_limits) AS command_records,(SELECT count(*) FROM tickets) AS login_tickets,(SELECT count(*) FROM leases WHERE until_ms>strftime('%s','now')*1000) AS active_leases;`),
]);
console.log(JSON.stringify({checkedAt:new Date().toISOString(),currentVersions:deployments.deployments?.[0]?.versions?.map(v=>({id:v.version_id,percentage:v.percentage})),workerRoute:subdomain,probeRoute:probe,database:{name:database.name,fileSizeBytes:database.file_size,numTables:database.num_tables},configuration:{bindingTypes:(settings.bindings||[]).map(b=>b.type),freeOnly:(settings.bindings||[]).find(b=>b.name==='FREE_ONLY')?.text==='true',observability:settings.observability??'not returned by settings API',logpush:settings.logpush,tailConsumers:(settings.tail_consumers||[]).length},databaseChecks:checks.map(r=>r.results)}));
