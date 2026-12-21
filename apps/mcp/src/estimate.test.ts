import { describe, expect, it } from "vitest";

import {
  CURRENT_TAX_RATES_VERSION,
  getTaxRates,
} from "../../../packages/calculator/src/schema/tax-rates.js";
import { buildDataset, getDataset, type DataBundle } from "./dataset.js";
import {
  compareResults,
  evaluateTariff,
  territoryCoverage,
  territoryTaxes,
  type EstimateInput,
  type TariffLike,
} from "./estimate.js";
import { estimateAnnualCost } from "./tools.js";

const baseInput: EstimateInput = {
  power_p1_kw: 4.6,
  power_p2_kw: 4.6,
  energy_p1_kwh: 1000,
  energy_p2_kwh: 1000,
  energy_p3_kwh: 1500,
  surplus_kwh: 0,
  include_taxes: false,
  territory: "peninsula_balears",
};

function record(fields: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    retailer_id: "alpha",
    tariff_id: "t",
    name: "T",
    status: "active",
    pricing_type: "fixed",
    energy_periods: "single",
    energy_price_unit: "eur_kwh",
    unusual: false,
    power_pass_through: null,
    taxes: {
      prices_include_taxes: false,
      ex_tax: {
        energy_price_eur_kwh: { p1: 0.15, p2: null, p3: null },
        power_price: { unit: "eur_kw_day", p1: 0.1, p2: 0.05 },
      },
    },
    fees: [],
    not_published: [],
    lock_in: { permanence: false, duration_months: null },
    surplus_compensation: { offered: null, type: "not_published", price: null },
    url: "https://example.com/t",
    checked_at: "2026-12-16T10:00:00+01:00",
    ...fields,
  };
}

const touFields = {
  pricing_type: "time_of_use",
  energy_periods: "p1p2p3",
  taxes: {
    prices_include_taxes: false,
    ex_tax: {
      energy_price_eur_kwh: { p1: 0.2, p2: 0.15, p3: 0.1 },
      power_price: { unit: "eur_kw_year", p1: 36.5, p2: 18.25 },
    },
  },
};

function like(fields: Record<string, unknown> = {}, meta: Partial<TariffLike> = {}): TariffLike {
  const rec = record(fields);
  return {
    retailer_id: String(rec.retailer_id),
    tariff_id: String(rec.tariff_id),
    record: rec,
    source_url: "https://example.com/source",
    brand: null,
    pricing_type: (rec.pricing_type as string | null) ?? null,
    status: (rec.status as string | null) ?? null,
    unusual: typeof rec.unusual === "boolean" ? rec.unusual : null,
    ...meta,
  };
}

const peninsula = { service_area: null, electricity: { scope: ["P", "SB"] }, gas: null };

function run(
  fields: Record<string, unknown> = {},
  input: Partial<EstimateInput> = {},
  retailer: Record<string, unknown> = peninsula,
) {
  const merged = { ...baseInput, ...input };
  const taxes = territoryTaxes(merged.territory, Math.max(merged.power_p1_kw, merged.power_p2_kw));
  return evaluateTariff(like(fields), retailer, merged, taxes);
}

function ok(outcome: ReturnType<typeof run>) {
  if (!outcome.ok) throw new Error("expected comparable, got " + outcome.reason);
  return outcome.result;
}

function reason(outcome: ReturnType<typeof run>) {
  return outcome.ok ? "comparable" : outcome.reason;
}

describe("tax rates", () => {
  it("match the versioned tax table", () => {
    expect(CURRENT_TAX_RATES_VERSION).toBe("2026-06");
    const pen = getTaxRates("peninsula_balearics");
    expect(territoryTaxes("peninsula_balears", 4.6).indirect_tax_rate).toBe(pen?.vat);
    expect(territoryTaxes("peninsula_balears", 4.6).electricity_tax_rate).toBe(
      pen?.electricity_tax,
    );
    expect(territoryTaxes("canarias", 4.6).indirect_tax_rate).toBe(
      getTaxRates("canary_islands")?.vat,
    );
    expect(territoryTaxes("ceuta_melilla", 4.6).indirect_tax_rate).toBe(
      getTaxRates("melilla")?.vat,
    );
  });

  it("does not apply IGIC above 10 kW in canarias", () => {
    expect(territoryTaxes("canarias", 10).indirect_tax_rate).toBe(0);
    expect(territoryTaxes("canarias", 10.1).indirect_tax_rate).toBeNull();
  });
});

