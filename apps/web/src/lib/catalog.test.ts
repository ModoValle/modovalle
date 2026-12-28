import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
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
} from "./catalog.js";
import {
  extractTranslatableStrings,
  findUntranslatedStrings,
  hashNoteText,
  normaliseNoteText,
  translateNote,
} from "./tariff-i18n.js";

const BUNDLE_PATH = resolve(import.meta.dirname, "../../../mcp/generated/data-bundle.json");
const ASSETS = '<link rel="stylesheet" href="/assets/index.css" />';

async function loadRealBundle(): Promise<CatalogBundle> {
  return JSON.parse(await readFile(BUNDLE_PATH, "utf8")) as CatalogBundle;
}

function extractJsonLd(html: string): unknown[] {
  return [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(
    (m) => JSON.parse(m[1] ?? "null") as unknown,
  );
}

describe("tariff-i18n", () => {
  it("produces deterministic 16-char SHA-256 hashes and falls back safely", () => {
    const h1 = hashNoteText("  Prices   exclude   taxes. ");
    const h2 = hashNoteText("Prices exclude taxes.");
    expect(h1).toBe(h2);
    expect(h1).toMatch(/^[0-9a-f]{16}$/);
    expect(normaliseNoteText("a\r\n  b")).toBe("a b");

    const unknown = "Some brand new untranslated note 99999.";
    expect(translateNote(unknown, "en")).toBe(unknown);
    expect(translateNote(unknown, "es")).toBe(unknown);
  });

  it("has a non-empty translation for every dictionary entry and falls back for pending notes", async () => {
    const bundle = await loadRealBundle();
    const dict = JSON.parse(
      await readFile(resolve(import.meta.dirname, "../i18n/tariff-notes.es.json"), "utf8"),
    ) as Record<string, string>;
    for (const [hash, es] of Object.entries(dict)) {
      expect(hash).toMatch(/^[0-9a-f]{16}$/);
      expect(es.trim().length).toBeGreaterThan(0);
    }
    // Notes not yet in the dictionary are reported by check:translations and render in
    // their source language instead of failing the build.
    const pending = findUntranslatedStrings([
      ...(bundle.tariffs ?? []).map((t) => t.record),
      ...(bundle.gas_tariffs ?? []).map((t) => t.record),
    ]);
    for (const { text } of pending) {
      expect(translateNote(text, "es")).toBe(text);
    }
  });
});

describe("catalog SEO pages (Option B)", async () => {
  const bundle = await loadRealBundle();
  const index = buildCatalogIndex(bundle);

  it("renders simple fixed electricity tariff (ES + EN) with valid SEO and JSON-LD", () => {
    const entry = index.electricityTariffs.find(
      (t) => t.retailerId === "lumisa" && t.tariffId === "lumisa-simple-24h",
    );
    expect(entry).toBeDefined();
    if (!entry) return;

    const esHtml = renderTariffPage(entry, index, "es", ASSETS);
    const enHtml = renderTariffPage(entry, index, "en", ASSETS);

    expect(esHtml).toContain(
      '<link rel="canonical" href="https://modovalle.app/tarifas/luz/lumisa/lumisa-simple-24h/" />',
    );
    expect(esHtml).toContain(
      '<link rel="alternate" hreflang="en" href="https://modovalle.app/en/tariffs/electricity/lumisa/lumisa-simple-24h/" />',
    );
    expect(esHtml).toContain(
      '<link rel="alternate" hreflang="x-default" href="https://modovalle.app/tarifas/luz/lumisa/lumisa-simple-24h/" />',
    );
    expect(enHtml).toContain(
      '<link rel="canonical" href="https://modovalle.app/en/tariffs/electricity/lumisa/lumisa-simple-24h/" />',
    );
    expect(esHtml.toLowerCase()).not.toContain("open source");
    expect(esHtml.toLowerCase()).not.toContain("código abierto");

    const ld = extractJsonLd(esHtml) as Record<string, unknown>[];
    expect(ld).toHaveLength(2);
    expect(ld[0]?.["@type"]).toBe("BreadcrumbList");
    expect(ld[1]?.["@type"]).toBe("Service");
    expect(ld[1]).not.toHaveProperty("offers");
  });

  it("renders 3-period + solar electricity tariff cleanly", () => {
    const entry = index.electricityTariffs.find(
      (t) => t.retailerId === "enerxia-galega-mais" && t.tariffId === "mais-estable",
    );
    expect(entry).toBeDefined();
    if (!entry) return;
    const esHtml = renderTariffPage(entry, index, "es", ASSETS);
    expect(esHtml).toContain("Término de energía");
    expect(esHtml).toContain("Término de potencia");
    expect(esHtml).toContain("Excedentes solares");
  });

  it("renders indexed + dual bundle + fees electricity tariff and omits invented price in JSON-LD", () => {
    const entry = index.electricityTariffs.find(
      (t) => t.retailerId === "totalenergies-clientes" && t.tariffId === "plan-ahora-luz-gas",
    );
    expect(entry).toBeDefined();
    if (!entry) return;
    const esHtml = renderTariffPage(entry, index, "es", ASSETS);
    expect(esHtml).toContain("Tarifa combinada luz + gas:");
    expect(esHtml).toContain("Índice de referencia");
    expect(esHtml).toContain("Cuotas");

    const ld = extractJsonLd(esHtml) as Record<string, unknown>[];
    expect(ld[1]?.["@type"]).toBe("Service");
    expect(ld[1]).not.toHaveProperty("offers");
  });

  it("renders regulated TUR gas tariff with RL.1-RL.3 toll table (ES + EN)", () => {
    const entry = index.gasTariffs.find((t) => t.retailerId === "baser" && t.tariffId === "tur");
    expect(entry).toBeDefined();
    if (!entry) return;
    const esHtml = renderTariffPage(entry, index, "es", ASSETS);
    const enHtml = renderTariffPage(entry, index, "en", ASSETS);
    expect(esHtml).toContain("RL.1");
    expect(esHtml).toContain("RL.2");
    expect(esHtml).toContain("RL.3");
    expect(esHtml).toContain("Precios por peaje de acceso (RL.1 – RL.3)");
    expect(enHtml).toContain("Prices by access toll (RL.1–RL.3)");
    expect(esHtml).toContain(
      '<link rel="canonical" href="https://modovalle.app/tarifas/gas/baser/tur/" />',
    );
    expect(enHtml).toContain(
      '<link rel="canonical" href="https://modovalle.app/en/tariffs/gas/baser/tur/" />',
    );
  });

  it("renders hubs and retailer index pages with internal links", () => {
    const esHub = renderTariffsHub(index, "es", ASSETS);
    const enHub = renderTariffsHub(index, "en", ASSETS);
    const esElec = renderSupplyHub(index, "electricity", "es", ASSETS);
    const esGas = renderSupplyHub(index, "gas", "es", ASSETS);
    const retailer = index.retailersById.get("totalenergies-clientes");
    expect(retailer).toBeDefined();
    if (!retailer) return;
    const esRet = renderRetailerPage(retailer, "es", ASSETS);

    expect(esHub).toContain(hubPath("es", "electricity"));
    expect(esHub).toContain(hubPath("es", "gas"));
    expect(enHub).toContain(hubPath("en", "electricity"));
    expect(esElec).toContain(retailerPath("es", "totalenergies-clientes"));
    expect(esGas).toContain(tariffPath("es", "gas", "baser", "tur"));
    expect(esRet).toContain("/tarifas/luz/totalenergies-clientes/plan-ahora-luz-gas/");
    const retLd = extractJsonLd(esRet) as Record<string, unknown>[];
    expect(retLd).toHaveLength(2);
    expect(retLd[1]?.["@type"]).toBe("Organization");
  });

  it("generates complete sitemap.xml and robots.txt", () => {
    const xml = renderSitemapXml(index);
    const robots = renderRobotsTxt();
    const expectedCount =
      (1 +
        1 +
        1 +
        3 +
        index.retailersWithTariffs.length +
        index.electricityTariffs.length +
        index.gasTariffs.length) *
      2;
    const locMatches = xml.match(/<loc>/g) ?? [];
    expect(locMatches).toHaveLength(expectedCount);
    expect(xml).toContain("<loc>https://modovalle.app/tarifas/luz/lumisa/lumisa-simple-24h/</loc>");
    expect(xml).toContain("<loc>https://modovalle.app/en/tariffs/gas/baser/tur/</loc>");
    expect(xml).toContain("<lastmod>");
    expect(robots).toContain("User-agent: *");
    expect(robots).toContain("Allow: /");
    expect(robots).toContain("Sitemap: https://modovalle.app/sitemap.xml");
  });
});

describe("tariff-notes.es.json integrity and enum leak audit", async () => {
  const bundle = await loadRealBundle();
  const index = buildCatalogIndex(bundle);
  const dict = JSON.parse(
    await readFile(resolve(import.meta.dirname, "../i18n/tariff-notes.es.json"), "utf8"),
  ) as Record<string, string>;
  const allRecords = [
    ...(bundle.tariffs ?? []).map((t) => t.record),
    ...(bundle.gas_tariffs ?? []).map((t) => t.record),
  ];
  const srcByHash = extractTranslatableStrings(allRecords);

  it("preserves every numeric token and critical unit across every Spanish translation in the dictionary", () => {
    const numRe = /\b\d+(?:[.,]\d+)?\b/g;
    const tokenRe =
      /\b(?:RL\.[1-8]|2\.0TD|3\.0TD|6\.1TD|OMIE|MIBGAS|PVPC|TUR|CUPS|TED\/\d+\/\d+)\b/g;
    const numErrors: string[] = [];
    const unitErrors: string[] = [];

    for (const [hash, en] of srcByHash.entries()) {
      const es = dict[hash];
      // Pending notes are flagged by check:translations; this test checks dictionary entries only.
      if (es === undefined) continue;
      const srcNums = (en.match(numRe) ?? []).map((n) => n.replace(",", ".")).sort();
      const esNums = (es.match(numRe) ?? []).map((n) => n.replace(",", ".")).sort();
      if (JSON.stringify(srcNums) !== JSON.stringify(esNums)) {
        numErrors.push(hash);
      }
      if (/€\/kW\d|\bkW\d+\b/i.test(es)) {
        unitErrors.push(hash);
      }
      for (const tok of new Set(en.match(tokenRe) ?? [])) {
        if (!es.includes(tok)) {
          unitErrors.push(`${hash}:${tok}`);
        }
      }
    }

    expect(numErrors).toEqual([]);
    expect(unitErrors).toEqual([]);
  });

  it("contains zero broken machine-translation calques or artifacts across all entries", () => {
    const forbidden: [string, RegExp][] = [
      ["Tasa reglamentada/regulada", /\btasa (?:reglamentada|regulada)\b/i],
      ["plazo fijo/variable", /\bplazo (?:fijo|variable)\b/i],
      ["social bono", /\bsocial bono\b/i],
      ["financiación social gratuita", /\bfinanciaci[oó]n social gratuita\b/i],
      ["superávit", /\bsuper[aá]vit\b/i],
      ["indizado", /\bindizad[oa]s?\b/i],
      ["corrupted €/kW<digit>", /€\/kW\d/i],
      ["Costo", /\bCosto\b/],
      ["Pagina sin tilde", /\bPagina\b/],
      ["precios lee", /\bprecios lee\b/i],
      ["QTOK artifact", /QTOK/i],
      ["Silencio pipe artifact", /\bSilencio\b/],
      ["arancel calque", /\barancel(?:es)?\b/i],
      ["ex-tax leftover", /\bex-tax\b/i],
    ];

    const hits: string[] = [];
    for (const [hash, es] of Object.entries(dict)) {
      for (const [label, re] of forbidden) {
        if (re.test(es)) hits.push(`${hash}:${label}`);
      }
    }
    expect(hits).toEqual([]);
  });

  it("leaks zero raw English enum values across every rendered tariff page (ES and EN)", () => {
    const leaked: string[] = [];
    const rawEnumRe =
      /\(other\)|>other<|>unknown<|eur_kw_day|eur_kw_month|eur_kw_year|eur_kw_no_period|eur_month|eur_day|eur_year|eur_kwh|energy_term|own_bands|p1p2p3|regulated_tur|time_of_use|flat_fee|not_published/;

    for (const entry of [...index.electricityTariffs, ...index.gasTariffs]) {
      for (const locale of ["es", "en"] as const) {
        const html = renderTariffPage(entry, index, locale, ASSETS);
        // Strip JSON-LD, source MCP snippet, and (for EN only) raw author review notes
        const visible = html
          .replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>/g, "")
          .replace(/<code>[\s\S]*?<\/code>/g, "")
          .replace(/href="[^"]*"/g, "")
          .replace(
            locale === "en"
              ? /<p class="mod-footnote"><strong>Review note:<\/strong>[\s\S]*?<\/p>/g
              : /$^/,
            "",
          )
          .replace(
            locale === "en"
              ? /<section class="mod-card"><h2>Price notes<\/h2>[\s\S]*?<\/section>/g
              : /$^/,
            "",
          );
        const cleaned =
          locale === "en"
            ? visible.replace(/<p class="cond-text"[^>]*>[\s\S]*?<\/p>/g, "")
            : visible;
        const m = rawEnumRe.exec(cleaned);
        if (m) {
          leaked.push(`${locale}:${entry.retailerId}/${entry.tariffId}:${m[0]}`);
        }
      }
    }
    expect(leaked).toEqual([]);
  });
});

