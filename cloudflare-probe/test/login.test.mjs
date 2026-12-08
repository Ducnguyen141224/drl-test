import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { handleLogin, loginPage, seal, unseal } from "../src/login.mjs";

const secret = "unit-test-only-secret";
const env = { PROBE_TOKEN: secret, LOGIN_PROBE_ENABLED: "true" };
test("Trang nhập có CSP, không lộ secret và script hợp lệ", async () => {
  const page = loginPage();
  assert.match(page.headers.get("content-security-policy"), /frame-ancestors 'none'/u);
  const html = await page.text();
  assert.equal(html.includes(secret), false);
  const script = html.match(/<script[^>]*>([\s\S]*?)<\/script>/u)[1];
  assert.doesNotThrow(() => new vm.Script(script));
  assert.match(html, /type="password"/u);
});
test("Vé mã hóa chống sửa, hết hạn và dùng sai mục đích", async () => {
  const ticket = await seal({ purpose: "login", expires: Date.now() + 60_000, id: "test" }, secret);
  assert.equal((await unseal(ticket, secret, "login")).id, "test");
  await assert.rejects(unseal(ticket, "wrong-key", "login"));
  await assert.rejects(unseal(ticket, secret, "session"));
  const expired = await seal({ purpose: "login", expires: Date.now() - 1 }, secret);
  await assert.rejects(unseal(expired, secret, "login"));
});
test("API đăng nhập từ chối vé sai và request khác origin trước khi gọi IUH", async () => {
  const upstream = () => { throw new Error("Must not call upstream"); };
  const invalid = await handleLogin(new Request("https://probe.local/auth/begin", {
    method: "POST", body: JSON.stringify({ ticket: "invalid" }),
  }), env, upstream);
  assert.equal(invalid.status, 401);
  const crossOrigin = await handleLogin(new Request("https://probe.local/auth/ticket", {
    method: "POST", headers: { origin: "https://elsewhere.invalid", authorization: `Bearer ${secret}` },
  }), env, upstream);
  assert.equal(crossOrigin.status, 403);
});
test("Luồng submit dùng phiên tạm, không trả cookie/mật khẩu và nhận diện bảng", async () => {
  const ticket = await seal({ purpose: "login", expires: Date.now() + 60_000, id: "ticket-1" }, secret);
  const session = await seal({ purpose: "session", expires: Date.now() + 60_000, ticketId: "ticket-1", cookie: "test=session-only", form: { action: "/login.html", hidden: { csrf: "mock" }, submit: { btLogin: "" } } }, secret);
  const calls = [];
  const upstream = async (url, cookie, options) => {
    calls.push({ url, cookie, options });
    return { response: new Response("mock"), cookie: "test=new-session", pathname: "/login.html" };
  };
  const response = await handleLogin(new Request("https://probe.local/auth/submit", {
    method: "POST", body: JSON.stringify({ ticket, session, mssv: "mock-user", password: "mock-password", security_code: "human-code" }),
  }), env, upstream, async () => ({ hasTable: true, events: [{}] }));
  assert.equal(response.status, 200);
  const result = await response.text();
  assert.equal(JSON.parse(result).newLoginVerified, true);
  for (const value of ["mock-user", "mock-password", "session-only", "new-session", ticket, session]) assert.equal(result.includes(value), false);
  assert.equal(calls[0].options.method, "POST");
  assert.equal(new URLSearchParams(calls[0].options.body).get("security_code"), "human-code");
  assert.equal(new URLSearchParams(calls[0].options.body).has("btLogin"), true);
  assert.equal(calls[1].cookie, "test=new-session");
});
test("Luồng login đóng mặc định sau phép thử", async () => {
  const upstream = () => { throw new Error("Must not call upstream"); };
  const response = await handleLogin(new Request("https://probe.local/auth/ticket", {
    method: "POST", headers: { authorization: `Bearer ${secret}` },
  }), { PROBE_TOKEN: secret }, upstream);
  assert.equal(response.status, 401);
});