describe("annual cost math", () => {
  it("computes a fixed tariff: single price times total kWh, power and no fees", () => {
    const b = ok(run()).breakdown;
    // energy 3500 * 0.15 = 525; power (4.6*0.1 + 4.6*0.05) * 365 = 251.85
    expect(b.energy_eur).toBe(525);
    expect(b.power_eur).toBe(251.85);
    expect(b.mandatory_fees_eur).toBe(0);
    expect(b.surplus_credit_eur).toBe(0);
    expect(b.subtotal_ex_tax_eur).toBe(776.85);
    expect(b.iee_eur).toBeNull();
    expect(b.indirect_tax_eur).toBeNull();
    expect(b.total_annual_eur).toBe(776.85);
  });

  it("uses annual_kwh for fixed tariffs", () => {
    const b = ok(
      run(
        {},
        {
          annual_kwh: 3000,
          energy_p1_kwh: undefined,
          energy_p2_kwh: undefined,
          energy_p3_kwh: undefined,
        },
      ),
    ).breakdown;
    expect(b.energy_eur).toBe(450);
  });

  it("computes a time-of-use tariff per period and converts yearly power prices", () => {
    const b = ok(run(touFields)).breakdown;
    // energy 1000*0.2 + 1000*0.15 + 1500*0.1 = 500
    // power day: 36.5/365 = 0.1, 18.25/365 = 0.05 -> 251.85
    expect(b.energy_eur).toBe(500);
    expect(b.power_eur).toBe(251.85);
    expect(b.subtotal_ex_tax_eur).toBe(751.85);
  });

  it("adds mandatory fees times 12", () => {
    const b = ok(
      run({
        fees: [
          {
            name: "fixed fee",
            kind: "management_fee",
            amount: 0.1,
            unit: "eur_day",
            includes_taxes: false,
            optional: null,
            condition: null,
          },
        ],
      }),
    ).breakdown;
    expect(b.mandatory_fees_eur).toBe(36.5);
    expect(b.subtotal_ex_tax_eur).toBe(813.35);
  });

  it("applies IEE then VAT in peninsula_balears", () => {
    const b = ok(run({}, { include_taxes: true })).breakdown;
    const iee = 776.85 * 0.0511269632;
    expect(b.iee_eur).toBe(Math.round(iee * 100) / 100);
    expect(b.indirect_tax_eur).toBe(Math.round((776.85 + iee) * 0.21 * 100) / 100);
    expect(b.total_annual_eur).toBe(Math.round((776.85 + iee + (776.85 + iee) * 0.21) * 100) / 100);
  });

  it("applies IEE and IGIC 0 % in canarias up to 10 kW", () => {
    const b = ok(
      run(
        {},
        { include_taxes: true, territory: "canarias" },
        { electricity: { scope: ["GC"] }, gas: null },
      ),
    ).breakdown;
    expect(b.indirect_tax_eur).toBe(0);
    expect(b.total_annual_eur).toBe(Math.round(776.85 * 1.0511269632 * 100) / 100);
  });

  it("applies IEE and IPSI 1 % in ceuta_melilla", () => {
    const b = ok(
      run(
        {},
        { include_taxes: true, territory: "ceuta_melilla" },
        { electricity: { scope: ["N"] }, gas: null },
      ),
    ).breakdown;
    const iee = 776.85 * 0.0511269632;
    expect(b.indirect_tax_eur).toBe(Math.round((776.85 + iee) * 0.01 * 100) / 100);
  });

  it("leaves totals ex-tax in canarias above 10 kW even with include_taxes", () => {
    const b = ok(
      run(
        {},
        { include_taxes: true, territory: "canarias", power_p1_kw: 11, power_p2_kw: 11 },
        { electricity: { scope: ["TG"] }, gas: null },
      ),
    ).breakdown;
    expect(b.iee_eur).toBeNull();
    expect(b.total_annual_eur).toBe(b.subtotal_ex_tax_eur);
  });
});

