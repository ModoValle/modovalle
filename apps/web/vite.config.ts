import { buildComparatorPayload, hydrateComparatorDataset } from "./src/lib/comparator-catalog.js";
import { renderComparatorPage } from "./src/lib/comparator-page.js";
import { renderComparatorApp } from "./src/lib/comparator-render.js";
import { DEFAULT_STATE } from "./src/lib/comparator-state.js";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { defineConfig, type Plugin } from "vite";
import type { Locale } from "./src/lib/i18n.js";
import { renderPage } from "./src/lib/page.js";
import { injectUmami, umamiScriptTag } from "./src/lib/umami.js";
import { renderLlmsTxt, type LlmsBundle } from "./src/lib/llms.js";
import { renderMcpPage } from "./src/lib/mcp-page.js";
import {
  AI_CATALOG_PATH,
  SERVER_CARD_PATH,
  renderAiCatalogJson,
  renderServerCardJson,
} from "../mcp/src/server-card.js";
import {
  buildCatalogIndex,
  hubPath,
  renderRetailerPage,
  renderRobotsTxt,
  renderSitemapXml,
  renderSupplyHub,
  renderTariffPage,
  renderTariffsHub,
  retailerPath,
  tariffPath,
  type CatalogBundle,
} from "./src/lib/catalog.js";
import { normaliseRetailer, type LoadResult, type RawRetailer } from "./src/lib/retailers.js";

const PLACEHOLDER = "<!-- page -->";
const DEV_SCRIPT = '<script type="module" src="/src/main.ts"></script>';
const CMP_PLACEHOLDER = "<!-- comparator -->";
const CMP_DEV_SCRIPT = '<script type="module" src="/src/comparator.ts"></script>';
const CMP_CATALOG_URL = "/data/comparator-catalog.json";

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
    retailersWithTariffs: buildCatalogIndex(bundle).retailersWithTariffs.length,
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

async function writeStaticPage(outDir: string, urlPath: string, html: string): Promise<void> {
  const rel = urlPath.replace(/^\/+/, "");
  const file = resolve(outDir, rel, "index.html");
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, html);
}

/**
 * Generates all static tariff SEO pages, retailer pages, supply hubs,
 * sitemap.xml, and robots.txt in dist/ using the bundled CSS asset.
 */
function catalogPlugin(): Plugin {
  let outDir = "dist";
  return {
    name: "modovalle-catalog",
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
    },
    async closeBundle() {
      if (this.environment && this.environment.name !== "client") return;
      const started = Date.now();
      const bundle = (await readBundleFile()) as unknown as CatalogBundle;
      const index = buildCatalogIndex(bundle);
      const indexHtml = await readFile(resolve(outDir, "index.html"), "utf8");
      const cssTags = indexHtml.match(/<link\b[^>]*\brel="stylesheet"[^>]*>/g) ?? [];
      const assetsHtml = cssTags.join("\n    ");

      const pages: { urlPath: string; html: string }[] = [
        { urlPath: "/mcp/", html: renderMcpPage("es", assetsHtml) },
        { urlPath: "/en/mcp/", html: renderMcpPage("en", assetsHtml) },
      ];
      const cardFile = resolve(outDir, "." + SERVER_CARD_PATH);
      await mkdir(dirname(cardFile), { recursive: true });
      await writeFile(cardFile, renderServerCardJson());
      const catalogFile = resolve(outDir, "." + AI_CATALOG_PATH);
      await mkdir(dirname(catalogFile), { recursive: true });
      await writeFile(catalogFile, renderAiCatalogJson());
      for (const locale of ["es", "en"] as const) {
        pages.push(
          { urlPath: hubPath(locale), html: renderTariffsHub(index, locale, assetsHtml) },
          {
            urlPath: hubPath(locale, "electricity"),
            html: renderSupplyHub(index, "electricity", locale, assetsHtml),
          },
          {
            urlPath: hubPath(locale, "gas"),
            html: renderSupplyHub(index, "gas", locale, assetsHtml),
          },
        );
        for (const retailer of index.retailersWithTariffs) {
          pages.push({
            urlPath: retailerPath(locale, retailer.id),
            html: renderRetailerPage(retailer, locale, assetsHtml),
          });
        }
        for (const tariff of [...index.electricityTariffs, ...index.gasTariffs]) {
          pages.push({
            urlPath: tariffPath(locale, tariff.supply, tariff.retailerId, tariff.tariffId),
            html: renderTariffPage(tariff, index, locale, assetsHtml),
          });
        }
      }

      // Write in batches of 64 to avoid fd exhaustion.
      for (let i = 0; i < pages.length; i += 64) {
        await Promise.all(
          pages.slice(i, i + 64).map((p) => writeStaticPage(outDir, p.urlPath, p.html)),
        );
      }

      await Promise.all([
        writeFile(resolve(outDir, "sitemap.xml"), renderSitemapXml(index)),
        writeFile(resolve(outDir, "robots.txt"), renderRobotsTxt()),
      ]);

      const ms = Date.now() - started;
      console.log(
        `[modovalle-web] catalog: emitted ${pages.length} static pages + sitemap.xml + robots.txt in ${ms}ms`,
      );
    },
  };
}