describe("SEO metadata: brand titles, social tags and descriptions", async () => {
  const bundle = await loadRealBundle();
  const index = buildCatalogIndex(bundle);
  const allPages: { name: string; html: string }[] = [];
  for (const locale of ["es", "en"] as const) {
    allPages.push({ name: locale + ":hub", html: renderTariffsHub(index, locale, ASSETS) });
    for (const supply of ["electricity", "gas"] as const) {
      allPages.push({
        name: locale + ":" + supply,
        html: renderSupplyHub(index, supply, locale, ASSETS),
      });
    }
    for (const r of index.retailersWithTariffs) {
      allPages.push({ name: locale + ":" + r.id, html: renderRetailerPage(r, locale, ASSETS) });
    }
    for (const e of [...index.electricityTariffs, ...index.gasTariffs]) {
      allPages.push({
        name: locale + ":" + e.retailerId + "/" + e.tariffId,
        html: renderTariffPage(e, index, locale, ASSETS),
      });
    }
  }
  const meta = (html: string, attr: "name" | "property", key: string) =>
    new RegExp(`<meta ${attr}="${key.replace(/[.:]/g, "\\$&")}" content="([^"]*)"`).exec(html)?.[1];

  it("uses the commercial brand name and the Modo Valle suffix in titles", () => {
    const entry = index.electricityTariffs.find(
      (e) => e.retailerId === "a-tu-lado-energia" && e.tariffId === "discriminacion-horaria",
    );
    expect(entry).toBeDefined();
    if (!entry) return;
    const html = renderTariffPage(entry, index, "es", ASSETS);
    const title = /<title>(.*?)<\/title>/.exec(html)?.[1] ?? "";
    expect(title).toBe("Discriminación Horaria de A tu lado Energía (Luz) · Modo Valle");
    expect(title).not.toContain("HIDROELÉCTRICA");
    expect(meta(html, "property", "og:title")).toBe(title);
    for (const page of allPages) {
      expect(/<title>(.*?)<\/title>/.exec(page.html)?.[1], page.name).toMatch(/ · Modo Valle$/);
    }
  });

  it("emits Open Graph and Twitter Card tags with absolute URLs on every page", () => {
    for (const page of allPages) {
      for (const key of ["og:title", "og:description", "og:url", "og:image"]) {
        expect(meta(page.html, "property", key), page.name + " " + key).toBeTruthy();
      }
      for (const key of ["twitter:title", "twitter:description", "twitter:image"]) {
        expect(meta(page.html, "name", key), page.name + " " + key).toBeTruthy();
      }
      expect(meta(page.html, "name", "twitter:card")).toBe("summary_large_image");
      const canonical = /<link rel="canonical" href="([^"]+)"/.exec(page.html)?.[1];
      const image = canonical?.startsWith("https://modovalle.app/en/")
        ? "https://modovalle.app/og-en.png"
        : "https://modovalle.app/og.png";
      expect(meta(page.html, "property", "og:image"), page.name).toBe(image);
      expect(meta(page.html, "name", "twitter:image"), page.name).toBe(image);
      expect(meta(page.html, "property", "og:url")).toBe(canonical);
      expect(canonical).toMatch(/^https:\/\/modovalle\.app\//);
    }
  });

  it("uses the Spanish share image on ES pages and the English one on EN pages", () => {
    const es = allPages.filter((p) => !p.html.includes('<html lang="en"'));
    const en = allPages.filter((p) => p.html.includes('<html lang="en"'));
    expect(es.length).toBeGreaterThan(0);
    expect(en.length).toBeGreaterThan(0);
    for (const page of es) {
      expect(meta(page.html, "property", "og:image"), page.name).toBe(
        "https://modovalle.app/og.png",
      );
      expect(meta(page.html, "property", "og:image:alt"), page.name).toContain("España");
    }
    for (const page of en) {
      expect(meta(page.html, "property", "og:image"), page.name).toBe(
        "https://modovalle.app/og-en.png",
      );
      expect(meta(page.html, "name", "twitter:image:alt"), page.name).toContain("Spain");
    }
  });

  it("never leaves unpublished or malformed fragments in meta descriptions", () => {
    const bad = /no publicad[ao]|not published|unknown|, \.|,,|\s\.|\.\./i;
    for (const page of allPages) {
      const d = /<meta name="description" content="([^"]*)"/.exec(page.html)?.[1] ?? "";
      expect(d.length, page.name).toBeGreaterThan(20);
      expect(bad.test(d), page.name + ": " + d).toBe(false);
    }
    const agri = index.gasTariffs.find(
      (e) => e.retailerId === "agri-energia" && e.tariffId === "pla-gas-10",
    );
    expect(agri).toBeDefined();
  });
});

