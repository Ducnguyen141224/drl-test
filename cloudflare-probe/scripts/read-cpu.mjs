import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const account = process.argv[2];
if (!/^[a-f0-9]{32}$/u.test(account || "")) throw new Error("Pass Cloudflare account ID");
const config = await fs.readFile(path.join(process.env.APPDATA, "xdg.config/.wrangler/config/default.toml"), "utf8");
const token = config.match(/^oauth_token\s*=\s*"([^"\r\n]+)"/mu)?.[1];
if (!token) throw new Error("Wrangler OAuth token unavailable");
const headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };
const now = Date.now();
const base = `https://api.cloudflare.com/client/v4/accounts/${account}`;
const response = await fetch(`${base}/workers/observability/telemetry/query`, {
  method: "POST", headers, redirect: "error", body: JSON.stringify({
    queryId: "iuh-cpu-probe", timeframe: { from: now - 60 * 60_000, to: now },
    view: "events", limit: 200, dry: true,
    parameters: { datasets: ["iuh-http-feasibility-probe"], filters: [] },
  }),
});
const data = await response.json();
if (!response.ok || !data.success) {
  console.log(JSON.stringify({ httpStatus: response.status, success: data.success, errors: data.errors?.map(({ code, message }) => ({ code, message })) }));
  process.exitCode = 1;
} else {
  const rows = data.result?.events?.events || data.result?.events || [];
  if (!Array.isArray(rows)) throw new Error("Unexpected telemetry result shape");
  const results = rows.map((row) => {
    const item = row.event || row;
    const workers = item.$workers || {};
    return { timestamp: item.timestamp, scriptName: workers.scriptName,
      path: (() => { try { return new URL(workers.event?.request?.url).pathname; } catch { return undefined; } })(),
      cpuTimeMs: workers.cpuTimeMs, wallTimeMs: workers.wallTimeMs, outcome: workers.outcome,
      newLoginVerified: item.newLoginVerified, eventCount: item.eventCount,
    };
  });
  const report = { testedAt: new Date().toISOString(), source: "Cloudflare Workers Observability", results, resultKeys: Object.keys(data.result || {}) };
  await fs.mkdir(path.join(root, "results"), { recursive: true });
  await fs.writeFile(path.join(root, "results/cpu-check.json"), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
}
