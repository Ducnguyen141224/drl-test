import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
await fs.mkdir(path.join(root, ".private"), { recursive: true });
const tokenPath = path.join(root, ".private/probe-token.txt");
let token;
try { token = (await fs.readFile(tokenPath, "utf8")).trim(); }
catch (error) {
  if (error.code !== "ENOENT") throw error;
  token = crypto.randomBytes(32).toString("hex");
  await fs.writeFile(tokenPath, token, { flag: "wx", mode: 0o600 });
}
const result = spawnSync(process.execPath, [path.join(root, "node_modules/wrangler/bin/wrangler.js"), "secret", "bulk"], {
  cwd: root, input: JSON.stringify({ PROBE_TOKEN: token }), encoding: "utf8",
  env: { ...process.env, WRANGLER_SEND_METRICS: "false" },
});
// Never forward subprocess logs: secret input must not appear in tool output.
if (result.status !== 0) throw new Error("Cloudflare secret setup failed. Secret output was suppressed.");
console.log("PROBE_TOKEN configured. No IUH cookies or Telegram token stored in Cloudflare secrets.");