describe("surplus compensation", () => {
  const fixedSurplus = (extra: Record<string, unknown> = {}) => ({
    surplus_compensation: {
      offered: true,
      type: "fixed",
      price: { value: 0.06, includes_taxes: false },
      cap: "energy_term",
      availability: null,
      ...extra,
    },
  });

  it("credits surplus at the fixed ex-tax price", () => {
    const r = ok(run(fixedSurplus(), { surplus_kwh: 1000 }));
    expect(r.breakdown.surplus_credit_eur).toBe(60);
    expect(r.breakdown.subtotal_ex_tax_eur).toBe(716.85);
  });

  it("caps the credit at the energy term", () => {
    const r = ok(run(fixedSurplus(), { surplus_kwh: 100000 }));
    expect(r.breakdown.surplus_credit_eur).toBe(525);
    expect(r.breakdown.subtotal_ex_tax_eur).toBe(251.85);
    expect(r.surplus_note).toMatch(/capped at the energy term/);
  });

  const NULL_TAX_NOTE = "Surplus price applied before taxes (tax wording not stated by retailer).";

  it("applies a fixed price with unstated tax wording before taxes", () => {
    const r = ok(
      run(fixedSurplus({ price: { value: 0.06, includes_taxes: null } }), { surplus_kwh: 1000 }),
    );
    expect(r.breakdown.surplus_credit_eur).toBe(60);
    expect(r.breakdown.subtotal_ex_tax_eur).toBe(716.85);
    expect(r.surplus_note).toBe(NULL_TAX_NOTE);
  });

  it("combines the unstated-tax note with the energy-term cap", () => {
    const r = ok(
      run(fixedSurplus({ price: { value: 0.06, includes_taxes: null } }), { surplus_kwh: 100000 }),
    );
    expect(r.breakdown.surplus_credit_eur).toBe(525);
    expect(r.surplus_note).toBe(NULL_TAX_NOTE + " Surplus credit capped at the energy term.");
  });

  it("combines the unstated-tax note with a free solar add-on", () => {
    const r = ok(
      run(
        {
          ...fixedSurplus({
            price: { value: 0.06, includes_taxes: null },
            availability: { mode: "addon" },
          }),
          extras: [{ name: "Solar add-on", cost: { amount: 0, text: "free" } }],
        },
        { surplus_kwh: 1000 },
      ),
    );
    expect(r.breakdown.surplus_credit_eur).toBe(60);
    expect(r.surplus_note).toBe("Includes optional free solar add-on. " + NULL_TAX_NOTE);
  });

  it("keeps a zero credit when the price is stated as tax-inclusive", () => {
    const r = ok(
      run(fixedSurplus({ price: { value: 0.06, includes_taxes: true } }), { surplus_kwh: 1000 }),
    );
    expect(r.breakdown.surplus_credit_eur).toBe(0);
    expect(r.surplus_note).toBe("Surplus price tax basis not stated as ex-tax; no credit applied.");
  });

  it("does not credit indexed, missing, addon or tax-inclusive surplus prices", () => {
    const cases: Record<string, unknown>[] = [
      fixedSurplus({ type: "indexed", price: null }),
      fixedSurplus({ offered: false, type: "none", price: null }),
      fixedSurplus({ type: "not_published", price: null }),
      fixedSurplus({ availability: { mode: "addon" } }),
      fixedSurplus({ price: { value: 0.06, includes_taxes: true } }),
    ];
    for (const c of cases) {
      const r = ok(run(c, { surplus_kwh: 1000 }));
      expect(r.breakdown.surplus_credit_eur).toBe(0);
      expect(r.surplus_note).toMatch(/no credit applied/);
    }
  });
});

