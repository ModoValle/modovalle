import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  rankDualTariffs,
  rankElectricityTariffs,
  rankGasTariffs,
} from "@modovalle/calculator/engine";
import { buildDataset, type DataBundle } from "../../../mcp/src/dataset.js";
import { estimateAnnualDualCost } from "../../../mcp/src/estimate-dual.js";
import { estimateAnnualCost, estimateAnnualGasCost } from "../../../mcp/src/tools.js";
import { buildCatalogIndex, renderSitemapXml, type CatalogBundle } from "./catalog.js";
import {
  buildComparatorPayload,
  hydrateComparatorDataset,
  type RawBundleInput,
} from "./comparator-catalog.js";
import { renderComparatorPage } from "./comparator-page.js";
import {
  renderComparatorApp,
  renderComparatorResults,
  visiblePresets,
} from "./comparator-render.js";
import {
  DEFAULT_STATE,
  HOUSEHOLD_PRESETS,
  detectActivePreset,
  parseComparatorQuery,
  serializeComparatorQuery,
  type ComparatorState,
} from "./comparator-state.js";
import { computeComparatorResults } from "./comparator-state.js";
import { isRegionalOrLocal } from "./retailer-scope.js";

const BUNDLE_PATH = resolve(import.meta.dirname, "../../../mcp/generated/data-bundle.json");

async function loadRawBundle(): Promise<DataBundle & RawBundleInput & CatalogBundle> {
  return JSON.parse(await readFile(BUNDLE_PATH, "utf8")) as DataBundle &
    RawBundleInput &
    CatalogBundle;
}

