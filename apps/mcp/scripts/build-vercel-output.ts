/**
 * Assembles a Vercel Build Output (https://vercel.com/docs/build-output-api) that
 * serves the static website and the MCP function together:
 *
 *   apps/web/.vercel/output/config.json
 *   apps/web/.vercel/output/static/**            (copy of apps/web/dist)
 *   apps/web/.vercel/output/functions/_mcp.func/  (bundled MCP server, Node.js)
 *
 * The deploy workflow uploads it with `vercel deploy --prebuilt`.
 * The MCP function is a single bundled CommonJS file with the data bundle inside,
 * so it has no runtime dependencies and never reads files or the network for data.
 */
import { build } from "esbuild";
import { cp, mkdir, rm, stat, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

import { MCP_FUNCTION_PATH, vercelOutputConfig } from "./vercel-config.js";
import {
  AI_CATALOG_PATH,
  SERVER_CARD_PATH,
  renderAiCatalogJson,
  renderServerCardJson,
} from "../src/server-card.js";

const here = import.meta.dirname;
const mcpRoot = resolve(here, "..");
const webRoot = resolve(mcpRoot, "../web");
const dist = resolve(webRoot, "dist");
const output = resolve(webRoot, ".vercel/output");

await stat(dist).catch(() => {
  throw new Error(`${dist} not found. Build the website first.`);
});
await stat(resolve(mcpRoot, "generated/data-bundle.json")).catch(() => {
  throw new Error("generated/data-bundle.json not found. Run the data bundle step first.");
});

await rm(output, { recursive: true, force: true });
await mkdir(resolve(output, "static"), { recursive: true });
await cp(dist, resolve(output, "static"), { recursive: true });
// vercel.json only described the old static-only upload of dist; the prebuilt output uses config.json.
await rm(resolve(output, "static/vercel.json"), { force: true });
const cardFile = resolve(output, "static" + SERVER_CARD_PATH);
await mkdir(resolve(cardFile, ".."), { recursive: true });
await writeFile(cardFile, renderServerCardJson());
const catalogFile = resolve(output, "static" + AI_CATALOG_PATH);
await mkdir(resolve(catalogFile, ".."), { recursive: true });
await writeFile(catalogFile, renderAiCatalogJson());

const funcDir = resolve(output, "functions" + MCP_FUNCTION_PATH + ".func");
await mkdir(funcDir, { recursive: true });

await build({
  entryPoints: [resolve(mcpRoot, "src/http.ts")],
  outfile: resolve(funcDir, "index.js"),
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node22",
  minify: false,
  sourcemap: false,
  logLevel: "info",
  // Some dependencies may reference import.meta.url; give it a valid value in CJS.
  banner: {
    js: 'const __import_meta_url = require("node:url").pathToFileURL(__filename).href;',
  },
  define: { "import.meta.url": "__import_meta_url" },
  // Vercel calls module.exports as the handler; unwrap the ESM default export.
  footer: { js: "module.exports = module.exports.default;" },
});

// The repository package.json files declare "type": "module"; mark the bundled .js as CommonJS.
await writeFile(resolve(funcDir, "package.json"), JSON.stringify({ type: "commonjs" }) + "\n");

await writeFile(
  resolve(funcDir, ".vc-config.json"),
  JSON.stringify(
    {
      runtime: "nodejs22.x",
      handler: "index.js",
      launcherType: "Nodejs",
      shouldAddHelpers: false,
      supportsResponseStreaming: true,
      maxDuration: 30,
    },
    null,
    2,
  ) + "\n",
);

await writeFile(resolve(output, "config.json"), JSON.stringify(vercelOutputConfig, null, 2) + "\n");

console.log(`[modovalle] vercel: wrote ${output}`);
