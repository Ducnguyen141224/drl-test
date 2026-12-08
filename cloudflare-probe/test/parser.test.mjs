import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Miniflare } from "miniflare";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("HTMLRewriter đọc đúng bảng IUH, HTML entities và trạng thái đăng ký", async () => {
  const mf = new Miniflare({
    modules: true,
    scriptPath: path.join(root, ".private/parser-worker.mjs"),
    modulesRules: [{ type: "ESModule", include: ["**/*.mjs"] }],
    compatibilityDate: "2026-07-01",
  });
  try {
    const html = `<table class="tblDoanvien"><tr><th>TT</th><th>Tên</th></tr>
      <tr><td>1</td><td><a data-target="#myModal_100">Hoạt động <b>A</b> &amp; B (1/20)</a></td><td>2026</td><td>2</td><td>11-10-2026</td><td><a>Đăng ký</a></td></tr>
      <tr><td>2</td><td><a data-target="#myModal_101">Hoạt động C (20/20)</a></td><td>2026</td><td>3</td><td>12-10-2026</td><td>Đã đủ số lượng</td></tr></table>
      <table><tr><td>Không thuộc bảng hoạt động</td></tr></table>`;
    const response = await mf.dispatchFetch("https://probe.local/", { method: "POST", body: html });
    const parsed = await response.json();
    assert.equal(parsed.hasTable, true);
    assert.equal(parsed.events.length, 2);
    assert.deepEqual(parsed.events[0], {
      id: "100", name: "Hoạt động A & B (1/20)", semester: "2026", points: "2",
      deadline: "11-10-2026", status: "Đăng ký", hasRegistrationControl: true,
    });
    assert.equal(parsed.events[1].hasRegistrationControl, false);

    const loggedOut = await mf.dispatchFetch("https://probe.local/", { method: "POST", body: "<html>Đăng nhập</html>" });
    assert.deepEqual(await loggedOut.json(), { hasTable: false, events: [] });
    const login = await mf.dispatchFetch("https://probe.local/login", { method: "POST", body: `<form action="login.html" method="POST"><input type="password" name="password"><input type="hidden" name="csrf" value="mock"><button type="submit" name="btLogin">Đăng nhập</button></form>` });
    assert.deepEqual(await login.json(), { action: "login.html", method: "post", hidden: { csrf: "mock" }, submit: { btLogin: "" }, hasPassword: true });
  } finally { await mf.dispose(); }
});