describe("comparator engine & client catalog parity with MCP", () => {
  it("matches MCP electricity estimates penny-for-penny across split, solar, and territories", async () => {
    const raw = await loadRawBundle();
    const mcpDs = buildDataset(raw);
    const clientData = hydrateComparatorDataset(buildComparatorPayload(raw));

    const scenarios = [
      {
        power_p1_kw: 4.6,
        power_p2_kw: 4.6,
        energy_p1_kwh: 1050,
        energy_p2_kwh: 875,
        energy_p3_kwh: 1575,
        include_taxes: true,
        territory: "peninsula_balears" as const,
        limit: 50,
      },
      {
        power_p1_kw: 4.6,
        power_p2_kw: 3.45,
        energy_p1_kwh: 700,
        energy_p2_kwh: 875,
        energy_p3_kwh: 1925,
        surplus_kwh: 1500,
        include_taxes: true,
        territory: "peninsula_balears" as const,
        limit: 50,
      },
      {
        power_p1_kw: 4.6,
        annual_kwh: 3500,
        include_taxes: false,
        territory: "peninsula_balears" as const,
        limit: 50,
      },
      {
        power_p1_kw: 4.6,
        energy_p1_kwh: 1050,
        energy_p2_kwh: 875,
        energy_p3_kwh: 1575,
        include_taxes: true,
        territory: "canarias" as const,
        limit: 50,
      },
      {
        power_p1_kw: 4.6,
        energy_p1_kwh: 1050,
        energy_p2_kwh: 875,
        energy_p3_kwh: 1575,
        include_taxes: true,
        territory: "ceuta_melilla" as const,
        limit: 50,
      },
    ];

    for (const args of scenarios) {
      const mcp = estimateAnnualCost(args, mcpDs);
      const web = rankElectricityTariffs(args, clientData.dataset);
      expect(mcp.error).toBe(false);
      expect(web.error).toBe(false);
      if (mcp.error || web.error) continue;

      expect(web.candidates).toBe(mcp.candidates);
      expect(web.comparable_count).toBe(mcp.comparable_count);
      expect(web.excluded_count).toBe(mcp.excluded_count);
      expect(web.excluded_by_reason).toEqual(mcp.excluded_by_reason);
      expect(web.results.map((r) => [r.retailer_id, r.tariff_id, r.breakdown])).toEqual(
        mcp.results.map((r) => [r.retailer_id, r.tariff_id, r.breakdown]),
      );
    }
  });

  it("matches MCP gas estimates penny-for-penny across RL.1, RL.2, and RL.3", async () => {
    const raw = await loadRawBundle();
    const mcpDs = buildDataset(raw);
    const clientData = hydrateComparatorDataset(buildComparatorPayload(raw));

    for (const annual_kwh of [5000, 9000, 20000]) {
      for (const include_taxes of [true, false]) {
        const args = { annual_kwh, include_taxes, limit: 50 };
        const mcp = estimateAnnualGasCost(args, mcpDs);
        const web = rankGasTariffs(args, clientData.dataset);
        expect(mcp.error).toBe(false);
        expect(web.error).toBe(false);
        if (mcp.error || web.error) continue;

        expect(web.inputs.toll).toBe(mcp.inputs.toll);
        expect(web.comparable_count).toBe(mcp.comparable_count);
        expect(web.excluded_count).toBe(mcp.excluded_count);
        expect(web.excluded_by_reason).toEqual(mcp.excluded_by_reason);
        expect(web.results.map((r) => [r.retailer_id, r.tariff_id, r.breakdown])).toEqual(
          mcp.results.map((r) => [r.retailer_id, r.tariff_id, r.breakdown]),
        );
      }
    }
  });

  it("matches MCP dual estimates penny-for-penny for split-best and same-retailer pairs", async () => {
    const raw = await loadRawBundle();
    const mcpDs = buildDataset(raw);
    const clientData = hydrateComparatorDataset(buildComparatorPayload(raw));

    const args = {
      power_p1_kw: 4.6,
      power_p2_kw: 4.6,
      annual_electricity_kwh: 3500,
      p1_kwh: 1050,
      p2_kwh: 875,
      p3_kwh: 1575,
      annual_gas_kwh: 5000,
      include_taxes: true,
      limit: 50,
    };

    const mcp = estimateAnnualDualCost(args, mcpDs);
    const web = rankDualTariffs(args, clientData.dataset);
    expect(mcp.error).toBe(false);
    expect(web.error).toBe(false);
    if (mcp.error || web.error) return;

    expect(web.electricity_comparable_count).toBe(mcp.electricity_comparable_count);
    expect(web.gas_comparable_count).toBe(mcp.gas_comparable_count);
    expect(web.comparable_same_retailer_count).toBe(mcp.comparable_same_retailer_count);
    expect(web.best_separate?.total_annual_eur).toBe(mcp.best_separate?.total_annual_eur);
    expect(web.best_separate?.electricity.tariff_id).toBe(mcp.best_separate?.electricity.tariff_id);
    expect(web.best_separate?.gas.tariff_id).toBe(mcp.best_separate?.gas.tariff_id);
    expect(
      web.same_retailer_rankings.map((p) => [
        p.retailer_id,
        p.total_annual_eur,
        p.delta_vs_best_separate_eur,
        p.uses_dual_bundle,
      ]),
    ).toEqual(
      mcp.same_retailer_rankings.map((p) => [
        p.retailer_id,
        p.total_annual_eur,
        p.delta_vs_best_separate_eur,
        p.uses_dual_bundle,
      ]),
    );
  });
});

describe("comparator URL query state", () => {
  it("keeps default state URL clean and round-trips custom states identically", () => {
    expect(serializeComparatorQuery(DEFAULT_STATE)).toBe("");
    expect(parseComparatorQuery("")).toEqual(DEFAULT_STATE);

    const custom: ComparatorState = {
      mode: "dual",
      powerP1: 5.75,
      powerP2: 3.45,
      annualElecKwh: 4800,
      useSplit: true,
      pctP1: 20,
      pctP2: 30,
      pctP3: 50,
      surplusKwh: 1200,
      annualGasKwh: 9000,
      gasToll: "rl2",
      territory: "canarias",
      includeTaxes: false,
      noPermanence: true,
      fixedOnly: true,
      nationalOnly: true,
    };
    const qs = serializeComparatorQuery(custom);
    expect(qs.startsWith("?")).toBe(true);
    expect(parseComparatorQuery(qs)).toEqual(custom);
  });

  it("falls back safely on invalid, partial, or non-100% split query params", () => {
    const parsed = parseComparatorQuery(
      "?mode=invalid&p1=-5&p2=abc&kwh=0&ep1=90&ep2=90&ep3=90&solar=-10&gas=NaN&toll=rl9&ter=mars&tax=maybe",
    );
    expect(parsed).toEqual(DEFAULT_STATE);

    const flatOnly = parseComparatorQuery("?mode=gas&gas=12000&split=0&noperm=1");
    expect(flatOnly.mode).toBe("gas");
    expect(flatOnly.annualGasKwh).toBe(12000);
    expect(flatOnly.useSplit).toBe(false);
    expect(flatOnly.noPermanence).toBe(true);
  });

  it("detects matching household presets", () => {
    expect(detectActivePreset(DEFAULT_STATE)).toBe("flat");
    const solarState: ComparatorState = {
      ...DEFAULT_STATE,
      ...HOUSEHOLD_PRESETS.find((p) => p.id === "solar")?.patch,
    };
    expect(detectActivePreset(solarState)).toBe("solar");
  });
});