describe("commercial_name display precedence and retailer traceability", () => {
  const synthBundle: CatalogBundle = {
    source: {
      repo: "ModoValle/data",
      ref: "main",
      commit: "0123456789abcdef0123456789abcdef01234567",
      commit_date: "2026-12-21",
    },
    retailers: [
      {
        file: "bonarea.json",
        record: {
          id: "bonarea",
          name: "COMERCIALIZADORA AGROPECUARIA, S.L.",
          commercial_name: "bonÀrea Energía",
          tax_id: "B25000001",
          website: "https://bonarea.example/",
          brands: [{ name: "SubMarca" }],
          electricity: { status: "active" },
          gas: null,
        },
      },
      {
        file: "fallback-energia.json",
        record: {
          id: "fallback-energia",
          name: "FALLBACK ENERGÍA, S.L.",
          commercial_name: null,
          tax_id: "B25000002",
          electricity: { status: "active" },
          gas: null,
        },
      },
    ],
    tariffs: [
      {
        file: "electricity/bonarea/base.json",
        record: {
          retailer_id: "bonarea",
          tariff_id: "base",
          name: "Tarifa Base",
          status: "active",
          pricing_type: "fixed",
          energy_periods: 1,
          energy_price_eur_kwh: { p1: 0.12, p2: null, p3: null },
          power_price: { p1: 30, p2: 10, unit: "eur_kw_year" },
          taxes: { prices_include_taxes: false },
          lock_in: { permanence: false, months: null },
        },
      },
      {
        file: "electricity/bonarea/sub.json",
        record: {
          retailer_id: "bonarea",
          tariff_id: "sub",
          name: "Tarifa Sub",
          brand: "SubMarca",
          status: "active",
          pricing_type: "fixed",
          energy_periods: 1,
          energy_price_eur_kwh: { p1: 0.13, p2: null, p3: null },
          power_price: { p1: 30, p2: 10, unit: "eur_kw_year" },
          taxes: { prices_include_taxes: false },
          lock_in: { permanence: false, months: null },
        },
      },
    ],
    gas_tariffs: [],
  };

  it("applies tariff.brand > retailer.commercial_name > fallback across retailer and tariff pages", () => {
    const idx = buildCatalogIndex(synthBundle);
    const bonarea = idx.retailersById.get("bonarea")!;
    const fallback = idx.retailersById.get("fallback-energia")!;
    expect(bonarea.name).toBe("bonÀrea Energía");
    expect(fallback.name).toBe("Fallback Energía");

    const baseTariff = bonarea.electricityTariffs.find((t) => t.tariffId === "base")!;
    const subTariff = bonarea.electricityTariffs.find((t) => t.tariffId === "sub")!;
    const baseHtml = renderTariffPage(baseTariff, idx, "es", "");
    const subHtml = renderTariffPage(subTariff, idx, "es", "");
    expect(baseHtml).toContain("<title>Tarifa Base de bonÀrea Energía (Luz) · Modo Valle</title>");
    expect(subHtml).toContain("<title>Tarifa Sub de SubMarca (Luz) · Modo Valle</title>");

    const retEs = renderRetailerPage(bonarea, "es", "");
    const retEn = renderRetailerPage(bonarea, "en", "");
    expect(retEs).toContain('<h1 class="tariff-title">bonÀrea Energía</h1>');
    expect(retEs).toContain("Razón social: COMERCIALIZADORA AGROPECUARIA, S.L.");
    expect(retEs).toContain("CIF: B25000001");
    expect(retEn).toContain("Legal name: COMERCIALIZADORA AGROPECUARIA, S.L.");
    expect(retEn).toContain("Tax ID (CIF): B25000001");
  });
});

