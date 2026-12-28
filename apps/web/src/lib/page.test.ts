import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { LOCALES, STRINGS } from "./i18n.js";
import { MCP_URL, dataSentence, renderPage, tariffsSentence } from "./page.js";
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
      'modovalle recoge datos sobre las comercializadoras de luz y gas domésticas en España: hemos revisado <span class="num">5</span> comercializadoras del censo de la CNMC.',
    );
    const active = retailers.map((r, i) => ({
      ...r,
      status: i === 0 ? ("deregistered" as const) : ("active" as const),
    }));
    expect(dataSentence({ status: "ok", retailers: active, message: "" }, "en")).toBe(
      'modovalle collects data on Spanish household electricity and gas retailers: we have reviewed <span class="num">4</span> active retailers from the CNMC census.',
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

describe("share images", () => {
  const tag = (html: string, attr: string, key: string) =>
    new RegExp(`<meta ${attr}="${key}" content="([^"]*)"`).exec(html)?.[1];

  it("points the ES homepage at og.png and the EN homepage at og-en.png", () => {
    const es = renderPage("es", empty);
    const en = renderPage("en", empty);
    expect(tag(es, "property", "og:image")).toBe("https://modovalle.app/og.png");
    expect(tag(es, "name", "twitter:image")).toBe("https://modovalle.app/og.png");
    expect(tag(en, "property", "og:image")).toBe("https://modovalle.app/og-en.png");
    expect(tag(en, "name", "twitter:image")).toBe("https://modovalle.app/og-en.png");
  });

  it("ships both 1200x630 PNGs in public/ so Vite copies them to dist/", async () => {
    for (const name of ["og.png", "og-en.png"]) {
      const png = await readFile(new URL(`../../public/${name}`, import.meta.url));
      expect(png.subarray(1, 4).toString("latin1"), name).toBe("PNG");
      expect(png.readUInt32BE(16), name).toBe(1200);
      expect(png.readUInt32BE(20), name).toBe(630);
    }
  });
});

describe("tariffsSentence", () => {
  const retailers: Retailer[] = [{ id: "a", name: "A", status: "active" }];
  const loaded: LoadResult = {
    status: "ok",
    retailers,
    message: "",
    electricityTariffs: 1389,
    gasTariffs: 80,
  };

  it("renders electricity and gas tariff counts in both locales", () => {
    expect(tariffsSentence(loaded, "es")).toBe(
      'También recogemos <span class="num">1389</span> tarifas de luz y <span class="num">80</span> de gas, del mercado libre y reguladas (PVPC y TUR).',
    );
    expect(tariffsSentence(loaded, "en")).toBe(
      'We also collect <span class="num">1,389</span> electricity tariffs and <span class="num">80</span> gas tariffs, free-market and regulated (PVPC and TUR).',
    );
  });

  it("is omitted when counts are unknown or data is not loaded", () => {
    expect(tariffsSentence({ ...loaded, gasTariffs: null }, "es")).toBeNull();
    expect(tariffsSentence({ ...loaded, status: "empty" }, "en")).toBeNull();
    // Only the page body: the share image alt text in <head> also names "tarifas de luz".
    expect(
      renderPage("es", empty)
        .split("<body")[1]
        ?.replace(/<div class="mcp-onboarding">[\s\S]*?<\/section>\s*<\/div>/, ""),
    ).not.toContain("tarifas de luz");
  });

  it("is rendered on the page as its own point", () => {
    for (const locale of ["es", "en"] as const) {
      const html = renderPage(locale, loaded);
      const href = locale === "es" ? "/tarifas/" : "/en/tariffs/";
      expect(html).toContain("<li><p>" + (tariffsSentence(loaded, locale) ?? ""));
      expect(html).toContain(`<a href="${href}">`);
    }
  });
});

describe("copy covers electricity and gas", () => {
  it("mentions electricity and gas in title, description and MCP line", () => {
    expect(STRINGS.es.title).toContain("luz y gas");
    expect(STRINGS.es.metaDescription).toContain("luz y gas");
    expect(STRINGS.en.title).toContain("electricity and gas");
    expect(STRINGS.en.metaDescription).toContain("electricity and gas");
    expect(STRINGS.es.mcpLine).toContain("10 herramientas");
    expect(STRINGS.en.mcpLine).toContain("10 tools");
    for (const locale of ["es", "en"] as const) {
      expect(renderPage(locale, empty).toLowerCase()).not.toContain("open source");
      expect(renderPage(locale, empty).toLowerCase()).not.toContain("código abierto");
    }
  });
});