describe("comparator HTML SEO, OG, hreflang, sitemap, and copy rules", () => {
  it("renders valid localized ES and EN comparator pages with zero forbidden copy", async () => {
    const raw = await loadRawBundle();
    const hydrated = hydrateComparatorDataset(buildComparatorPayload(raw));
    const assetsHtml = '<link rel="stylesheet" href="/assets/styles.css" />';

    for (const locale of ["es", "en"] as const) {
      const initialHtml = renderComparatorApp(DEFAULT_STATE, hydrated, locale);
      const html = renderComparatorPage({
        locale,
        initialHtml,
        assetsHtml,
        catalogUrl: "/data/comparator-catalog.json",
      });

      const titleMatch = html.match(/<title>(.*?)<\/title>/);
      expect(titleMatch?.[1]).toMatch(/· Modo Valle$/);
      expect(html).toContain('<meta name="description" content="');
      expect(html).toContain(
        locale === "es"
          ? '<link rel="canonical" href="https://modovalle.app/comparador/" />'
          : '<link rel="canonical" href="https://modovalle.app/en/comparator/" />',
      );
      expect(html).toContain(
        '<link rel="alternate" hreflang="es" href="https://modovalle.app/comparador/" />',
      );
      expect(html).toContain(
        '<link rel="alternate" hreflang="en" href="https://modovalle.app/en/comparator/" />',
      );
      expect(html).toContain(
        '<link rel="alternate" hreflang="x-default" href="https://modovalle.app/comparador/" />',
      );
      expect(html).toContain(
        locale === "es" ? "https://modovalle.app/og.png" : "https://modovalle.app/og-en.png",
      );
      expect(html).toContain('"@type":"BreadcrumbList"');
      expect(html).toContain("CC BY 4.0");
      expect(html).toContain("by xavijam");
      expect(html.toLowerCase()).not.toContain("open source");
      expect(html.toLowerCase()).not.toContain("código abierto");
    }
  });

  it("includes /comparador/ and /en/comparator/ in sitemap.xml", async () => {
    const raw = await loadRawBundle();
    const xml = renderSitemapXml(buildCatalogIndex(raw));
    expect(xml).toContain("<loc>https://modovalle.app/comparador/</loc>");
    expect(xml).toContain("<loc>https://modovalle.app/en/comparator/</loc>");
  });
});

describe("comparator household presets per mode", () => {
  it("hides the solar preset in gas mode and shows it in electricity and dual modes", async () => {
    expect(visiblePresets("gas").map((p) => p.id)).toEqual(["flat", "house"]);
    expect(visiblePresets("luz").map((p) => p.id)).toEqual([
      "flat",
      "house",
      "solar",
      "solar_battery",
    ]);
    expect(visiblePresets("dual").map((p) => p.id)).toEqual([
      "flat",
      "house",
      "solar",
      "solar_battery",
    ]);
    const raw = await loadRawBundle();
    const hydrated = hydrateComparatorDataset(buildComparatorPayload(raw));
    const gasHtml = renderComparatorApp({ ...DEFAULT_STATE, mode: "gas" }, hydrated, "es");
    expect(gasHtml).not.toContain('data-preset="solar"');
    const luzHtml = renderComparatorApp(DEFAULT_STATE, hydrated, "en");
    expect(luzHtml).toContain('data-preset="solar"');
  });
});

