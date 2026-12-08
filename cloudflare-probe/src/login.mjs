const encoder = new TextEncoder();
const decoder = new TextDecoder();

function base64(bytes) { return btoa(String.fromCharCode(...bytes)); }
async function key(secret) {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(`iuh-probe-login-v1:${secret}`));
  return crypto.subtle.importKey("raw", digest, "AES-GCM", false, ["encrypt", "decrypt"]);
}
export async function seal(value, secret) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await key(secret), encoder.encode(JSON.stringify(value)));
  return `${base64(iv)}.${base64(new Uint8Array(encrypted))}`;
}
export async function unseal(value, secret, purpose) {
  if (typeof value !== "string" || value.length > 16000) throw new Error("Invalid ticket");
  const parts = value.split(".");
  if (parts.length !== 2) throw new Error("Invalid ticket");
  const [iv, ciphertext] = parts.map((part) => Uint8Array.from(atob(part), (char) => char.charCodeAt(0)));
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, await key(secret), ciphertext);
  const result = JSON.parse(decoder.decode(plain));
  if (result.purpose !== purpose || !Number.isFinite(result.expires) || result.expires <= Date.now()) throw new Error("Expired ticket");
  return result;
}

export async function inspectLogin(response) {
  let form;
  const forms = [];
  await new HTMLRewriter().on("form", {
    element(element) {
      form = { action: element.getAttribute("action") || "/login.html", method: (element.getAttribute("method") || "get").toLowerCase(), hidden: {}, submit: {}, hasPassword: false };
      const current = form;
      element.onEndTag(() => { forms.push(current); form = undefined; });
    },
  }).on("form input", {
    element(element) {
      if (!form) return;
      const name = element.getAttribute("name");
      const type = (element.getAttribute("type") || "text").toLowerCase();
      if (type === "password") form.hasPassword = true;
      if (type === "hidden" && name && !element.hasAttribute("disabled")) form.hidden[name] = element.getAttribute("value") || "";
      if (type === "submit" && name && !element.hasAttribute("disabled")) form.submit[name] = element.getAttribute("value") || "";
    },
  }).on("form button", {
    element(element) {
      const name = element.getAttribute("name");
      if (form && name && (element.getAttribute("type") || "submit").toLowerCase() === "submit" && !element.hasAttribute("disabled")) form.submit[name] = element.getAttribute("value") || "";
    },
  }).transform(response).arrayBuffer();
  const login = forms.find((item) => item.hasPassword && item.method === "post");
  if (!login) throw new Error("Unexpected login form");
  return login;
}

export function loginPage() {
  const nonce = base64(crypto.getRandomValues(new Uint8Array(18)));
  return new Response(String.raw`<!doctype html><html lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Kiểm chứng đăng nhập IUH — Cloudflare</title>
<style nonce="${nonce}">body{font:16px system-ui;max-width:620px;margin:40px auto;padding:0 20px;color:#172333;background:#f7f9fc}label{display:block;margin:16px 0 6px}input,button{font:inherit;padding:12px;box-sizing:border-box}input{width:100%}button{margin:12px 8px 0 0;cursor:pointer}#captcha{display:block;margin:16px 0;min-height:40px}#status{white-space:pre-wrap;padding:16px;background:white;border:1px solid #ddd}small{display:block;line-height:1.5}</style>
<h1>Kiểm chứng đăng nhập IUH</h1>
<p>Bản thử riêng trên tài khoản Cloudflare của bạn. Không phải trang chính thức của IUH.</p>
<small>MSSV, mật khẩu và CAPTCHA sẽ đi qua Worker này bằng HTTPS để gửi tới IUH. Không lưu mật khẩu/cookie lên cloud, không ghi đè phiên bot local. Đăng nhập mới có thể khiến IUH thu hồi phiên cũ. Liên kết hết hạn sau 10 phút. Bạn tự nhập CAPTCHA, không có giải tự động.</small>
<button id="begin" type="button">Lấy CAPTCHA mới</button>
<form id="form" hidden>
<label for="mssv">MSSV</label><input id="mssv" name="mssv" autocomplete="username" required maxlength="50">
<label for="password">Mật khẩu IUH</label><input id="password" name="password" type="password" autocomplete="current-password" required maxlength="200">
<img id="captcha" alt="CAPTCHA do IUH cung cấp"><label for="code">Mã CAPTCHA trong ảnh</label><input id="code" name="security_code" autocomplete="off" required maxlength="30">
<button id="submit" type="submit">Đăng nhập thử một lần</button></form>
<p id="status" role="status">Bấm lấy CAPTCHA để bắt đầu.</p>
<script nonce="${nonce}">
const ticket = new URLSearchParams(location.hash.slice(1)).get('ticket');
history.replaceState(null,'',location.pathname);
let session; const form=document.querySelector('#form'); const status=document.querySelector('#status');
async function api(route,body){const r=await fetch(route,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({ticket,...body}),cache:'no-store',redirect:'error'});const data=await r.json();if(!r.ok)throw new Error(data.error||'Yêu cầu thất bại');return data;}
document.querySelector('#begin').onclick=async()=>{form.hidden=true;status.textContent='Đang lấy CAPTCHA trực tiếp từ IUH…';try{const data=await api('/auth/begin',{});session=data.session;document.querySelector('#captcha').src=data.captcha;document.querySelector('#code').value='';form.hidden=false;status.textContent='Nhập thông tin và CAPTCHA. Không gửi mật khẩu trong chat.';}catch(e){status.textContent=e.message;}};
form.onsubmit=async(e)=>{e.preventDefault();const button=document.querySelector('#submit');button.disabled=true;status.textContent='Đang kiểm tra đăng nhập từ Cloudflare…';const password=document.querySelector('#password');try{const data=await api('/auth/submit',{session,mssv:document.querySelector('#mssv').value,password:password.value,security_code:document.querySelector('#code').value});password.value='';form.hidden=true;session=null;status.textContent='ĐĂNG NHẬP THÀNH CÔNG\n'+JSON.stringify(data,null,2);}catch(e){password.value='';session=null;form.hidden=true;status.textContent=e.message+'\nBấm lấy CAPTCHA mới nếu muốn thử lại.';}finally{button.disabled=false;}};
</script></html>`, { headers: {
    "content-type": "text/html; charset=utf-8", "cache-control": "no-store",
    "content-security-policy": `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; img-src data:; connect-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'`,
    "referrer-policy": "no-referrer", "x-content-type-options": "nosniff", "permissions-policy": "camera=(), microphone=(), geolocation=()",
  } });
}

