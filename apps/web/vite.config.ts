import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { defineConfig, type Plugin } from "vite";
import type { Locale } from "./src/lib/i18n.js";
import { renderPage } from "./src/lib/page.js";
import {
  loadRetailers,
  normaliseRetailer,
  type LoadResult,
  type RawRetailer,
} from "./src/lib/retailers.js";

const PLACEHOLDER = "<!-- page -->";
const DEV_SCRIPT = '<script type="module" src="/src/main.ts"></script>';

/**
 * Loads a local JSON fixture instead of the data repository. Only honoured by
 * the dev server and by test builds (`--mode test`); production builds refuse it.
 */
async function loadFixture(path: string): Promise<LoadResult> {
  const parsed: unknown = JSON.parse(await readFile(path, "utf8"));
  const retailers = (Array.isArray(parsed) ? parsed : [])
    .map((item) => normaliseRetailer(item as RawRetailer))
    .filter((item) => item !== null);
  console.log(`[modovalle-web] retailers: using local fixture ${path} (${retailers.length})`);
  return { status: retailers.length > 0 ? "ok" : "empty", retailers, message: "fixture" };
}

/**
 * Two static entries: `index.html` (Spanish, served at /) and `en/index.html`
 * (English, served at /en/). Both are rendered at build time with the retailer data.
 *
 * The hook runs after Vite has bundled the shell's script tag, and the bundled
 * <script>/<link rel="stylesheet"> tags are copied into the rendered page. (Rendering
 * before Vite would make it resolve the "/" and "/en/" links as files.)
 */
function pagesPlugin(): Plugin {
  let allowFixture = false;
  return {
    name: "modovalle-pages",
    configResolved(config) {
      allowFixture = config.command === "serve" || config.mode === "test";
    },
    transformIndexHtml: {
      handler: async (html, ctx) => {
        if (!html.includes(PLACEHOLDER)) return html;
        const file = ctx.filename ?? ctx.path;
        const locale: Locale = /(^|[\\/])en[\\/]index\.html$/.test(file) ? "en" : "es";
        const fixture = process.env.MODOVALLE_RETAILERS_FIXTURE;
        let result: LoadResult;
        if (fixture) {
          if (!allowFixture) {
            throw new Error("MODOVALLE_RETAILERS_FIXTURE is only allowed in dev or test builds.");
          }
          result = await loadFixture(fixture);
        } else {
          result = await loadRetailers();
        }
        const page = renderPage(locale, result);
        if (html.includes(DEV_SCRIPT)) return page;
        const tags =
          html.match(
            /<script\b[^>]*\bsrc="[^"]*"[^>]*><\/script>|<link\b[^>]*\brel="stylesheet"[^>]*>/g,
          ) ?? [];
        if (tags.length === 0) {
          throw new Error("No bundled script tag found in the processed HTML shell.");
        }
        return page.replace(DEV_SCRIPT, () => tags.join("\n    "));
      },
    },
  };
}

export default defineConfig({
  appType: "mpa",
  plugins: [pagesPlugin()],
  build: {
    outDir: "dist",
    sourcemap: false,
    rollupOptions: {
      input: {
        es: resolve(import.meta.dirname, "index.html"),
        en: resolve(import.meta.dirname, "en/index.html"),
      },
    },
  },
});
