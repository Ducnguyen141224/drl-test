import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import test, { after, before } from "node:test";

// Ảnh JPEG 1x1 hợp lệ, đủ để kiểm tra luồng tải CAPTCHA.
const IMAGE = Buffer.from(
  "/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0a" +
  "HBwcJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPDs0NDT/wAALCAABAAEBAREA/8QAFAABAQAAAAAA" +
  "AAAAAAAAAAAAAAv/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/a" +
  "AAwDAQACEQMRAD8AmwA/9k=",
  "base64",
);

const CORRECT_CODE = "abc12";
const TARGET_PATH = "/doanvien.html@211@Tra-cuu";

let server;
let port;
let runtimeDir;
let module;
let mode = "ok";
let expectedPassword = "mat-khau-dung";

function loginPage(csrf, message = "") {
  return `<html><body>
    ${message ? `<div class="alert">${message}</div>` : ""}
    <form method="post" action="login.html" name="frmLogin">
      <input type="hidden" name="csrf" value="${csrf}" />
      <input type="text" name="mssv" />
      <input type="password" name="password" />
      <input type="text" name="security_code" />
      <button type="submit" name="btLogin"></button>
    </form></body></html>`;
}

before(async () => {
  const sessions = new Map();
  server = http.createServer(async (request, response) => {
    const url = new URL(request.url, "http://127.0.0.1");
    const cookieSid = /PHPSESSID=([^;]+)/u.exec(request.headers.cookie || "")?.[1];
    const sid = cookieSid || `s${sessions.size + 1}`;

    if (url.pathname === "/login.html" && request.method === "GET") {
      sessions.set(sid, { csrf: `csrf-${sid}`, loggedIn: sessions.get(sid)?.loggedIn || false });
      response.writeHead(200, {
        "content-type": "text/html; charset=utf-8",
        "set-cookie": `PHPSESSID=${sid}; path=/; HttpOnly`,
      });
      response.end(loginPage(sessions.get(sid).csrf));
      return;
    }

    if (url.pathname === "/captcha/captcha.php") {
      response.writeHead(200, { "content-type": "image/jpeg" });
      response.end(IMAGE);
      return;
    }

    if (url.pathname === "/login.html" && request.method === "POST") {
      const chunks = [];
      for await (const chunk of request) chunks.push(chunk);
      const form = new URLSearchParams(Buffer.concat(chunks).toString());
      const session = sessions.get(sid) || { csrf: `csrf-${sid}`, loggedIn: false };
      let message = "";
      if (mode === "locked") message = "Bạn đã đăng nhập sai quá nhiều lần. Vui lòng thử lại sau 15 phút.";
      else if (form.get("security_code") !== CORRECT_CODE) message = "Mã xác nhận không đúng";
      else if (form.get("password") !== expectedPassword) message = "MSSV hoặc mật khẩu không đúng";
      else if (form.get("csrf") !== session.csrf) message = "Phiên làm việc đã hết hạn";
      else session.loggedIn = true;

      sessions.set(sid, session);
      response.writeHead(200, {
        "content-type": "text/html; charset=utf-8",
        "set-cookie": `PHPSESSID=${sid}; path=/; HttpOnly`,
      });
      response.end(loginPage(session.csrf, message));
      return;
    }

    if (url.pathname === TARGET_PATH) {
      const loggedIn = Boolean(sessions.get(sid)?.loggedIn);
      response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      response.end(loggedIn
        ? '<html><body><table class="tblDoanvien"><tr><th>x</th></tr></table></body></html>'
        : "<html><body>Vui lòng đăng nhập</body></html>");
      return;
    }

    response.writeHead(404);
    response.end("not found");
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  port = server.address().port;

  runtimeDir = await fs.mkdtemp(path.join(os.tmpdir(), "iuh-login-test-"));
  process.env.IUH_URL = `http://127.0.0.1:${port}${TARGET_PATH}`;
  process.env.IUH_MSSV = "12345678";
  process.env.IUH_PASSWORD = "mat-khau-dung";
  process.env.IUH_AUTH_STATE = path.join(runtimeDir, "session.json");
  process.env.LOGIN_STATE_FILE = path.join(runtimeDir, "login-state.json");
  process.env.CAPTCHA_PROVIDER = "telegram";
  process.env.LOGIN_MAX_ATTEMPTS = "1";
  module = await import("../src/iuh-login.js");
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
});

async function resetFiles() {
  mode = "ok";
  expectedPassword = "mat-khau-dung";
  await fs.rm(path.join(runtimeDir, "session.json"), { force: true });
  await fs.rm(path.join(runtimeDir, "login-state.json"), { force: true });
}

test("ghi được storageState khi CAPTCHA đúng", async () => {
  await resetFiles();
  const result = await module.autoLoginOnce({ solver: async () => CORRECT_CODE });
  assert.equal(result.ok, true);
  const state = JSON.parse(await fs.readFile(path.join(runtimeDir, "session.json"), "utf8"));
  assert.ok(Array.isArray(state.cookies));
  assert.ok(state.cookies.some((cookie) => cookie.name === "PHPSESSID"));
  assert.ok(state.cookies[0].domain.includes("iuh"));
});

test("CAPTCHA sai thì không ghi phiên và báo CAPTCHA_WRONG", async () => {
  await resetFiles();
  await assert.rejects(
    module.autoLoginOnce({ solver: async () => "zzzzz" }),
    (error) => error.code === "CAPTCHA_WRONG",
  );
  await assert.rejects(fs.access(path.join(runtimeDir, "session.json")));
});

test("phát hiện khóa 15 phút và ghi mốc thời gian", async () => {
  await resetFiles();
  mode = "locked";
  await assert.rejects(
    module.autoLoginOnce({ solver: async () => CORRECT_CODE }),
    (error) => error.code === "LOCKED" && Date.parse(error.lockedUntil) > Date.now(),
  );
  const state = JSON.parse(await fs.readFile(path.join(runtimeDir, "login-state.json"), "utf8"));
  assert.ok(Date.parse(state.lockedUntil) > Date.now());
});

test("đang trong thời gian khóa thì không gọi tới server", async () => {
  let solves = 0;
  await assert.rejects(
    module.autoLoginOnce({ solver: async () => { solves += 1; return CORRECT_CODE; } }),
    (error) => error.code === "LOCKED",
  );
  assert.equal(solves, 0);
});

test("mật khẩu sai thì dừng ngay, không thử lại", async () => {
  await resetFiles();
  expectedPassword = "mat-khau-khac";
  let solves = 0;
  await assert.rejects(
    module.autoLoginOnce({
      solver: async () => {
        solves += 1;
        return CORRECT_CODE;
      },
    }),
    (error) => error.code === "BAD_CREDENTIALS",
  );
  assert.equal(solves, 1);
});
