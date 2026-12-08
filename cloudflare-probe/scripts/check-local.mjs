import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { Miniflare } from "miniflare";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const project = path.resolve(root, "..");
const state = JSON.parse(await fs.readFile(path.join(project, ".auth/iuh-storage-state.json"), "utf8"));
const cookie = state.cookies.filter((item) => {
  const domain = item.domain.replace(/^\./u, "");
  return ("doantn.iuh.edu.vn" === domain || "doantn.iuh.edu.vn".endsWith(`.${domain}`)) &&
    (item.expires <= 0 || item.expires * 1000 > Date.now());
}).map((item) => `${item.name}=${item.value}`).join("; ");
const token = crypto.randomBytes(32).toString("hex");
const mf = new Miniflare({
  modules: true,
  scriptPath: path.join(root, ".private/worker.mjs"),
  compatibilityDate: "2026-07-01",
  bindings: { PROBE_TOKEN: token },
});
try {
  const results = [];
  const unauth = await mf.dispatchFetch("https://probe.local/check", { method: "POST" });
  if (unauth.status !== 401) throw new Error("Probe authentication check failed.");
  for (const authenticated of [false, true]) {
    const response = await mf.dispatchFetch("https://probe.local/check", {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "x-probe-authenticated": String(authenticated) },
      body: authenticated ? JSON.stringify({ cookie }) : undefined,
    });
    const result = await response.json();
    results.push({ authenticated, ...result });
    if (!response.ok) throw new Error(`Worker probe HTTP ${response.status}.`);
  }
  const previous = JSON.parse(await fs.readFile(path.join(project, "data/events-state.json"), "utf8"));
  const normalized = (items) => items.map((item) => ({
    id: item.id, name: item.name.replace(/\s*\(\d+\s*\/\s*\d+\)\s*$/u, "").trim(),
    semester: item.semester, points: item.points, deadline: item.deadline, status: item.status,
  })).sort((a, b) => a.id.localeCompare(b.id));
  const fieldsMatchLocal = JSON.stringify(normalized(results[1].events)) === JSON.stringify(normalized(Object.values(previous.events || {})));
  const report = {
    runtime: "Local workerd/Miniflare; NOT Cloudflare edge",
    unauthorizedRequestRejected: true,
    results,
    fieldsMatchLocal,
    remoteEdgeVerified: false,
    cpuLimitVerified: false,
  };
  await fs.mkdir(path.join(root, "results"), { recursive: true });
  await fs.writeFile(path.join(root, "results/local-check.json"), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
} finally { await mf.dispose(); }