describe("comparator national-first ordering", () => {
  async function hydrated() {
    return hydrateComparatorDataset(buildComparatorPayload(await loadRawBundle()));
  }
  const isRegional = (h: Awaited<ReturnType<typeof hydrated>>, id: string) =>
    isRegionalOrLocal(h.dataset.byId.get(id)?.record);

  it("parses and serializes nat=1", () => {
    expect(parseComparatorQuery("?nat=1").nationalOnly).toBe(true);
    expect(parseComparatorQuery("").nationalOnly).toBe(false);
    expect(serializeComparatorQuery({ ...DEFAULT_STATE, nationalOnly: true })).toBe("?nat=1");
  });

  it("ranks national tariffs first and regional/local ones separately (luz and gas)", async () => {
    const h = await hydrated();
    for (const mode of ["luz", "gas"] as const) {
      const res = computeComparatorResults({ ...DEFAULT_STATE, mode }, h.dataset);
      if (res.main.mode === "dual" || res.main.data.error) throw new Error("unexpected");
      expect(res.main.data.results.length).toBeGreaterThan(0);
      expect(res.main.data.results.every((r) => !isRegional(h, r.retailer_id))).toBe(true);
      const reg = res.regional;
      if (!reg || reg.mode === "dual" || reg.data.error) throw new Error("missing regional");
      expect(reg.data.results.every((r) => isRegional(h, r.retailer_id))).toBe(true);
      const totals = reg.data.results.map((r) => r.breakdown.total_annual_eur);
      expect(totals).toEqual([...totals].sort((a, b) => a - b));
    }
    const html = renderComparatorResults(DEFAULT_STATE, h, "es");
    const regionalAt = html.indexOf('class="cmp-regional"');
    expect(regionalAt).toBeGreaterThan(html.indexOf("Mejor opción"));
    expect(html).toContain("Ámbito local o autonómico");
    expect(renderComparatorResults(DEFAULT_STATE, h, "en")).toContain("Regional & local tariffs");
  });

  it("keeps the dual best split on national retailers", async () => {
    const h = await hydrated();
    const res = computeComparatorResults({ ...DEFAULT_STATE, mode: "dual" }, h.dataset);
    if (res.main.mode !== "dual" || res.main.data.error) throw new Error("unexpected");
    const best = res.main.data.best_separate;
    expect(best).not.toBeNull();
    if (best) {
      expect(isRegional(h, best.electricity.retailer_id)).toBe(false);
      expect(isRegional(h, best.gas.retailer_id)).toBe(false);
    }
    expect(res.main.data.same_retailer_rankings.every((p) => !isRegional(h, p.retailer_id))).toBe(
      true,
    );
    expect(res.dualAll).not.toBeNull();
  });

  it("hides regional/local tariffs when nat=1", async () => {
    const h = await hydrated();
    for (const mode of ["luz", "gas", "dual"] as const) {
      const state = { ...DEFAULT_STATE, mode, nationalOnly: true };
      const res = computeComparatorResults(state, h.dataset);
      expect(res.regional).toBeNull();
      expect(res.dualAll).toBeNull();
      expect(renderComparatorResults(state, h, "es")).not.toContain("cmp-regional");
    }
  });
});

describe("free solar add-on surplus credit parity", () => {
  const input = {
    power_p1_kw: 6.6,
    power_p2_kw: 6.6,
    energy_p1_kwh: 400,
    energy_p2_kwh: 1600,
    energy_p3_kwh: 6000,
    surplus_kwh: 500,
    include_taxes: true,
    territory: "peninsula_balears" as const,
    limit: 500,
  };

  function nibaTres(out: ReturnType<typeof rankElectricityTariffs>) {
    if (out.error) throw new Error(out.message);
    const r = out.results.find((x) => x.retailer_id === "niba" && x.tariff_id === "niba-tres");
    if (!r) throw new Error("niba-tres not ranked");
    return r;
  }

  it("applies the free niba Solar add-on identically in MCP and client (500 kWh -> 30.00 EUR)", async () => {
    const raw = await loadRawBundle();
    const mcp = nibaTres(rankElectricityTariffs(input, buildDataset(raw)));
    const client = nibaTres(
      rankElectricityTariffs(input, hydrateComparatorDataset(buildComparatorPayload(raw)).dataset),
    );
    expect(mcp.breakdown.surplus_credit_eur).toBe(30);
    expect(mcp.surplus_note).toBe("Includes optional free solar add-on.");
    expect(client.breakdown).toEqual(mcp.breakdown);
    expect(client.surplus_note).toBe(mcp.surplus_note);
  });

  it("never credits a paid or unknown-cost add-on, in MCP and client alike", async () => {
    const raw = await loadRawBundle();
    for (const [cost, note] of [
      [
        { amount: 2, unit: "EUR/month", includes_taxes: false, text: "2 EUR/month" },
        "Surplus compensation needs a paid optional add-on; no credit applied.",
      ],
      [
        { amount: null, unit: "unknown", includes_taxes: null, text: "not published" },
        "Surplus compensation is an optional add-on with unpublished cost; no credit applied.",
      ],
    ] as const) {
      const patched = structuredClone(raw);
      for (const t of patched.tariffs ?? []) {
        const rec = t.record as Record<string, unknown>;
        if (rec.retailer_id === "niba") {
          rec.extras = [{ name: "niba Solar surplus add-on", cost, kind: "other" }];
        }
      }
      const mcp = nibaTres(rankElectricityTariffs(input, buildDataset(patched)));
      const client = nibaTres(
        rankElectricityTariffs(
          input,
          hydrateComparatorDataset(buildComparatorPayload(patched)).dataset,
        ),
      );
      expect(mcp.breakdown.surplus_credit_eur).toBe(0);
      expect(mcp.surplus_note).toBe(note);
      expect(client.breakdown).toEqual(mcp.breakdown);
      expect(client.surplus_note).toBe(mcp.surplus_note);
    }
  });
});

