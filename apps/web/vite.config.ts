import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { defineConfig, type Plugin } from "vite";
import type { Locale } from "./src/lib/i18n.js";
import { renderPage } from "./src/lib/page.js";
import { renderLlmsTxt, type LlmsBundle } from "./src/lib/llms.js";
import { normaliseRetailer, type LoadResult, type RawRetailer } from "./src/lib/retailers.js";

const PLACEHOLDER = "<!-- page -->";
const DEV_SCRIPT = '<script type="module" src="/src/main.ts"></script>';

const BUNDLE_PATH = resolve(import.meta.dirname, "../mcp/generated/data-bundle.json");

interface DataBundleFile extends LlmsBundle {
  retailers: { file: string; record: RawRetailer }[];
}

function toResult(raw: RawRetailer[], message: string): LoadResult {
  const retailers = raw.map((item) => normaliseRetailer(item)).filter((item) => item !== null);
  return { status: retailers.length > 0 ? "ok" : "empty", retailers, message };
}

/**
 * Loads a local JSON fixture instead of the bundled data. Only honoured by
 * the dev server and by test builds (`--mode test`); production builds refuse it.
 */
async function loadFixture(path: string): Promise<LoadResult> {
  const parsed: unknown = JSON.parse(await readFile(path, "utf8"));
  const retailers = Array.isArray(parsed) ? (parsed as RawRetailer[]) : [];
  console.log(`[modovalle-web] retailers: using local fixture ${path} (${retailers.length})`);
  return toResult(retailers, "fixture");
}

/**
 * Reads the data bundle written by `apps/mcp` (`bundle:data`), which holds every
 * retailer file from the latest ModoValle/data main commit together with that
 * commit's SHA and date. The same bundle is compiled into the MCP function.
 */
async function loadBundle(): Promise<LoadResult> {
  let bundle: DataBundleFile;
  try {
    bundle = JSON.parse(await readFile(BUNDLE_PATH, "utf8")) as DataBundleFile;
  } catch {
    throw new Error(
      `Data bundle not found at ${BUNDLE_PATH}. Run "pnpm --filter @modovalle/mcp bundle:data" first (the web build script does this).`,
    );
  }
  const result: LoadResult = {
    ...toResult(
      bundle.retailers.map((r) => r.record),
      "bundle",
    ),
    electricityTariffs: bundle.tariffs?.length ?? null,
    gasTariffs: bundle.gas_tariffs?.length ?? null,
  };
  console.log(
    `[modovalle-web] retailers: using data bundle (${result.retailers.length}; ${result.electricityTariffs ?? 0} electricity and ${result.gasTariffs ?? 0} gas tariffs)`,
  );
  return result;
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
          result = await loadBundle();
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

async function readBundleFile(): Promise<DataBundleFile> {
  try {
    return JSON.parse(await readFile(BUNDLE_PATH, "utf8")) as DataBundleFile;
  } catch {
    throw new Error(
      "Data bundle not found at " +
        BUNDLE_PATH +
        '. Run "pnpm --filter @modovalle/mcp bundle:data" first (the web build script does this).',
    );
  }
}

/**
 * Writes llms.txt from the data bundle: the Schemas section lists the schema files
 * bundled from ModoValle/data, and the counts and data commit come from the same
 * bundle. In builds it writes dist/llms.txt; the dev server
 * serves the generated text directly.
 */
function llmsPlugin(): Plugin {
  let outDir = "dist";
  return {
    name: "modovalle-llms",
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if ((req.url ?? "").split("?")[0] !== "/llms.txt") {
          next();
          return;
        }
        readBundleFile().then(
          (bundle) => {
            res.setHeader("Content-Type", "text/markdown; charset=utf-8");
            res.end(renderLlmsTxt(bundle));
          },
          (error: unknown) => next(error),
        );
      });
    },
    async closeBundle() {
      if (this.environment && this.environment.name !== "client") return;
      const bundle = await readBundleFile();
      const text = renderLlmsTxt(bundle);
      await writeFile(resolve(outDir, "llms.txt"), text);
      console.log(
        "[modovalle-web] llms.txt: generated with " +
          (bundle.schemas?.length ?? 0) +
          " schema file(s)",
      );
    },
  };
}

export default defineConfig({
  appType: "mpa",
  plugins: [pagesPlugin(), llmsPlugin()],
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
