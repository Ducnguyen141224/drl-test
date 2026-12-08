import fs from "node:fs/promises";
import path from "node:path";

// Read the Wrangler OAuth token locally; never print it or API request headers.
const authPath = path.join(process.env.APPDATA, "xdg.config/.wrangler/config/default.toml");
const config = await fs.readFile(authPath, "utf8");
const token = config.match(/^oauth_token\s*=\s*"([^"\r\n]+)"/mu)?.[1];
if (!token) throw new Error("Wrangler OAuth token unavailable.");
const account = process.argv[2];
if (!/^[a-f0-9]{32}$/u.test(account || "")) throw new Error("Pass your Cloudflare account ID as the first argument.");
for (const endpoint of ["subdomain", "scripts/iuh-http-feasibility-probe/subdomain"]) {
  const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}/workers/${endpoint}`, {
    headers: { authorization: `Bearer ${token}` }, redirect: "error", signal: AbortSignal.timeout(30_000),
  });
  const result = await response.json();
  console.log(JSON.stringify({ endpoint, httpStatus: response.status, success: result.success,
    subdomain: result.result?.subdomain, enabled: result.result?.enabled,
    previewsEnabled: result.result?.previews_enabled,
    errorCodes: result.errors?.map((error) => error.code),
  }));
}
