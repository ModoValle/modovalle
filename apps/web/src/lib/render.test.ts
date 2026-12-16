import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { LOCALES, STRINGS } from "./i18n.js";
import { renderPage } from "./page.js";
import { areaLabel, computeStats, membershipLabel, pricesLabel, sellsLabel } from "./present.js";
import { renderLegend, renderRetailers } from "./render.js";
import {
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

function byName(retailers: Retailer[], name: string): Retailer {
  const found = retailers.find((r) => r.name === name);
  if (!found) throw new Error(`missing ${name}`);
  return found;
}

const empty: LoadResult = { status: "empty", retailers: [], message: "" };

describe("labels (English)", () => {
  it("maps sells_to_households to households and prices columns", async () => {
    const all = await fixtureRetailers();
    const energy = byName(all, "Example Energy");
    const sample = byName(all, "Sample Power");
    const demo = byName(all, "Demo Luz <script>");
    const business = byName(all, "Placeholder Electric");

    expect(sellsLabel(energy, "en").text).toBe("Yes");
    expect(pricesLabel(energy, "en").text).toBe("Yes");

    expect(sellsLabel(sample, "en").text).toBe("Yes");
    expect(pricesLabel(sample, "en").text).toBe("No public prices");

    expect(sellsLabel(demo, "en").text).toBe("Unclear (website down)");
    expect(pricesLabel(demo, "en").text).toBe("Unclear");

    expect(sellsLabel(business, "en").text).toBe("No");
    expect(pricesLabel(business, "en")).toEqual({ text: "Not applicable", filter: "na" });
  });

  it("shows Unknown for missing values, never No", () => {
    const missing = normaliseRetailer({ id: "m", name: "Missing" });
    if (!missing) throw new Error("normalise failed");
    expect(sellsLabel(missing, "en").text).toBe("Unknown");
    expect(pricesLabel(missing, "en").text).toBe("Unknown");
    expect(membershipLabel(missing, "en").text).toBe("Unknown");
    expect(areaLabel(missing, "en").text).toBe("Unknown");

    const nullRequired = normaliseRetailer({
      id: "n",
      name: "Null required",
      membership_required: { required: null, fee: null, notes: null },
    });
    if (!nullRequired) throw new Error("normalise failed");
    expect(membershipLabel(nullRequired, "en").text).toBe("Unknown");
  });

  it("shows membership and area", async () => {
    const all = await fixtureRetailers();
    const coop = byName(all, "Example Cooperative");
    expect(membershipLabel(coop, "en").text).toBe("Yes (10 € fee)");
    expect(areaLabel(coop, "en")).toEqual({
      text: "Example Town, Example Village",
      fromCensus: false,
    });

    const energy = byName(all, "Example Energy");
    expect(areaLabel(energy, "en")).toEqual({ text: "National", fromCensus: true });

    const sample = byName(all, "Sample Power");
    expect(membershipLabel(sample, "en").text).toBe("No");
    expect(areaLabel(sample, "en").text).toBe("Peninsular, Balearic system");

    const regional = normaliseRetailer({ id: "r", name: "R", scope: ["V", "CAT"] });
    if (!regional) throw new Error("normalise failed");
    expect(areaLabel(regional, "en")).toEqual({
      text: "Valencian Community, Catalonia",
      fromCensus: true,
    });

    const unknown = normaliseRetailer({
      id: "u",
      name: "U",
      scope: ["ME", "INTER AND", "CG", "GC: TG"],
    });
    if (!unknown) throw new Error("normalise failed");
    expect(areaLabel(unknown, "en").text).toBe("ME, INTER AND, CG, GC: TG");

    const lower = normaliseRetailer({ id: "l", name: "L", scope: ["p"] });
    if (!lower) throw new Error("normalise failed");
    expect(areaLabel(lower, "en").text).toBe("Peninsular");
  });
});

describe("labels (Spanish)", () => {
  it("translates values, reasons and census areas", async () => {
    const all = await fixtureRetailers();
    const sample = byName(all, "Sample Power");
    const demo = byName(all, "Demo Luz <script>");
    const business = byName(all, "Placeholder Electric");
    const coop = byName(all, "Example Cooperative");

    expect(sellsLabel(demo, "es").text).toBe("Sin determinar (la web no funciona)");
    expect(pricesLabel(sample, "es").text).toBe("Sin precios públicos");
    expect(pricesLabel(business, "es").text).toBe("No aplica");
    expect(membershipLabel(coop, "es").text).toBe("Sí (10 € de cuota)");
    expect(areaLabel(byName(all, "Example Energy"), "es").text).toBe("Nacional");
    expect(areaLabel(sample, "es").text).toBe("Peninsular, Sistema balear");

    const regional = normaliseRetailer({ id: "r", name: "R", scope: ["V", "CAT", "INT FR"] });
    if (!regional) throw new Error("normalise failed");
    expect(areaLabel(regional, "es").text).toBe(
      "Comunitat Valenciana, Cataluña, Intercambio con Francia",
    );
    const missing = normaliseRetailer({ id: "m", name: "Missing" });
    if (!missing) throw new Error("normalise failed");
    expect(areaLabel(missing, "es").text).toBe("Sin datos");
  });

  it("has the same keys in both locales", () => {
    expect(Object.keys(STRINGS.es).sort()).toEqual(Object.keys(STRINGS.en).sort());
    expect(Object.keys(STRINGS.es.scopeNames).sort()).toEqual(
      Object.keys(STRINGS.en.scopeNames).sort(),
    );
  });
});

describe("renderRetailers", () => {
  it("renders the empty state in both locales", () => {
    for (const locale of LOCALES) {
      const html = renderRetailers(empty, locale);
      expect(html).toContain(STRINGS[locale].emptyState);
      expect(html).toContain('href="https://github.com/ModoValle/data"');
      expect(html).not.toContain("<table");
    }
  });

  it("renders one row per retailer and escapes HTML", async () => {
    const retailers = await fixtureRetailers();
    const html = renderRetailers({ status: "ok", retailers, message: "" }, "en");
    expect(html.match(/<tr data-search=/g)).toHaveLength(retailers.length);
    expect(html).toContain("Demo Luz &lt;script&gt;");
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("javascript:");
    expect(html).toContain("(CNMC census)");
    expect(html).not.toContain("(CNMC scope)");
    expect(html).toContain('<option value="na">Not applicable</option>');
    expect(html).toContain('id="retailer-filters" role="search" hidden');

    const es = renderRetailers({ status: "ok", retailers, message: "" }, "es");
    expect(es).toContain("(censo CNMC)");
    expect(es).toContain("5 comercializadoras");
  });
});

describe("renderLegend", () => {
  it("is hidden when there are no retailers", () => {
    for (const locale of LOCALES) {
      expect(renderLegend(empty, locale)).toBe("");
      expect(renderLegend({ status: "unavailable", retailers: [], message: "" }, locale)).toBe("");
    }
  });

  it("is shown when there are retailers", async () => {
    const retailers = await fixtureRetailers();
    expect(renderLegend({ status: "ok", retailers, message: "" }, "en")).toContain(
      "How to read this list",
    );
    expect(renderLegend({ status: "ok", retailers, message: "" }, "es")).toContain(
      "Cómo leer esta lista",
    );
  });
});

describe("computeStats", () => {
  it("is zero without data", () => {
    expect(computeStats([])).toEqual({ reviewed: 0, withPublishedPrices: 0, hasData: false });
  });

  it("is derived from the loaded retailers", async () => {
    const retailers = await fixtureRetailers();
    // Fixture: Example Energy and Example Cooperative publish prices.
    expect(computeStats(retailers)).toEqual({
      reviewed: 5,
      withPublishedPrices: 2,
      hasData: true,
    });
    expect(computeStats(retailers.slice(0, 3))).toEqual({
      reviewed: 3,
      withPublishedPrices: 2,
      hasData: true,
    });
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
      expect(html).toContain('class="btn btn-github" href="https://github.com/ModoValle/data"');
      expect(html).toContain('<title id="curve-title">');
      expect(html).not.toMatch(/open source/i);
    }
    expect(es).toContain("Ver en GitHub");
    expect(en).toContain("View on GitHub");
    expect(es).toContain("Próximamente");
    expect(en).toContain("Coming soon");
  });

  it("does not repeat the country in the wording", () => {
    for (const locale of LOCALES) {
      const html = renderPage(locale, empty);
      expect(html).not.toMatch(/Spanish household electricity tariffs/i);
      expect(html).not.toMatch(/tarifas de luz españolas/i);
    }
  });

  it("uses the verbatim English disclaimer and a Spanish translation", () => {
    expect(renderPage("en", empty)).toContain(
      "Data is provided for information only. Always check the current price with the retailer before signing a contract.",
    );
    expect(renderPage("es", empty)).toContain(
      "Los datos se ofrecen solo con fines informativos. Comprueba siempre el precio vigente con la comercializadora antes de firmar un contrato.",
    );
  });

  it("shows honest zero stats without data and computed stats with data", async () => {
    const noData = renderPage("es", empty);
    expect(noData).toContain('data-stat="reviewed">0<');
    expect(noData).toContain('data-stat="with-prices">0<');
    expect(noData).toContain(STRINGS.es.statsNoteNoData);

    const retailers = await fixtureRetailers();
    const withData = renderPage("en", { status: "ok", retailers, message: "" });
    expect(withData).toContain('data-stat="reviewed">5<');
    expect(withData).toContain('data-stat="with-prices">2<');
    expect(withData).not.toContain(STRINGS.en.statsNoteNoData);
    expect(withData).toContain("How to read this list");
  });
});
