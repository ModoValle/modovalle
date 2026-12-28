import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

import { renderCatalogShell } from "./catalog.js";
import { renderComparatorPage } from "./comparator-page.js";
import { HERO_PHRASES, HERO_STABLE_SCRIPT, realDataLine, renderPage } from "./page.js";
import { THEME_LABELS, renderThemeToggle } from "./theme.js";
import { renderMcpPage } from "./mcp-page.js";
import type { LoadResult } from "./retailers.js";

const empty: LoadResult = { status: "empty", retailers: [], message: "" };
const loaded: LoadResult = {
  status: "ok",
  retailers: [],
  message: "",
  electricityTariffs: 389,
  gasTariffs: 98,
  retailersWithTariffs: 149,
};

function catalogPage(locale: "es" | "en"): string {
  return renderCatalogShell({
    locale,
    title: "t",
    description: "d",
    esPath: "/tarifas/",
    enPath: "/en/tariffs/",
    assetsHtml: "",
    jsonLd: [],
    mainHtml: "",
  });
}

describe("home redesign", () => {
  it("keeps a fixed hidden h1 and five rotating phrases per locale", () => {
    for (const locale of ["es", "en"] as const) {
      const html = renderPage(locale, loaded);
      expect(html).toContain('<h1 class="visually-hidden">modovalle</h1>');
      expect(html.match(/class="hero-phrase"/g)).toHaveLength(5);
      expect(html).toContain("data-hero");
      expect(HERO_PHRASES[locale]).toHaveLength(5);
      for (const phrase of HERO_PHRASES[locale]) expect(phrase).toContain("{w}");
    }
    for (const phrase of HERO_PHRASES.es) {
      expect(phrase).toContain("de {w}");
      expect(phrase).not.toMatch(/\bla luz\b|\bel gas\b/);
    }
  });

  it("uses the per-word underline only in English and keeps the Spanish highlighted word", () => {
    const css = readFileSync(resolve(import.meta.dirname, "../styles.css"), "utf8");
    const base = css.slice(
      css.indexOf(".swap-words {"),
      css.indexOf(".swap-a,", css.indexOf(".swap-words {")),
    );
    expect(base).toContain("display: inline-grid;");
    expect(base).toContain("background: var(--subtle);");
    const english = css.slice(css.indexOf('html[lang="en"] .swap-words {'));
    const rule = english.slice(0, english.indexOf("}"));
    expect(rule).toContain("background: none;");
    expect(rule).toContain("border: 0;");
    expect(rule).toContain("text-decoration-line: underline;");
    expect(rule).toContain("text-decoration-thickness: 0.09em;");
    expect(rule).toContain("text-underline-offset: 0.32em;");
    expect(renderPage("en", loaded)).toContain(HERO_STABLE_SCRIPT);
    expect(renderPage("es", loaded)).not.toContain(HERO_STABLE_SCRIPT);
  });

  it("keeps the swapping word out of screen reader updates", () => {
    const html = renderPage("es", loaded);
    expect(html).toContain('<span class="swap-words" aria-hidden="true">');
    expect(html).not.toContain("aria-live");
  });

  it("shows the real data line from build-time counts and omits it without data", () => {
    expect(realDataLine(loaded, "es")).toContain(
      "<strong>487 tarifas</strong> de <strong>149 comercializadoras</strong> en España.",
    );
    expect(realDataLine(loaded, "en")).toContain(
      "<strong>487 tariffs</strong> from <strong>149 retailers</strong> in Spain.",
    );
    expect(realDataLine(loaded, "es")).toContain("<strong>gratis</strong>");
    expect(realDataLine(loaded, "en")).toContain("<strong>free</strong>");
    expect(realDataLine(loaded, "es")).not.toContain('class="num"');
    expect(realDataLine(empty, "es")).toBe("");
    expect(renderPage("es", empty)).not.toContain("hero-data");
  });

  it("links the three entry points and the GitHub org", () => {
    const es = renderPage("es", loaded);
    expect(es).toContain("Conéctalo en Cursor, VS Code, Claude, ChatGPT o Grok con una URL.");
    expect(renderPage("en", loaded)).toContain(
      "Connect it to Cursor, VS Code, Claude, ChatGPT or Grok with a URL.",
    );
    for (const href of ["/comparador/", "/mcp/", "/tarifas/"]) {
      expect(es).toContain('href="' + href + '"');
    }
    const en = renderPage("en", loaded);
    for (const href of ["/en/comparator/", "/en/mcp/", "/en/tariffs/"]) {
      expect(en.includes('href="' + href + '"')).toBe(true);
    }
    for (const html of [es, en]) {
      expect(html).toContain('href="https://github.com/ModoValle"');
      expect(html).toContain('class="github-mark"');
      expect(html).not.toContain("home-entry-featured");
      expect(html.match(/<a class="home-entry" /g)).toHaveLength(3);
      expect(html).not.toContain("home-repo");
      expect(html.toLowerCase()).not.toContain("open source");
      expect(html.toLowerCase()).not.toContain("código abierto");
    }
  });
});