describe("comparator cards: commercial names and surplus notes", () => {
  const state = {
    ...DEFAULT_STATE,
    powerP1: 6.6,
    powerP2: 6.6,
    annualElecKwh: 8000,
    pctP1: 5,
    pctP2: 20,
    pctP3: 75,
    surplusKwh: 500,
    noPermanence: true,
    nationalOnly: true,
  };

  it("titles cards with the commercial brand and localizes surplus notes", async () => {
    const h = hydrateComparatorDataset(buildComparatorPayload(await loadRawBundle()));
    const es = renderComparatorResults(state, h, "es", true);
    const en = renderComparatorResults(state, h, "en", true);
    expect(h.displayNames.get("niba")).toBe("niba");
    expect(es).toMatch(/<\/span> niba<\/h3>/);
    expect(es).toMatch(/<\/span> Lucera<\/h3>/);
    expect(es).not.toContain("Fastlight");
    expect(es).not.toMatch(/ · Lucera<\/h3>/);
    expect(es).toContain("Incluye el servicio opcional gratuito de compensación de excedentes.");
    expect(en).toContain("Includes optional free solar add-on.");
    expect(es).not.toContain("no credit applied");
    expect(es).not.toContain("Includes optional free solar add-on.");
    expect(es).toContain("-30,00");
  });

  it("shows no surplus note without solar", async () => {
    const h = hydrateComparatorDataset(buildComparatorPayload(await loadRawBundle()));
    expect(renderComparatorResults({ ...state, surplusKwh: 0 }, h, "es", true)).not.toContain(
      "cmp-bd-note",
    );
  });
});

describe("unstated surplus tax wording parity", () => {
  it("credits null-tax fixed surplus prices identically in MCP and client", async () => {
    const raw = await loadRawBundle();
    const input = {
      power_p1_kw: 4.6,
      power_p2_kw: 4.6,
      energy_p1_kwh: 700,
      energy_p2_kwh: 875,
      energy_p3_kwh: 1925,
      surplus_kwh: 800,
      include_taxes: true,
      territory: "peninsula_balears" as const,
      limit: 500,
    };
    const mcp = rankElectricityTariffs(input, buildDataset(raw));
    const client = rankElectricityTariffs(
      input,
      hydrateComparatorDataset(buildComparatorPayload(raw)).dataset,
    );
    if (mcp.error || client.error) throw new Error("ranking failed");
    const affected = mcp.results.filter((r) =>
      (r.surplus_note ?? "").includes("tax wording not stated by retailer"),
    );
    expect(affected.length).toBeGreaterThan(0);
    for (const r of affected) {
      expect(r.breakdown.surplus_credit_eur).toBeGreaterThan(0);
      const c = client.results.find(
        (x) => x.retailer_id === r.retailer_id && x.tariff_id === r.tariff_id,
      );
      expect(c?.breakdown).toEqual(r.breakdown);
      expect(c?.surplus_note).toBe(r.surplus_note);
    }
    const es = renderComparatorResults(
      { ...DEFAULT_STATE, surplusKwh: 800, nationalOnly: false },
      hydrateComparatorDataset(buildComparatorPayload(raw)),
      "es",
      true,
    );
    expect(es).toContain(
      "Excedentes aplicados antes de impuestos (la comercializadora no especifica fiscalidad).",
    );
    expect(es).not.toContain("tax wording not stated");
  });
});

