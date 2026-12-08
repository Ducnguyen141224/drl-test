import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const target = "https://iuh-http-feasibility-probe.iuh-cloudflare-probe.workers.dev";
const token = (await fs.readFile(path.join(root, ".private/probe-token.txt"), "utf8")).trim();
const response = await fetch(`${target}/auth/ticket`, { method: "POST", headers: { authorization: `Bearer ${token}` }, redirect: "error" });
if (!response.ok) throw new Error(`Ticket request HTTP ${response.status}`);
const { ticket, expires } = await response.json();
const url = `${target}/login#${new URLSearchParams({ ticket })}`;
// Scoped link only, never the root bearer or IUH credentials. Caller opens it without printing.
await fs.writeFile(path.join(root, ".private/login-link.json"), JSON.stringify({ url, expires }), { mode: 0o600 });
console.log(JSON.stringify({ url, expires }));
