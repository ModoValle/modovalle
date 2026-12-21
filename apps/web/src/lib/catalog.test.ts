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

  it("covers 100% of free-text strings in the current catalog with zero forbidden terms", async () => {
    const bundle = await loadRealBundle();
    const missing = findUntranslatedStrings([
      ...(bundle.tariffs ?? []).map((t) => t.record),
      ...(bundle.gas_tariffs ?? []).map((t) => t.record),
    ]);
    expect(missing).toEqual([]);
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
    expect(ld[1]?.["@type"]).toBe("Product");
    const offers = ld[1]?.offers as Record<string, unknown>;
    expect(offers.priceCurrency).toBe("EUR");
    expect(typeof offers.price).toBe("number");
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
    const offers = ld[1]?.offers as Record<string, unknown>;
    expect(offers.priceCurrency).toBe("EUR");
    expect(offers.price).toBeUndefined();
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
    expect(extractJsonLd(esRet)).toHaveLength(1);
  });

  it("generates complete sitemap.xml and robots.txt", () => {
    const xml = renderSitemapXml(index);
    const robots = renderRobotsTxt();
    const expectedCount =
      (1 +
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
