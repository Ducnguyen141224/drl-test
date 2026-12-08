import { build } from "esbuild";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
for (const [entry, name] of [["src/worker.mjs", "worker"], ["test/parser-worker.mjs", "parser-worker"]]) {
  await build({
    entryPoints: [path.join(root, entry)],
    outfile: path.join(root, `.private/${name}.mjs`),
    bundle: true,
    format: "esm",
    platform: "browser",
    target: "es2022",
  });
}
