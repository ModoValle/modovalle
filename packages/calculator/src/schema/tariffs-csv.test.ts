import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  convertCsv,
  convertRow,
  EXPECTED_COLUMNS,
  parseCsv,
  parseExtras,
  parseNumber,
} from "../tariffs-csv.js";
import { Tariff } from "./tariff.js";
import { getTaxRates } from "./tax-rates.js";

// Snapshot of the research CSV rows for Naturgy, Repsol Energía Digital and Octopus Energy.
const samplePath = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "test-fixtures",
  "tariffs-raw.sample.csv",
);
const sample = readFileSync(samplePath, "utf8");

type Out = Tariff;

function row(overrides: Record<string, string>): Record<string, string> {
  const base = Object.fromEntries(EXPECTED_COLUMNS.map((c) => [c, ""]));
  return {
    ...base,
    retailer_id: "example-energia",
    tariff_name: "Example tariff",
    tariff_url: "https://example.com/t",
    tariff_type: "fixed",
    pack: "none",
    energy_periods: "single",
    energy_price_unit: "EUR/kWh",
    checked_at: "2026-12-16T10:00:00+01:00",
    evidence_url: "https://example.com/t",
    ...overrides,
  };
}

describe("CSV converter on the real sample rows", () => {
  const result = convertCsv(sample);

  it("recognises the real header", () => {
    expect(result.missing_columns).toEqual([]);
    expect(result.unexpected_columns).toEqual([]);
  });

  it("converts every tariff row and skips the 'no tariff published' row", () => {
    expect(result.results).toHaveLength(13);
    expect(result.results.filter((r) => r.ok)).toHaveLength(12);
    expect(result.results.filter((r) => r.skipped)).toHaveLength(1);
    expect(result.results.filter((r) => !r.ok && !r.skipped)).toHaveLength(0);
    for (const r of result.results.filter((r) => r.ok)) {
      expect(Tariff.safeParse(r.output).success).toBe(true);
    }
  });

  it("reports retailer-level columns without storing them", () => {
    expect(result.retailer_level["naturgy"]?.sells_gas).toBe("true");
    const out = result.results.find((r) => r.ok)!.output as Record<string, unknown>;
    expect(out).not.toHaveProperty("sells_gas");
  });

  it("maps a fixed tariff with surplus compensation and virtual battery", () => {
    const t = result.results.find((r) => r.tariff_id === "tarifa-por-uso-luz")!.output as Out;
    expect(t.pricing_type).toBe("fixed");
    expect(t.energy_periods).toBe("single");
    expect(t.energy_price_eur_kwh).toEqual({ p1: 0.148, p2: null, p3: null });
    expect(t.power_price).toEqual({ unit: "eur_kw_day", p1: 0.12303, p2: 0.061562 });
    expect(t.taxes.prices_include_taxes).toBe("both");
    expect(t.taxes.ex_tax?.energy_price_eur_kwh.p1).toBe(0.148);
    expect(t.taxes.derived).toBe(false);
    expect(t.surplus_compensation.type).toBe("fixed");
    expect(t.surplus_compensation.price?.value).toBe(0.06);
    expect(t.surplus_compensation.virtual_battery.offered).toBe(true);
    expect(t.not_published).toContain("/surplus_compensation/virtual_battery/expiry");
    const solar = t.evidence.find((e) => e.url === "https://www.naturgy.es/hogar/solar");
    expect(solar?.fields).toEqual([
      "/surplus_compensation/price",
      "/surplus_compensation/virtual_battery",
    ]);
  });

  it("maps a flat fee tariff", () => {
    const t = result.results.find((r) => r.tariff_id === "tarifa-plana-luz")!.output as Out;
    expect(t.pricing_type).toBe("flat_fee");
    expect(t.flat_fee).toEqual({
      monthly_fee: null,
      includes_taxes: false,
      included: "fixed_fee: personalised",
    });
    expect(t.surplus_compensation.type).toBe("none");
    expect(t.unusual).toBe(true);
  });

  it("keeps indexed margins that are not per kWh as text", () => {
    const t = result.results.find((r) => r.tariff_id === "octopus-flexi")!.output as Out;
    expect(t.pricing_type).toBe("indexed");
    expect(t.indexed?.margin_eur_kwh).toBeNull();
    expect(t.fees[0]?.amount).toBe(0.123);
    expect(t.fees[0]?.unit).toBe("eur_day");
    expect(t.taxes.prices_include_taxes).toBeNull();
    expect(t.taxes.ex_tax).toBeNull();
    expect(t.not_published).toContain("/taxes/prices_include_taxes");
  });
});

