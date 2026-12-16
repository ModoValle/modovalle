import { readFile } from "node:fs/promises";
import { defineConfig, type Plugin } from "vite";
import { renderLegend, renderRetailers } from "./src/lib/render.js";
import {
  loadRetailers,
  normaliseRetailer,
  type LoadResult,
  type RawRetailer,
} from "./src/lib/retailers.js";

const PLACEHOLDER = "<!-- retailers -->";
const LEGEND_PLACEHOLDER = "<!-- legend -->";

/**
 * Loads a local JSON fixture instead of the data repository. Only honoured by
 * the dev server and by test builds (`--mode test`); production builds ignore it.
 */
async function loadFixture(path: string): Promise<LoadResult> {
  const parsed: unknown = JSON.parse(await readFile(path, "utf8"));
  const retailers = (Array.isArray(parsed) ? parsed : [])
    .map((item) => normaliseRetailer(item as RawRetailer))
    .filter((item) => item !== null);
  console.log(`[modovalle-web] retailers: using local fixture ${path} (${retailers.length})`);
  return { status: retailers.length > 0 ? "ok" : "empty", retailers, message: "fixture" };
}

function retailersPlugin(): Plugin {
  let allowFixture = false;
  return {
    name: "modovalle-retailers",
    configResolved(config) {
      allowFixture = config.command === "serve" || config.mode === "test";
    },
    async transformIndexHtml(html) {
      if (!html.includes(PLACEHOLDER)) return html;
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
      // The legend explains the table columns, so it is only shown when there is data.
      return html
        .replace(PLACEHOLDER, () => renderRetailers(result))
        .replace(LEGEND_PLACEHOLDER, () => renderLegend(result));
    },
  };
}

export default defineConfig({
  plugins: [retailersPlugin()],
  build: {
    outDir: "dist",
    sourcemap: false,
  },
});