describe("exclusion guardrails", () => {
  it("excludes discontinued, indexed, flat_fee, unknown pricing type and unusual tariffs", () => {
    expect(reason(run({ status: "discontinued" }))).toBe("discontinued");
    expect(reason(run({ pricing_type: "indexed" }))).toBe("indexed");
    expect(reason(run({ pricing_type: "flat_fee" }))).toBe("flat_fee");
    expect(reason(run({ pricing_type: null }))).toBe("unsupported_pricing_type");
    expect(reason(run({ unusual: true }))).toBe("unusual");
  });

  it("excludes own_bands, hourly and missing energy periods", () => {
    expect(reason(run({ ...touFields, energy_periods: "own_bands" }))).toBe(
      "unsupported_energy_periods",
    );
    expect(reason(run({ ...touFields, energy_periods: "hourly" }))).toBe(
      "unsupported_energy_periods",
    );
    expect(reason(run({ energy_periods: null }))).toBe("unsupported_energy_periods");
  });

  it("excludes time-of-use tariffs when only annual_kwh is given", () => {
    const onlyTotal = {
      annual_kwh: 3500,
      energy_p1_kwh: undefined,
      energy_p2_kwh: undefined,
      energy_p3_kwh: undefined,
    };
    expect(reason(run(touFields, onlyTotal))).toBe("requires_period_consumption");
    expect(reason(run({}, onlyTotal))).toBe("comparable");
  });

  it("excludes tariffs without stored ex-tax prices", () => {
    expect(reason(run({ taxes: { prices_include_taxes: null, ex_tax: null } }))).toBe(
      "missing_ex_tax_prices",
    );
  });

  it("excludes an ex-tax block whose values are all null", () => {
    const allNull = {
      prices_include_taxes: "selectable",
      ex_tax: {
        energy_price_eur_kwh: { p1: null, p2: null, p3: null },
        power_price: { unit: null, p1: null, p2: null },
      },
    };
    expect(reason(run({ taxes: allNull }))).toBe("missing_ex_tax_prices");
    expect(
      reason(run({ ...touFields, taxes: { ...touFields.taxes, ex_tax: allNull.ex_tax } })),
    ).toBe("missing_ex_tax_prices");
  });

  it("excludes missing period or power prices", () => {
    const missingP3 = {
      ...touFields,
      taxes: {
        ...touFields.taxes,
        ex_tax: {
          energy_price_eur_kwh: { p1: 0.2, p2: 0.15, p3: null },
          power_price: { unit: "eur_kw_day", p1: 0.1, p2: 0.05 },
        },
      },
    };
    expect(reason(run(missingP3))).toBe("missing_ex_tax_prices");
    const missingPower = {
      taxes: {
        prices_include_taxes: false,
        ex_tax: {
          energy_price_eur_kwh: { p1: 0.15, p2: null, p3: null },
          power_price: { unit: "eur_kw_day", p1: 0.1, p2: null },
        },
      },
    };
    expect(reason(run(missingPower))).toBe("missing_ex_tax_prices");
    const noPeriod = {
      taxes: {
        prices_include_taxes: false,
        ex_tax: {
          energy_price_eur_kwh: { p1: 0.15, p2: null, p3: null },
          power_price: { unit: "eur_kw_no_period", p1: 30, p2: 1 },
        },
      },
    };
    expect(reason(run(noPeriod))).toBe("missing_ex_tax_prices");
  });

  it("excludes required prices listed in not_published", () => {
    expect(reason(run({ not_published: ["/power_price/p2"] }))).toBe(
      "not_published_required_field",
    );
    expect(reason(run({ not_published: ["/energy_price_eur_kwh/p1"] }))).toBe(
      "not_published_required_field",
    );
  });

  it("excludes unknown mandatory fees and fees not published", () => {
    expect(reason(run({ fees: [], not_published: ["/fees"] }))).toBe("unknown_mandatory_fees");
    expect(
      reason(
        run({
          fees: [
            {
              name: "fixed fee",
              kind: "management_fee",
              amount: 4.9,
              unit: "eur_month",
              includes_taxes: null,
              optional: null,
              condition: null,
            },
          ],
        }),
      ),
    ).toBe("unknown_mandatory_fees");
  });

  it("excludes tariffs outside the requested territory", () => {
    expect(reason(run({}, { territory: "canarias" }))).toBe("outside_territory");
    expect(
      reason(run({}, { territory: "canarias" }, { electricity: { scope: ["N"] }, gas: null })),
    ).toBe("comparable");
    expect(
      reason(
        run(
          {},
          { territory: "canarias" },
          { service_area: ["Canarias"], electricity: { scope: ["GC"] }, gas: null },
        ),
      ),
    ).toBe("comparable");
    expect(
      reason(
        run(
          {},
          { territory: "peninsula_balears" },
          { service_area: ["Canarias"], electricity: { scope: ["GC"] }, gas: null },
        ),
      ),
    ).toBe("outside_territory");
  });

  it("excludes peninsular-only retailers for canarias when scope is in the electricity block", () => {
    const peninsular = { service_area: null, electricity: { scope: ["P", "SB"] }, gas: null };
    expect(reason(run({}, { territory: "canarias" }, peninsular))).toBe("outside_territory");
    expect(reason(run({}, { territory: "peninsula_balears" }, peninsular))).toBe("comparable");
    expect(
      reason(
        run(
          {},
          { territory: "canarias" },
          { service_area: null, electricity: { scope: ["N"] }, gas: null },
        ),
      ),
    ).toBe("comparable");
    // A gas-only retailer (electricity: null) has no electricity scope.
    expect(territoryCoverage({ electricity: null, gas: { status: "active" } }, "canarias")).toBe(
      "unclear",
    );
  });

  it("warns instead of excluding when territory coverage is unclear", () => {
    const r = ok(run({}, { territory: "canarias" }, { electricity: { scope: ["V"] }, gas: null }));
    expect(r.warnings.some((w) => w.includes("could not be determined"))).toBe(true);
  });
});

