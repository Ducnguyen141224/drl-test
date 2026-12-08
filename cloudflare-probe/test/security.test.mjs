import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Miniflare } from "miniflare";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("Bản thử đóng mặc định, không lộ binding và không chấp nhận lệnh lạ", async () => {
  const mf = new Miniflare({
    modules: true,
    scriptPath: path.join(root, ".private/worker.mjs"),
    compatibilityDate: "2026-07-01",
    bindings: { PROBE_TOKEN: "test-only-secret" },
  });
  try {
    const health = await mf.dispatchFetch("https://probe.local/health");
    assert.deepEqual(await health.json(), { service: "iuh-http-probe", probeOnly: true });
    for (const authorization of [undefined, "Bearer wrong-token"]) {
      const response = await mf.dispatchFetch("https://probe.local/check", {
        method: "POST", headers: authorization ? { authorization } : {},
      });
      assert.equal(response.status, 401);
      assert.equal(response.headers.get("cache-control"), "no-store");
      assert.equal((await response.text()).includes("test-only-secret"), false);
    }
    const headers = { authorization: "Bearer test-only-secret" };
    const missingCookie = await mf.dispatchFetch("https://probe.local/check", {
      method: "POST", headers: { ...headers, "x-probe-authenticated": "true" },
    });
    assert.equal(missingCookie.status, 409);
    const unknown = await mf.dispatchFetch("https://probe.local/dangnhap", { headers });
    assert.equal(unknown.status, 404);
    const wrongMethod = await mf.dispatchFetch("https://probe.local/check", { headers });
    assert.equal(wrongMethod.status, 404);
  } finally { await mf.dispose(); }

  const closed = new Miniflare({
    modules: true, scriptPath: path.join(root, ".private/worker.mjs"),
    compatibilityDate: "2026-07-01",
  });
  try {
    const response = await closed.dispatchFetch("https://probe.local/check", {
      method: "POST", headers: { authorization: "Bearer undefined" },
    });
    assert.equal(response.status, 401);
  } finally { await closed.dispose(); }
});
