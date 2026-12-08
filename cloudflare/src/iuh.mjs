import { decodeHTML } from 'entities';
import {eventDetails} from './event-details.mjs';
import {relayRequest} from './iuh-relay.mjs';
export const ORIGIN = 'https://doantn.iuh.edu.vn';
export const EVENTS = '/doanvien.html@211@Tra-cuu';
export const EVENT_URL = ORIGIN + EVENTS;
export function isLoginRefresh(content) {
  const match=decodeHTML(content||'').match(/^\s*\d+(?:\.\d+)?\s*;\s*url\s*=\s*(.+?)\s*$/iu);
  if(!match)return false;
  let target=match[1];
  if((target.startsWith('"')&&target.endsWith('"'))||(target.startsWith("'")&&target.endsWith("'")))target=target.slice(1,-1).trim();
  if(/[\u0000-\u001f\u007f]/u.test(target))return false;
  try{
    const url=new URL(target,EVENT_URL);
    return url.origin===ORIGIN&&url.pathname==='/login.html';
  }catch{return false;}
}
export async function bounded(response, limit=1_000_000) {
  const reader=response.body?.getReader(); const chunks=[]; let size=0;
  if(reader) try { for(;;) { const {done,value}=await reader.read(); if(done)break; size+=value.length; if(size>limit)throw Error('upstream too large'); chunks.push(value); } } finally { await reader.cancel(); }
  const bytes=new Uint8Array(size); let pos=0; for(const c of chunks){bytes.set(c,pos);pos+=c.length;}
  return new Response(bytes,{status:response.status,headers:response.headers});
}
export async function fetchIuh(path,cookie='',options={},env={}) {
  let url=new URL(path,ORIGIN); if(url.origin!==ORIGIN)throw Error('origin');
  const jar=new Map(cookie.split(';').map(x=>x.trim()).filter(x=>x.includes('=')).map(x=>{const i=x.indexOf('=');return [x.slice(0,i),x.slice(i+1)];}));
  let method=options.method||'GET', body=options.body;
  for(let redirects=0;redirects<=3;redirects++) {
    const headers=new Headers(options.headers); headers.set('cookie',[...jar].map(([k,v])=>`${k}=${v}`).join('; '));
    const response=(env.IUH_RELAY_URL||env.IUH_RELAY_SECRET||env.IUH_RELAY_FUNCTION_KEY)
      ? await relayRequest(url,{method,body,headers},env)
      : await fetch(url,{method,body,headers,redirect:'manual',signal:AbortSignal.timeout(8000)});
    for(const line of response.headers.getSetCookie()) {
      const pair=line.split(';')[0], i=pair.indexOf('='); if(i<1)continue;
      const max=line.match(/;\s*max-age=(-?\d+)/i), exp=line.match(/;\s*expires=([^;]+)/i);
      if(max ? Number(max[1])<=0 : exp && Date.parse(exp[1])<=Date.now())jar.delete(pair.slice(0,i)); else jar.set(pair.slice(0,i),pair.slice(i+1));
    }
    if([301,302,303,307,308].includes(response.status)) {
      const location=response.headers.get('location'); await response.body?.cancel(); if(!location)throw Error('redirect');
      url=new URL(location,url); if(url.origin!==ORIGIN)throw Error('redirect origin');
      if(response.status===303 || ([301,302].includes(response.status)&&method==='POST')){method='GET';body=undefined;}
      continue;
    }
    return {response:await bounded(response),cookie:[...jar].map(([k,v])=>`${k}=${v}`).join('; '),pathname:url.pathname};
  }
  throw Error('redirect limit');
}
export async function parseEvents(response) {
  const rows=[],details=new Map(); let row,cell,modal,skipDetail=0,hasTable=false,hasLogin=false;
  const detailBreak=()=>{if(modal&&modal.text.length<12000)modal.text+='\n';};
  await new HTMLRewriter().on('table.tblDoanvien',{element(){hasTable=true;}})
  .on('input[type=password]',{element(){hasLogin=true;}})
  // IUH can signal an expired session with HTTP 200 and a meta refresh.
  // Recognize only the same-origin login page; never execute/follow page code.
  .on('meta[http-equiv]',{element(e){if(e.getAttribute('http-equiv')?.trim().toLowerCase()==='refresh'&&isLoginRefresh(e.getAttribute('content')))hasLogin=true;}})
  .on('div[id^="myModal_"]',{element(e){
    const id=e.getAttribute('id')?.match(/^myModal_(\d+)$/u)?.[1];if(!id||details.size>=200)return;
    const current={text:''};modal=current;details.set(id,current);e.onEndTag(()=>{if(modal===current)modal=null;});
  },text(t){if(modal&&!skipDetail&&modal.text.length<12000)modal.text+=t.text.slice(0,12000-modal.text.length);}})
  .on('div[id^="myModal_"] script, div[id^="myModal_"] style',{element(e){skipDetail++;e.onEndTag(()=>skipDetail--);}})
  .on('div[id^="myModal_"] p, div[id^="myModal_"] tr, div[id^="myModal_"] li, div[id^="myModal_"] h4, div[id^="myModal_"] button',{element(e){detailBreak();e.onEndTag(detailBreak);}})
  .on('div[id^="myModal_"] br',{element(){detailBreak();}})
  .on('div[id^="myModal_"] td, div[id^="myModal_"] th',{element(e){e.onEndTag(()=>{if(modal&&modal.text.length<12000)modal.text+=' ';});}})
  .on('table.tblDoanvien tr',{element(e){row={cells:[],id:'',hasRegistrationControl:false};const r=row;e.onEndTag(()=>{if(r.cells.length>=6)rows.push(r);row=null;});}})
  .on('table.tblDoanvien tr td',{element(e){if(!row)return;cell={text:''};row.cells.push(cell);e.onEndTag(()=>cell=null);},text(t){if(cell)cell.text+=t.text;}})
  .on('table.tblDoanvien tr td a[data-target]',{element(e){const m=e.getAttribute('data-target')?.match(/myModal_(\d+)/);if(row&&m)row.id=m[1];}})
  .on('table.tblDoanvien tr td:nth-child(6) a, table.tblDoanvien tr td:nth-child(6) button, table.tblDoanvien tr td:nth-child(6) input[type=submit]',{element(){if(row)row.hasRegistrationControl=true;}})
  .transform(response).arrayBuffer();
  if(rows.length>200)throw Error('event limit');
  return {hasTable,hasLogin,events:rows.map(r=>({id:r.id,name:decodeHTML(r.cells[1].text).trim(),semester:decodeHTML(r.cells[2].text).trim(),points:decodeHTML(r.cells[3].text).trim(),deadline:decodeHTML(r.cells[4].text).trim(),status:decodeHTML(r.cells[5].text).trim(),hasRegistrationControl:r.hasRegistrationControl,...eventDetails(decodeHTML(details.get(r.id)?.text||''))}))};
}