describe("territory coverage", () => {
  it("reads census scope codes", () => {
    expect(territoryCoverage({ electricity: { scope: ["P"] }, gas: null }, "canarias")).toBe("no");
    expect(
      territoryCoverage({ electricity: { scope: ["P"] }, gas: null }, "peninsula_balears"),
    ).toBe("yes");
    expect(
      territoryCoverage({ electricity: { scope: ["SB"] }, gas: null }, "peninsula_balears"),
    ).toBe("yes");
    expect(
      territoryCoverage({ electricity: { scope: ["P", "ML"] }, gas: null }, "ceuta_melilla"),
    ).toBe("yes");
    expect(
      territoryCoverage({ electricity: { scope: ["P", "SB"] }, gas: null }, "ceuta_melilla"),
    ).toBe("no");
    expect(territoryCoverage({ electricity: { scope: ["N"] }, gas: null }, "ceuta_melilla")).toBe(
      "yes",
    );
    expect(territoryCoverage({}, "canarias")).toBe("unclear");
  });

  it("reads scope from the electricity block of migrated retailers", () => {
    expect(territoryCoverage({ electricity: { scope: ["P"] }, gas: null }, "canarias")).toBe("no");
    expect(
      territoryCoverage({ electricity: { scope: ["P"] }, gas: null }, "peninsula_balears"),
    ).toBe("yes");
    expect(territoryCoverage({ electricity: { scope: ["GC"] }, gas: null }, "canarias")).toBe(
      "yes",
    );
    // Root-level scope is only used when the record has no electricity block.
    expect(territoryCoverage({ scope: ["P"] }, "canarias")).toBe("no");
    expect(territoryCoverage({ electricity: null, scope: ["P"] }, "canarias")).toBe("unclear");
  });

  it("reads clear service area statements before scope", () => {
    expect(
      territoryCoverage(
        {
          service_area: ["todo el territorio nacional excepto Ceuta y Melilla"],
          electricity: { scope: ["N"] },
          gas: null,
        },
        "ceuta_melilla",
      ),
    ).toBe("no");
    expect(
      territoryCoverage(
        {
          service_area: [
            "territorio nacional de España, menos en las Islas Canarias, Ceuta y Melilla",
          ],
          electricity: { scope: ["N"] },
          gas: null,
        },
        "canarias",
      ),
    ).toBe("no");
    expect(
      territoryCoverage(
        { service_area: ["territorio Peninsular"], electricity: { scope: ["N"] }, gas: null },
        "canarias",
      ),
    ).toBe("no");
    expect(
      territoryCoverage(
        { service_area: ["la Península Ibèrica i a les Illes Balears"] },
        "peninsula_balears",
      ),
    ).toBe("yes");
    expect(
      territoryCoverage(
        { service_area: ["somewhere"], electricity: { scope: ["P"] }, gas: null },
        "canarias",
      ),
    ).toBe("unclear");
  });
});