describe("theme toggle", () => {
  const pages = [
    renderPage("es", loaded),
    renderPage("en", loaded),
    catalogPage("es"),
    catalogPage("en"),
    renderComparatorPage({
      locale: "es",
      initialHtml: "",
      assetsHtml: "",
      catalogUrl: "/data/comparator-catalog.json",
    }),
    renderComparatorPage({
      locale: "en",
      initialHtml: "",
      assetsHtml: "",
      catalogUrl: "/data/comparator-catalog.json",
    }),
  ];

  it("applies the theme before first paint on every page shell", () => {
    for (const html of pages) {
      const head = html.slice(0, html.indexOf("</head>"));
      expect(head).toContain("modovalle-theme");
      expect(head).toContain("prefers-color-scheme: dark");
      expect(head.indexOf("modovalle-theme")).toBeLessThan(head.indexOf("<title>"));
    }
  });

  it("puts the theme switch last in the footer on representative pages", () => {
    const check = (html: string, locale: "es" | "en", label: string) => {
      const footer = html.slice(html.indexOf("<footer"), html.indexOf("</footer>"));
      const toggle = renderThemeToggle(locale);
      expect(footer.split('class="theme-switch"'), label).toHaveLength(2);
      expect(footer.indexOf("footer-meta"), label).toBeGreaterThanOrEqual(0);
      expect(footer.indexOf("footer-disclaimer"), label).toBeLessThan(footer.indexOf(toggle));
      expect(footer.indexOf('href="/llms.txt"'), label).toBeLessThan(footer.indexOf(toggle));
      expect(footer.indexOf("by xavijam"), label).toBeLessThan(footer.indexOf(toggle));
      expect(
        footer.trimEnd().endsWith('<div class="footer-theme">' + toggle + "</div>\n      </div>"),
        label,
      ).toBe(true);
    };
    pages.forEach((html, i) => check(html, i % 2 === 0 ? "es" : "en", "shell " + i));
    for (const locale of ["es", "en"] as const)
      check(renderMcpPage(locale, ""), locale, "mcp " + locale);

    const dist = resolve(import.meta.dirname, "../../dist");
    if (!existsSync(dist)) return;
    const firstChild = (dir: string): string | undefined => {
      const base = join(dist, dir);
      if (!existsSync(base)) return undefined;
      const child = readdirSync(base, { withFileTypes: true }).find(
        (e) => e.isDirectory() && existsSync(join(base, e.name, "index.html")),
      );
      return child ? join(dir, child.name, "index.html") : undefined;
    };
    const built: [string | undefined, "es" | "en"][] = [
      ["index.html", "es"],
      ["en/index.html", "en"],
      ["mcp/index.html", "es"],
      ["en/mcp/index.html", "en"],
      ["comparador/index.html", "es"],
      ["en/comparator/index.html", "en"],
      [firstChild("tarifas"), "es"],
      [firstChild("en/tariffs"), "en"],
      [firstChild("comercializadoras"), "es"],
      [firstChild("en/retailers"), "en"],
    ];
    for (const [file, locale] of built) {
      if (file !== undefined) check(readFileSync(join(dist, file), "utf8"), locale, file);
    }
  });

  it("puts a segmented theme switch in the footer, not the header", () => {
    const labels = ["Tema", "Theme", "Tema", "Theme", "Tema", "Theme"];
    pages.forEach((html, i) => {
      const footer = html.slice(html.indexOf("<footer"));
      const header = html.slice(html.indexOf("<header"), html.indexOf("</header>"));
      expect(footer).toContain('class="theme-switch" role="group" aria-label="' + labels[i] + '"');
      expect(footer).toContain('data-theme-set="light"');
      expect(footer).toContain('data-theme-set="dark"');
      expect(header).not.toContain("theme-switch");
      expect(header).toContain('<svg class="brand-mark"');
    });
    expect(THEME_LABELS.es.light).toBe("Claro");
    expect(THEME_LABELS.es.dark).toBe("Oscuro");
    expect(THEME_LABELS.en.light).toBe("Light");
    expect(THEME_LABELS.en.dark).toBe("Dark");
  });
});