export async function handleLogin(request, env, fetchIuh, parseEvents) {
  const url = new URL(request.url);
  const json = (data, status = 200) => Response.json(data, { status, headers: { "cache-control": "no-store" } });
  if (!env.PROBE_TOKEN || env.LOGIN_PROBE_ENABLED !== "true") return json({ error: "Login probe disabled" }, 401);
  if (url.pathname === "/login" && request.method === "GET") return loginPage();
  if (request.method !== "POST") return json({ error: "Not found" }, 404);
  if (request.headers.get("origin") && request.headers.get("origin") !== url.origin) return json({ error: "Origin rejected" }, 403);
  if (url.pathname === "/auth/ticket") {
    if (request.headers.get("authorization") !== `Bearer ${env.PROBE_TOKEN}`) return json({ error: "Unauthorized" }, 401);
    const expires = Date.now() + 10 * 60_000;
    const ticket = await seal({ purpose: "login", expires, id: crypto.randomUUID() }, env.PROBE_TOKEN);
    return json({ ticket, expires });
  }
  const text = await request.text();
  if (text.length > 20000) return json({ error: "Payload too large" }, 413);
  let input, ticket;
  try { input = JSON.parse(text); ticket = await unseal(input.ticket, env.PROBE_TOKEN, "login"); }
  catch { return json({ error: "Liên kết không hợp lệ hoặc đã hết hạn. Yêu cầu liên kết mới." }, 401); }
  if (url.pathname === "/auth/begin") {
    const login = await fetchIuh("/login.html");
    const form = await inspectLogin(login.response);
    // Lock to the documented IUH host even if the returned form changes.
    if (new URL(form.action, "https://doantn.iuh.edu.vn/login.html").origin !== "https://doantn.iuh.edu.vn") throw new Error("Unexpected form origin");
    const captcha = await fetchIuh("/components/com_contact/captcha.php", login.cookie);
    const type = captcha.response.headers.get("content-type")?.split(";")[0];
    if (!captcha.response.ok || !["image/jpeg", "image/png", "image/gif"].includes(type)) throw new Error("Unexpected CAPTCHA response");
    const bytes = new Uint8Array(await captcha.response.arrayBuffer());
    if (bytes.length > 50000) throw new Error("CAPTCHA too large");
    const session = await seal({ purpose: "session", expires: ticket.expires, ticketId: ticket.id, cookie: captcha.cookie, form }, env.PROBE_TOKEN);
    return json({ session, captcha: `data:${type};base64,${base64(bytes)}`, expires: ticket.expires });
  }
  if (url.pathname === "/auth/submit") {
    let session;
    try { session = await unseal(input.session, env.PROBE_TOKEN, "session"); }
    catch { return json({ error: "Phiên CAPTCHA đã hết hạn hoặc không hợp lệ." }, 401); }
    if (session.ticketId !== ticket.id) return json({ error: "Session mismatch" }, 403);
    if (![input.mssv, input.password, input.security_code].every((value) => typeof value === "string" && value.length > 0 && value.length <= 200)) return json({ error: "Thiếu thông tin đăng nhập." }, 400);
    const body = new URLSearchParams({ ...session.form.hidden, ...session.form.submit, mssv: input.mssv.trim(), password: input.password, security_code: input.security_code.trim() });
    const result = await fetchIuh(new URL(session.form.action, "https://doantn.iuh.edu.vn/login.html").href, session.cookie, {
      method: "POST", body: body.toString(), headers: { "content-type": "application/x-www-form-urlencoded", referer: "https://doantn.iuh.edu.vn/login.html", origin: "https://doantn.iuh.edu.vn" },
    });
    await result.response.body?.cancel();
    const eventsPage = await fetchIuh("/doanvien.html@211@Tra-cuu", result.cookie);
    const parsed = await parseEvents(eventsPage.response);
    const proof = { kind: "login-probe", testedAt: new Date().toISOString(), newLoginVerified: parsed.hasTable && eventsPage.response.ok, eventCount: parsed.events.length, colo: request.cf?.colo || "local" };
    // Explicit allowlist: never log credentials, cookies, tickets or upstream HTML.
    console.log(proof);
    if (!proof.newLoginVerified) return json({ error: "Chưa đăng nhập được. Có thể sai mật khẩu/CAPTCHA hoặc IUH yêu cầu bước bổ sung; không tự thử lại." }, 422);
    return json(proof);
  }
  return json({ error: "Not found" }, 404);
}