describe("CSV converter rules", () => {
  it("derives ex-tax prices with the versioned rates when prices include taxes", () => {
    const r = convertRow(
      row({
        energy_price_single: "0.121",
        power_price_p1: "0.1",
        power_price_p2: "0.05",
        power_price_unit: "EUR/kW/day",
        taxes_included: "true",
      }),
      2,
    );
    expect(r.errors).toEqual([]);
    const t = r.output as Out;
    const rates = getTaxRates(null)!;
    const div = (1 + rates.electricity_tax) * (1 + rates.vat);
    expect(t.taxes.derived).toBe(true);
    expect(t.taxes.rates_version).toBe("2026-06");
    expect(t.taxes.ex_tax?.energy_price_eur_kwh.p1).toBeCloseTo(0.121 / div, 6);
    expect(t.energy_price_eur_kwh.p1).toBe(0.121);
  });

  it("does not treat 'desde' prices or ranges as prices", () => {
    expect(parseNumber("desde 0.12").note).toBe("from_price");
    expect(parseNumber("0.10 - 0.12").note).toBe("range");
    const r = convertRow(row({ energy_price_single: "desde 0.12" }), 2);
    const t = r.output as Out;
    expect(t.energy_price_eur_kwh.p1).toBeNull();
    expect(t.price_notes[0]?.kind).toBe("from_price");
  });

  it("parses extras with their mode", () => {
    const w: string[] = [];
    const extras = parseExtras(
      "discount:10% on energy for 12 months|conditional:new contracts|free; service:App|included|free; ev:Charger|addon|1690 EUR; other:Wallet|only_certain_tariffs:Solar|not_published",
      w,
    );
    expect(extras.map((x) => x.mode)).toEqual([
      "conditional",
      "included",
      "optional_addon",
      "restricted_to_tariffs",
    ]);
    expect(extras[0]?.condition).toBe("new contracts");
    expect(extras[2]?.cost?.amount).toBe(1690);
    expect(extras[3]?.restricted_to_tariffs).toEqual(["Solar"]);
    expect(extras[3]?.cost?.text).toBe("not_published");
  });

  it("fills intro_offer from a discount with percentage and duration", () => {
    const r = convertRow(
      row({ extras: "discount:10% on energy for 12 months|conditional:new contracts|free" }),
      2,
    );
    const t = r.output as Out;
    expect(t.intro_offer).toEqual({
      months: 12,
      discount_percent: 10,
      energy_price_eur_kwh: null,
      applies_to: "energy",
      conditions: "new contracts",
    });
    expect(t.extras).toHaveLength(1);
  });

  it("maps bundle rows", () => {
    const r = convertRow(row({ pack: "electricity_gas", pack_base_tariff: "Base" }), 2);
    const t = r.output as Out;
    expect(t.bundle).toEqual({
      kind: "electricity_gas",
      base_tariff_name: "Base",
      price_note: null,
    });
    expect(t.tariff_id).toBe("example-tariff-electricity-gas");
  });

  it("parses quoted CSV fields", () => {
    const { rows } = parseCsv('a,b\n"x, y","he said ""hi"""\n');
    expect(rows[0]).toEqual({ a: "x, y", b: 'he said "hi"' });
  });

  it("uses eur_kw_no_period and flags the tariff unusual, appending to an existing reason", () => {
    const a = convertRow(
      row({
        power_price_p1: "0.142",
        power_price_unit: "EUR/kW (no time unit published)",
        unusual: "false",
      }),
      2,
    ).output as Out;
    expect(a.power_price.unit).toBe("eur_kw_no_period");
    expect(a.unusual).toBe(true);
    expect(a.unusual_reason).toBe("Power price published in EUR/kW without a time period");
    const b = convertRow(
      row({
        power_price_p1: "0.142",
        power_price_unit: "EUR/kW (no time unit published)",
        unusual: "true",
        unusual_reason: "EV-oriented tariff",
      }),
      2,
    ).output as Out;
    expect(b.unusual_reason).toBe(
      "EV-oriented tariff; Power price published in EUR/kW without a time period",
    );
  });

  it("keeps the conditional extra condition verbatim", () => {
    const w: string[] = [];
    const extras = parseExtras(
      "discount:5%|conditional:Domiciliación bancaria y factura-e|free",
      w,
    );
    expect(extras[0]?.mode).toBe("conditional");
    expect(extras[0]?.condition).toBe("Domiciliación bancaria y factura-e");
  });

  it("does not add the pack suffix when the name already says it is the pack", () => {
    const pack = convertRow(
      row({
        tariff_name: "Plan Ahora (Luz + Gas)",
        pack: "electricity_gas",
        pack_base_tariff: "Plan Ahora",
      }),
      2,
    );
    expect(pack.tariff_id).toBe("plan-ahora-luz-gas");
    const plain = convertRow(row({ tariff_name: "Plan Ahora Dual", pack: "electricity_gas" }), 2);
    expect(plain.tariff_id).toBe("plan-ahora-dual-electricity-gas");
  });

  it("keeps tariff ids unique per retailer, adding the pack suffix on collision", () => {
    const header = EXPECTED_COLUMNS.join(",");
    const line = (name: string, pack: string) =>
      EXPECTED_COLUMNS.map((c) =>
        c === "retailer_id"
          ? "example-energia"
          : c === "tariff_name"
            ? name
            : c === "pack"
              ? pack
              : c === "tariff_type"
                ? "fixed"
                : c === "checked_at"
                  ? "2026-12-16T10:00:00+01:00"
                  : "",
      ).join(",");
    const csv = [
      header,
      line("Plan Luz Gas", "none"),
      line("Plan Luz Gas", "electricity_gas"),
    ].join("\n");
    const r = convertCsv(csv);
    const ids = r.results.map((x) => x.tariff_id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(r.results.every((x) => x.ok)).toBe(true);
  });

  it("converted sample output has unique tariff ids per retailer", () => {
    const r = convertCsv(sample);
    const keys = r.results.filter((x) => x.ok).map((x) => x.retailer_id + "/" + x.tariff_id);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("status is unknown unless an optional status column says otherwise", () => {
    expect((convertRow(row({}), 2).output as Out).status).toBe("unknown");
    expect((convertRow(row({ status: "active" }), 2).output as Out).status).toBe("active");
    expect((convertRow(row({ status: "unknown" }), 2).output as Out).status).toBe("unknown");
    const withStatus = convertCsv(sample.trimEnd().split("\n")[0] + ",status\n");
    expect(withStatus.unexpected_columns).toEqual([]);
    expect(withStatus.missing_columns).toEqual([]);
  });
});
