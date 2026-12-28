import { readFile, readdir } from "node:fs/promises";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import { injectUmami, umamiScriptTag } from "./umami.js";

const ID = "123e4567-e89b-42d3-a456-426614174000";

async function htmlFiles(dir: string): Promise<string[]> {
  const out: string[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = resolve(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await htmlFiles(path)));
    else if (entry.name.endsWith(".html")) out.push(path);
  }
  return out;
}

describe("umami", () => {
  it("emits the script only for a valid UUID", () => {
    expect(umamiScriptTag(ID)).toBe(
      '<script defer src="https://cloud.umami.is/script.js" data-website-id="' + ID + '"></script>',
    );
    expect(umamiScriptTag(undefined)).toBe("");
    expect(umamiScriptTag("")).toBe("");
    expect(umamiScriptTag("not-a-uuid")).toBe("");
    expect(injectUmami("<head></head>", undefined)).toBe("<head></head>");
  });

  it("is present on every built page only when the build had a valid UMAMI_WEBSITE_ID", async () => {
    const files = await htmlFiles(resolve(import.meta.dirname, "../../dist"));
    expect(files.length).toBeGreaterThan(10);
    const enabled = umamiScriptTag(process.env.UMAMI_WEBSITE_ID) !== "";
    for (const file of files) {
      const html = await readFile(file, "utf8");
      expect(html.includes("cloud.umami.is/script.js"), file).toBe(enabled);
    }
  });

  it("no longer uses Vercel Analytics", async () => {
    const root = resolve(import.meta.dirname, "../..");
    for (const file of ["package.json", "src/main.ts", "src/comparator.ts"]) {
      expect(await readFile(resolve(root, file), "utf8")).not.toContain("@vercel/analytics");
    }
  });
});