describe("estimate_annual_electricity_cost tool", () => {
  const COMMIT = "0123456789abcdef0123456789abcdef01234567";
  const tariff = (retailerId: string, tariffId: string, fields: Record<string, unknown> = {}) => ({
    file: retailerId + "/" + tariffId + ".json",
    record: record({ retailer_id: retailerId, tariff_id: tariffId, ...fields }),
  });
  const bundle: DataBundle = {
    source: { repo: "ModoValle/data", ref: "main", commit: COMMIT, commit_date: null },
    retailers: [
      {
        file: "alpha.json",
        record: { id: "alpha", name: "alpha", electricity: { scope: ["P"] }, gas: null },
      },
      {
        file: "beta.json",
        record: { id: "beta", name: "beta", electricity: { scope: ["N"] }, gas: null },
      },
    ],
    tariffs: [
      tariff("alpha", "cheap"),
      tariff("beta", "cheap"),
      tariff("alpha", "dear", {
        taxes: {
          ex_tax: {
            energy_price_eur_kwh: { p1: 0.2, p2: null, p3: null },
            power_price: { unit: "eur_kw_day", p1: 0.1, p2: 0.05 },
          },
        },
      }),
      tariff("alpha", "indexed", { pricing_type: "indexed" }),
      tariff("beta", "tou", touFields),
    ],
  };
  const ds = buildDataset(bundle);
  const args = {
    power_p1_kw: 4.6,
    energy_p1_kwh: 1000,
    energy_p2_kwh: 1000,
    energy_p3_kwh: 1500,
  };

  it("ranks comparable tariffs and reports exclusions", () => {
    const res = estimateAnnualCost(args, ds);
    expect(res.error).toBe(false);
    if (res.error) return;
    expect(res.inputs.power_p2_kw).toBe(4.6);
    expect(res.inputs.power_p2_kw_defaulted).toBe(true);
    expect(res.inputs.include_taxes).toBe(false);
    expect(res.candidates).toBe(5);
    expect(res.comparable_count).toBe(4);
    expect(res.excluded_count).toBe(1);
    expect(res.excluded_by_reason.indexed).toBe(1);
    expect(res.results.map((r) => r.retailer_id + "/" + r.tariff_id)).toEqual([
      "beta/tou",
      "alpha/cheap",
      "beta/cheap",
      "alpha/dear",
    ]);
  });

  it("excludes peninsular-only retailers for canarias using scope in the electricity block", () => {
    const res = estimateAnnualCost({ ...args, territory: "canarias" }, ds);
    if (res.error) throw new Error("unexpected error");
    // alpha has electricity.scope ["P"], so its cheap and dear tariffs are outside
    // Canarias; its indexed tariff is excluded as indexed. beta has
    // electricity.scope ["N"], and its indexed tariff stays excluded as indexed.
    expect(res.excluded_by_reason.outside_territory).toBe(2);
    expect(res.comparable_count).toBe(2);
    expect(res.results.map((r) => r.retailer_id + "/" + r.tariff_id).sort()).toEqual([
      "beta/cheap",
      "beta/tou",
    ]);
  });

  it("pages results and applies filters", () => {
    const page = estimateAnnualCost({ ...args, limit: 2, offset: 2 }, ds);
    if (page.error) throw new Error("unexpected error");
    expect(page.results.map((r) => r.retailer_id + "/" + r.tariff_id)).toEqual([
      "beta/cheap",
      "alpha/dear",
    ]);
    const beta = estimateAnnualCost({ ...args, retailer_id: "BETA" }, ds);
    if (beta.error) throw new Error("unexpected error");
    expect(beta.candidates).toBe(2);
    const tou = estimateAnnualCost({ ...args, pricing_type: "time_of_use" }, ds);
    if (tou.error) throw new Error("unexpected error");
    expect(tou.results.map((r) => r.tariff_id)).toEqual(["tou"]);
  });

  it("rejects missing, conflicting or zero consumption", () => {
    expect(estimateAnnualCost({ power_p1_kw: 4.6 }, ds).error).toBe(true);
    expect(estimateAnnualCost({ ...args, annual_kwh: 3000 }, ds).error).toBe(true);
    expect(
      estimateAnnualCost({ power_p1_kw: 4.6, energy_p1_kwh: 0, energy_p2_kwh: 0 }, ds).error,
    ).toBe(true);
  });

  it("runs on the real bundled dataset with finite totals", () => {
    const res = estimateAnnualCost({ ...args, include_taxes: true }, getDataset());
    if (res.error) throw new Error("unexpected error");
    expect(res.comparable_count).toBeGreaterThan(0);
    expect(res.comparable_count + res.excluded_count).toBe(res.candidates);
    for (const r of res.results) {
      expect(Number.isFinite(r.breakdown.total_annual_eur)).toBe(true);
      expect(r.breakdown.energy_eur).toBeGreaterThan(0);
    }
    expect([...res.results].sort(compareResults)).toEqual(res.results);
  });
});