describe("tariff JSON-LD: Service instead of Product", async () => {
  const bundle = await loadRealBundle();
  const index = buildCatalogIndex(bundle);

  it("emits a Service with the required fields and an intact BreadcrumbList (electricity and gas, ES and EN)", () => {
    const cases = [
      {
        entry: index.electricityTariffs.find(
          (t) => t.retailerId === "lumisa" && t.tariffId === "lumisa-simple-24h",
        ),
        es: "Suministro de electricidad para hogares (2.0TD)",
        en: "Household electricity supply (2.0TD)",
      },
      {
        entry: index.gasTariffs.find((t) => t.retailerId === "baser" && t.tariffId === "tur"),
        es: "Suministro de gas natural para hogares (RL.1-RL.3)",
        en: "Household natural gas supply (RL.1-RL.3)",
      },
    ];
    for (const c of cases) {
      expect(c.entry).toBeDefined();
      if (!c.entry) continue;
      for (const locale of ["es", "en"] as const) {
        const html = renderTariffPage(c.entry, index, locale, ASSETS);
        const ld = extractJsonLd(html) as Record<string, unknown>[];
        expect(ld).toHaveLength(2);
        const crumbs = ld[0] as { "@type": string; itemListElement: unknown[] };
        expect(crumbs["@type"]).toBe("BreadcrumbList");
        expect(crumbs.itemListElement).toHaveLength(4);
        const svc = ld[1] as Record<string, unknown>;
        expect(svc["@type"]).toBe("Service");
        expect(svc).not.toHaveProperty("offers");
        expect(typeof svc.name).toBe("string");
        expect(svc.serviceType).toBe(c[locale]);
        expect(svc.provider).toMatchObject({ "@type": "Organization" });
        expect(typeof (svc.provider as Record<string, unknown>).name).toBe("string");
        expect(svc.brand).toMatchObject({ "@type": "Organization" });
        expect(svc.areaServed).toBe("ES");
        const canonical = /<link rel="canonical" href="([^"]+)"/.exec(html)?.[1];
        expect(svc.url).toBe(canonical);
      }
    }
  });

  it("emits no Product or Offer JSON-LD on any tariff page", () => {
    for (const entry of [...index.electricityTariffs, ...index.gasTariffs]) {
      for (const locale of ["es", "en"] as const) {
        const json = JSON.stringify(extractJsonLd(renderTariffPage(entry, index, locale, ASSETS)));
        expect(json).not.toContain('"Product"');
        expect(json).not.toContain('"Offer"');
        expect(json).not.toContain('"offers"');
      }
    }
  });
});
