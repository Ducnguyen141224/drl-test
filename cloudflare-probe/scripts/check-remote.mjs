import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const target = new URL(process.argv[2]);
if (target.protocol !== "https:" || !target.hostname.endsWith(".workers.dev") || target.username || target.password) {
  throw new Error("Expected the deployed HTTPS workers.dev URL.");
}
const token = (await fs.readFile(path.join(root, ".private/probe-token.txt"), "utf8")).trim();
const health = await fetch(new URL("/health", target), { redirect: "error", signal: AbortSignal.timeout(30_000) });
const description = await health.json();
if (!health.ok || description.service !== "iuh-http-probe" || description.probeOnly !== true) {
  throw new Error("Unexpected probe service. No cookie sent.");
}
const state = JSON.parse(await fs.readFile(path.resolve(root, "../.auth/iuh-storage-state.json"), "utf8"));
const cookie = state.cookies.filter((item) => {
  const domain = item.domain.replace(/^\./u, "");
  return (domain === "doantn.iuh.edu.vn" || "doantn.iuh.edu.vn".endsWith(`.${domain}`)) &&
    (item.expires <= 0 || item.expires * 1000 > Date.now());
}).map((item) => `${item.name}=${item.value}`).join("; ");
const unauth = await fetch(new URL("/check", target), { method: "POST", redirect: "error" });
if (unauth.status !== 401) throw new Error("Remote access protection failed. No cookie sent.");
const results = [];
for (const authenticated of [false, true]) {
  const response = await fetch(new URL("/check", target), {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(60_000),
    headers: { authorization: `Bearer ${token}`, "x-probe-authenticated": String(authenticated), "content-type": "application/json" },
    body: authenticated ? JSON.stringify({ cookie }) : undefined,
  });
  const result = await response.json();
  if (!response.ok) throw new Error(`Remote probe returned HTTP ${response.status}; no credentials logged.`);
  results.push({ authenticated, ...result });
}
const report = {
  runtime: "Deployed Cloudflare Worker", unauthorizedRequestRejected: true,
  results, remoteEdgeVerified: true,
  authenticatedTableVerified: results[1].hasTable,
  newLoginVerified: false, cpuLimitVerified: false,
};
await fs.mkdir(path.join(root, "results"), { recursive: true });
await fs.writeFile(path.join(root, "results/remote-check.json"), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