describe("mandatory fees tax regime", () => {
  const withFee = {
    fees: [
      {
        name: "service fee",
        kind: "service_fee",
        amount: 5.78,
        unit: "eur_month",
        includes_taxes: false,
        optional: false,
        condition: null,
      },
    ],
  };

  it("keeps tariffs with mandatory fees comparable when include_taxes is false", () => {
    const b = ok(run(withFee)).breakdown;
    expect(b.mandatory_fees_eur).toBe(69.36);
    expect(b.subtotal_ex_tax_eur).toBe(846.21);
  });

  it("excludes tariffs with mandatory fees when taxes are applied", () => {
    expect(reason(run(withFee, { include_taxes: true }))).toBe("unknown_mandatory_fees_tax_regime");
    expect(
      reason(
        run(
          withFee,
          { include_taxes: true, territory: "canarias" },
          { electricity: { scope: ["GC"] }, gas: null },
        ),
      ),
    ).toBe("unknown_mandatory_fees_tax_regime");
    expect(
      reason(
        run(
          withFee,
          { include_taxes: true, territory: "ceuta_melilla" },
          { electricity: { scope: ["N"] }, gas: null },
        ),
      ),
    ).toBe("unknown_mandatory_fees_tax_regime");
  });

  it("keeps them comparable in canarias above 10 kW, where taxes are not applied", () => {
    const b = ok(
      run(
        withFee,
        { include_taxes: true, territory: "canarias", power_p1_kw: 11, power_p2_kw: 11 },
        { electricity: { scope: ["TG"] }, gas: null },
      ),
    ).breakdown;
    expect(b.mandatory_fees_eur).toBe(69.36);
    expect(b.iee_eur).toBeNull();
    expect(b.total_annual_eur).toBe(b.subtotal_ex_tax_eur);
  });

  it("keeps tariffs without mandatory fees comparable with taxes, IEE on the electricity base", () => {
    const b = ok(run({}, { include_taxes: true })).breakdown;
    expect(b.mandatory_fees_eur).toBe(0);
    const base = 525 + 251.85;
    expect(b.iee_eur).toBe(Math.round(base * 0.0511269632 * 100) / 100);
  });

  it("ignores fees marked optional when deciding the tax regime", () => {
    const optionalOnly = {
      fees: [{ ...withFee.fees[0], optional: true }],
    };
    expect(reason(run(optionalOnly, { include_taxes: true }))).toBe("comparable");
  });
});
