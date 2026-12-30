import { readFile, stat } from "node:fs/promises";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import { renderMcpOnboarding, renderMcpPage } from "./mcp-page.js";
import { renderPage } from "./page.js";

const empty = { status: "empty" as const, retailers: [], message: "" };
const webRoot = resolve(import.meta.dirname, "../..");

function expectOnboarding(html: string, locale: "es" | "en") {
  expect(html).toContain(locale === "es" ? "Añadir a Cursor" : "Add to Cursor");
  expect(html).toContain(locale === "es" ? "Añadir a VS Code" : "Add to VS Code");
  expect(html).toContain("cursor://anysphere.cursor-deeplink/mcp/install?name=modovalle");
  expect(html).toContain("vscode:mcp/install?");
  expect(html).toContain("claude mcp add --transport http modovalle https://mcp.modovalle.app");
  expect(html).toContain("Claude.ai / Claude Desktop");
  expect(html).toContain("ChatGPT");
  expect(html).toContain("<strong>Grok:</strong>");
  expect(html).toContain('<a href="https://grok.com/connectors">grok.com/connectors</a>');
  expect(html).toContain("New Connector");
  expect(html.split('class="mcp-prompt"').length - 1).toBe(3);
  expect(html).not.toMatch(/open source/i);
  expect(html).not.toMatch(/código abierto/i);
}

describe("MCP onboarding", () => {
  for (const locale of ["es", "en"] as const) {
    it("shows install links and three prompts on the " + locale + " home page", () => {
      const html = renderPage(locale, empty);
      expect(html).toContain('href="' + (locale === "es" ? "/mcp/" : "/en/mcp/") + '"');
    });

    it("renders the " + locale + " MCP permalink with the same onboarding block", () => {
      const html = renderMcpPage(locale, "");
      expectOnboarding(html, locale);
      expect(html).toContain(renderMcpOnboarding(locale));
      expect(html).toContain(
        'rel="canonical" href="https://modovalle.app' +
          (locale === "es" ? "/mcp/" : "/en/mcp/") +
          '"',
      );
      expect(html).toContain('hreflang="en"');
      expect(html).toContain('property="og:title"');
    });
  }
});

describe("MCP directory link", () => {
  for (const locale of ["es", "en"] as const) {
    it("links to Glama at the end of the " + locale + " MCP page", async () => {
      const link =
        '<p class="mcp-directory">' +
        (locale === "es" ? "También en " : "Also on ") +
        '<a href="https://glama.ai/mcp/connectors/app.modovalle/modovalle">Glama</a></p>';
      const built = await readFile(
        resolve(webRoot, "dist", locale === "es" ? "mcp/index.html" : "en/mcp/index.html"),
        "utf8",
      );
      for (const html of [renderMcpPage(locale, ""), built]) {
        const main = html.slice(html.indexOf("<main"), html.indexOf("</main>"));
        expect(main.trimEnd().endsWith(link)).toBe(true);
        expect(main).toContain(renderMcpOnboarding(locale));
        expect(main.indexOf(link)).toBeGreaterThan(main.lastIndexOf("</section>"));
        expect(html).not.toContain("glama.ai/mcp/connectors/app.modovalle/modovalle/badges");
      }
    });
  }
});

describe("built discovery files", () => {
  it("publishes the sitemap entries, llms.txt references, server card and AI catalog", async () => {
    const dist = resolve(webRoot, "dist");
    await stat(resolve(dist, "mcp/index.html"));
    await stat(resolve(dist, "en/mcp/index.html"));
    const sitemap = await readFile(resolve(dist, "sitemap.xml"), "utf8");
    expect(sitemap).toContain("https://modovalle.app/mcp/");
    expect(sitemap).toContain("https://modovalle.app/en/mcp/");
    const llms = await readFile(resolve(dist, "llms.txt"), "utf8");
    expect(llms).toContain("/mcp/");
    expect(llms).toContain("/en/mcp/");
    expect(llms).toContain("/.well-known/mcp/server-card.json");
    expect(llms).toContain("compare_dual_tariffs");
    const card = JSON.parse(
      await readFile(resolve(dist, ".well-known/mcp/server-card.json"), "utf8"),
    ) as { name: string };
    expect(card.name).toBe("app.modovalle/modovalle");
    const catalog = JSON.parse(
      await readFile(resolve(dist, ".well-known/ai-catalog.json"), "utf8"),
    ) as { entries: { url: string }[] };
    expect(catalog.entries[0]?.url).toBe("https://modovalle.app/.well-known/mcp/server-card.json");
  });
});