/**
 * Pre-renders /comparador/ (ES) and /en/comparator/ (EN) with the default real ranking,
 * and emits the pruned client-side JSON catalog at /data/comparator-catalog.json.
 */
function comparatorPlugin(): Plugin {
  let outDir = "dist";
  return {
    name: "modovalle-comparator",
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if ((req.url ?? "").split("?")[0] !== CMP_CATALOG_URL) {
          next();
          return;
        }
        readBundleFile().then(
          (bundle) => {
            const payload = buildComparatorPayload(bundle);
            res.setHeader("Content-Type", "application/json; charset=utf-8");
            res.end(JSON.stringify(payload));
          },
          (error: unknown) => next(error),
        );
      });
    },
    transformIndexHtml: {
      handler: async (html, ctx) => {
        if (!html.includes(CMP_PLACEHOLDER)) return html;
        const file = ctx.filename ?? ctx.path;
        const locale: Locale = /(^|[\\/])en[\\/]comparator[\\/]index\.html$/.test(file)
          ? "en"
          : "es";
        const bundle = await readBundleFile();
        const payload = buildComparatorPayload(bundle);
        const hydrated = hydrateComparatorDataset(payload);
        const initialHtml = renderComparatorApp(DEFAULT_STATE, hydrated, locale);

        let assetsHtml = CMP_DEV_SCRIPT;
        if (!html.includes(CMP_DEV_SCRIPT)) {
          const tags =
            html.match(
              /<script\b[^>]*\bsrc="[^"]*"[^>]*><\/script>|<link\b[^>]*\brel="(?:stylesheet|modulepreload)"[^>]*>/g,
            ) ?? [];
          if (tags.length === 0) {
            throw new Error("No bundled script tag found in the comparator HTML shell.");
          }
          assetsHtml = tags.join("\n    ");
        }
        return renderComparatorPage({
          locale,
          initialHtml,
          assetsHtml,
          catalogUrl: CMP_CATALOG_URL,
        });
      },
    },
    async closeBundle() {
      if (this.environment && this.environment.name !== "client") return;
      const bundle = await readBundleFile();
      const payload = buildComparatorPayload(bundle);
      const outPath = resolve(outDir, "data/comparator-catalog.json");
      await mkdir(dirname(outPath), { recursive: true });
      const json = JSON.stringify(payload);
      await writeFile(outPath, json);
      console.log(
        `[modovalle-web] comparator: emitted data/comparator-catalog.json (${Math.round(Buffer.byteLength(json) / 1024)} KB raw)`,
      );
    },
  };
}

export default defineConfig({
  appType: "mpa",
  plugins: [pagesPlugin(), comparatorPlugin(), llmsPlugin(), catalogPlugin(), umamiPlugin()],
  build: {
    outDir: "dist",
    sourcemap: false,
    rollupOptions: {
      input: {
        es: resolve(import.meta.dirname, "index.html"),
        en: resolve(import.meta.dirname, "en/index.html"),
        comparador: resolve(import.meta.dirname, "comparador/index.html"),
        enComparator: resolve(import.meta.dirname, "en/comparator/index.html"),
      },
    },
  },
});

/** Adds the Umami Cloud script to every built HTML page when UMAMI_WEBSITE_ID is set. */
function umamiPlugin(): Plugin {
  let outDir = "";
  return {
    name: "modovalle-umami",
    apply: "build",
    enforce: "post",
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
    },
    async closeBundle() {
      const id = process.env.UMAMI_WEBSITE_ID;
      if (!umamiScriptTag(id)) {
        console.log(
          "[modovalle-web] umami: UMAMI_WEBSITE_ID unset or invalid; no analytics script",
        );
        return;
      }
      let count = 0;
      const walk = async (dir: string): Promise<void> => {
        for (const entry of await readdir(dir, { withFileTypes: true })) {
          const path = resolve(dir, entry.name);
          if (entry.isDirectory()) await walk(path);
          else if (entry.name.endsWith(".html")) {
            const html = await readFile(path, "utf8");
            const next = injectUmami(html, id);
            if (next !== html) {
              await writeFile(path, next);
              count += 1;
            }
          }
        }
      };
      await walk(outDir);
      console.log("[modovalle-web] umami: added analytics script to " + String(count) + " pages");
    },
  };
}