describe("comparator commercial_name precedence and catalog parity", () => {
  it("preserves commercial_name in comparator-catalog and applies tariff.brand > commercial_name > fallback", async () => {
    const raw = await loadRawBundle();
    const patched = structuredClone(raw);
    for (const r of patched.retailers) {
      const rec = r.record as Record<string, unknown>;
      if (rec.id === "niba") rec.commercial_name = "niba Commercial";
      if (rec.id === "energia-colectiva") rec.commercial_name = "Energía Colectiva Brand";
    }
    const payload = buildComparatorPayload(patched);
    const hydrated = hydrateComparatorDataset(payload);
    expect(hydrated.displayNames.get("niba")).toBe("niba Commercial");
    expect(hydrated.dataset.byId.get("niba")?.record.commercial_name).toBe("niba Commercial");
    expect(hydrated.displayNames.get("energia-colectiva")).toBe("Energía Colectiva Brand");

    const es = renderComparatorResults(
      { ...DEFAULT_STATE, nationalOnly: true },
      hydrated,
      "es",
      true,
    );
    expect(es).toMatch(/<\/span> niba Commercial<\/h3>/);
    // Sub-brand tariff.brand ("Lucera") still wins over retailer.commercial_name
    expect(es).toMatch(/<\/span> Lucera<\/h3>/);
  });
});

describe("CNMC bill QR UI visibility and summary", () => {
  it("shows the QR reader only in electricity mode and hides it in gas and dual modes", async () => {
    const h = hydrateComparatorDataset(buildComparatorPayload(await loadRawBundle()));
    const luzEs = renderComparatorApp(DEFAULT_STATE, h, "es");
    const luzEn = renderComparatorApp(DEFAULT_STATE, h, "en");
    const gasEs = renderComparatorApp({ ...DEFAULT_STATE, mode: "gas" }, h, "es");
    const dualEs = renderComparatorApp({ ...DEFAULT_STATE, mode: "dual" }, h, "es");
    expect(luzEs).toContain("Leer QR de tu factura");
    expect(luzEn).toContain("Read bill QR");
    expect(gasEs).not.toContain('data-action="toggle-qr"');
    expect(dualEs).not.toContain('data-action="toggle-qr"');
  });

  it("renders localized privacy notice and parsed QR summary (annualized + surplus EUR) with zero English on ES", async () => {
    const h = hydrateComparatorDataset(buildComparatorPayload(await loadRawBundle()));
    const qrResult = {
      powerP1: 4.6,
      powerP2: 3.45,
      annualElecKwh: 3650,
      pctP1: 20,
      pctP2: 30,
      pctP3: 50,
      consumptionSource: "annualized" as const,
      annualized: true,
      billingDays: 30,
      territory: "canarias" as const,
      territorySource: "cp" as const,
      hasSurplusEur: true,
      surplusEur: 12.4,
    };
    const esHtml = renderComparatorApp(DEFAULT_STATE, h, "es", { qrOpen: true, qrResult });
    const enHtml = renderComparatorApp(DEFAULT_STATE, h, "en", { qrOpen: true, qrResult });
    expect(esHtml).toContain("Imágenes y PDF se procesan solo en tu navegador");
    expect(esHtml).toContain('accept="image/*,application/pdf,.pdf"');
    expect(esHtml).toContain("Subir imagen o PDF");
    expect(enHtml).toContain("Upload image or PDF");
    expect(esHtml).toContain(
      "Consumo anual estimado a partir de 30 días, porque la factura no incluye un año completo de historial. Puedes ajustarlo abajo si lo prefieres.",
    );
    expect(esHtml).toContain("Canarias (por código postal)");
    expect(esHtml).toContain("12,40");
    expect(esHtml).not.toContain("estimated from");
    expect(esHtml).not.toContain("full year");
    expect(esHtml).not.toContain("Processed only");
    expect(enHtml).toContain("Images and PDFs are processed only in your browser");
    expect(enHtml).toContain(
      "Annual usage estimated from 30 days, because the bill does not include a full year of history. You can adjust it below if you prefer.",
    );
    expect(enHtml).toContain("Canary Islands (from postal code)");
    expect(enHtml).toContain("12.40");
  });
});
