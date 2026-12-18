import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { LOCALES, STRINGS } from "./i18n.js";
import { MCP_URL, dataSentence, renderPage } from "./page.js";
import {
  countReviewed,
  normaliseRetailer,
  type LoadResult,
  type RawRetailer,
  type Retailer,
} from "./retailers.js";

async function fixtureRetailers(): Promise<Retailer[]> {
  const url = new URL("../test/fixtures/retailers.example.json", import.meta.url);
  const data = JSON.parse(await readFile(url, "utf8")) as RawRetailer[];
  return data.map(normaliseRetailer).filter((r): r is Retailer => r !== null);
}

const empty: LoadResult = { status: "empty", retailers: [], message: "" };

describe("countReviewed", () => {
  it("counts every record when no record has a status", async () => {
    const retailers = await fixtureRetailers();
    expect(countReviewed(retailers)).toEqual({ count: 5, activeOnly: false });
  });

  it("counts only active retailers when a status exists", () => {
    const retailers: Retailer[] = [
      { id: "a", name: "A", status: "active" },
      { id: "b", name: "B", status: "deregistered" },
      { id: "c", name: "C", status: "active" },
      { id: "d", name: "D", status: null },
    ];
    expect(countReviewed(retailers)).toEqual({ count: 3, activeOnly: true });
  });
});

describe("dataSentence", () => {
  it("omits the count when the data is missing or unavailable", () => {
    for (const locale of LOCALES) {
      expect(dataSentence(empty, locale)).toBe(STRINGS[locale].dataLine);
      expect(dataSentence({ status: "unavailable", retailers: [], message: "" }, locale)).toBe(
        STRINGS[locale].dataLine,
      );
    }
  });

  it("includes the computed count", async () => {
    const retailers = await fixtureRetailers();
    expect(dataSentence({ status: "ok", retailers, message: "" }, "es")).toBe(
      'modovalle recoge datos sobre las comercializadoras de luz domésticas en España: hemos revisado <span class="num">5</span> comercializadoras del censo de la CNMC.',
    );
    const active = retailers.map((r, i) => ({
      ...r,
      status: i === 0 ? ("deregistered" as const) : ("active" as const),
    }));
    expect(dataSentence({ status: "ok", retailers: active, message: "" }, "en")).toBe(
      'modovalle collects data on Spanish household electricity retailers: we have reviewed <span class="num">4</span> active retailers from the CNMC census.',
    );
  });
});

describe("renderPage", () => {
  it("renders both locales with the right lang, hreflang and switcher", () => {
    const es = renderPage("es", empty);
    const en = renderPage("en", empty);
    expect(es).toContain('<html lang="es">');
    expect(en).toContain('<html lang="en">');
    for (const html of [es, en]) {
      expect(html).toContain('<link rel="alternate" hreflang="es" href="/" />');
      expect(html).toContain('<link rel="alternate" hreflang="en" href="/en/" />');
      expect(html).toContain('class="lang-switch"');
      expect(html).not.toMatch(/open source/i);
      expect(html).not.toContain("<table");
      expect(html).not.toContain("btn-github");
    }
  });

  it("says only the four points, with contribution links", () => {
    for (const locale of LOCALES) {
      const html = renderPage(locale, empty);
      const t = STRINGS[locale];
      const points = html.slice(
        html.indexOf(`<ul class="points">`),
        html.indexOf("</ul>", html.indexOf('<ul class="points">')),
      );
      expect(points.match(/<li>/g)).toHaveLength(4);
      expect(html).toContain(t.freeLine);
      expect(html).toContain('href="https://github.com/ModoValle/data"');
      expect(html).toContain('href="https://github.com/ModoValle/data/issues"');
      expect(html).toContain('href="https://github.com/ModoValle/data/pulls"');
      expect(html).toContain(t.mcpLine);
      expect(html).toContain(`<code class="mcp-url">${MCP_URL}</code>`);
      expect(html).toContain(`aria-label="${t.copyMcpUrl}"`);
      expect(html).not.toMatch(/Próximamente|Coming soon/);
    }
    expect(MCP_URL).toBe("https://mcp.modovalle.app");
  });

  it("puts the licence, the daily update and the disclaimer in the footer", () => {
    const en = renderPage("en", empty);
    expect(en).toContain("Data is updated daily");
    expect(en).toContain(
      "Data is provided for information only. Always check the current price with the retailer before signing a contract.",
    );
    const es = renderPage("es", empty);
    expect(es).toContain("Se actualiza a diario");
    expect(es).toContain(
      "Los datos se ofrecen solo con fines informativos. Comprueba siempre el precio vigente con la comercializadora antes de firmar un contrato.",
    );
    for (const html of [es, en]) {
      expect(html).toContain('href="https://creativecommons.org/licenses/by/4.0/"');
    }
  });

  it("links llms.txt in the footer", () => {
    for (const locale of LOCALES) {
      expect(renderPage(locale, empty)).toContain('<a href="/llms.txt">llms.txt</a>');
    }
  });

  it("links the X account quietly in the footer line, in both locales", () => {
    for (const locale of LOCALES) {
      const html = renderPage(locale, empty);
      expect(html).toContain(
        '<a href="/llms.txt">llms.txt</a> · <a href="https://x.com/ModoValle">X<span class="visually-hidden"> (@ModoValle)</span></a></p>',
      );
      expect(html.match(/https:\/\/x\.com\/ModoValle/g)).toHaveLength(1);
    }
  });

  it("declares the X account in the page metadata, in both locales", () => {
    for (const locale of LOCALES) {
      const html = renderPage(locale, empty);
      const head = html.slice(html.indexOf("<head>"), html.indexOf("</head>"));
      expect(head).toContain('<meta name="twitter:site" content="@ModoValle" />');
    }
  });

  it("links by xavijam in the footer, in both locales", () => {
    for (const locale of LOCALES) {
      expect(renderPage(locale, empty)).toContain(
        '<p class="footer-credit"><a href="https://xavijam.com">by xavijam</a></p>',
      );
    }
  });

  it("links the apple touch icon in the head, in both locales", () => {
    for (const locale of LOCALES) {
      expect(renderPage(locale, empty)).toContain(
        '<link rel="apple-touch-icon" href="/apple-touch-icon.png" sizes="180x180" />',
      );
    }
  });

  it("links the favicon.ico and the 32, 48 and 96 px PNG favicons in both locales", () => {
    for (const locale of LOCALES) {
      const html = renderPage(locale, empty);
      expect(html).toContain('<link rel="icon" href="/favicon.ico" sizes="16x16 32x32 48x48" />');
      expect(html).toContain(
        '<link rel="icon" href="/favicon-32.png" type="image/png" sizes="32x32" />',
      );
      expect(html).toContain(
        '<link rel="icon" href="/favicon-48.png" type="image/png" sizes="48x48" />',
      );
      expect(html).toContain(
        '<link rel="icon" href="/favicon-96.png" type="image/png" sizes="96x96" />',
      );
      expect(html).toContain('<link rel="icon" href="/icon.svg" type="image/svg+xml" />');
    }
  });

  it("has the same keys in both locales", () => {
    expect(Object.keys(STRINGS.es).sort()).toEqual(Object.keys(STRINGS.en).sort());
  });
});
