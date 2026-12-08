// Read-only: inspect event markup only; never print credentials, cookies or profile data.
import fs from 'node:fs/promises';
import {unseal} from '../src/crypto-login.mjs';
import {fetchIuh,EVENTS} from '../src/iuh.mjs';
const cfg=JSON.parse(await fs.readFile(new URL('../wrangler.json',import.meta.url),'utf8'));
const secrets=JSON.parse(await fs.readFile(new URL('../.private/cloud-secrets.json',import.meta.url),'utf8'));
const auth=await fs.readFile(`${process.env.APPDATA}/xdg.config/.wrangler/config/default.toml`,'utf8');
const token=auth.match(/^oauth_token\s*=\s*"([^"\r\n]+)"/mu)?.[1];
const r=await fetch(`https://api.cloudflare.com/client/v4/accounts/${cfg.account_id}/d1/database/${cfg.d1_databases[0].database_id}/query`,{method:'POST',headers:{authorization:`Bearer ${token}`,'content-type':'application/json'},body:JSON.stringify({sql:"SELECT value FROM kv WHERE key='session'"}),signal:AbortSignal.timeout(15000)});
const d=await r.json();if(!r.ok||!d.success)throw Error(`D1 HTTP ${r.status}`);
const session=await unseal(JSON.parse(d.result[0].results[0].value),secrets.SESSION_KEY,'cookie');
const page=await fetchIuh(EVENTS,session.cookie),html=await page.response.text();
const modals=[...html.matchAll(/<div\b[^>]*id=["']myModal_\d+["'][\s\S]*?(?=<div\b[^>]*id=["']myModal_|<footer|<script|$)/giu)].map(m=>m[0].slice(0,12000));
const inlineScripts=[...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/giu)].map(m=>m[1]).filter(s=>/myModal|ajax|\.load\(/u.test(s));
console.log(JSON.stringify({status:page.response.status,modalCount:modals.length,modalMarkup:modals,detailScripts:inlineScripts.map(s=>s.slice(0,8000)),eventLinks:[...html.matchAll(/<a\b[^>]*(?:data-target|data-url)=["'][^"']*myModal[^>]*>/giu)].map(m=>m[0])}));
