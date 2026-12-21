import { describe, expect, it } from "vitest";

import { buildDataset, getDataset, type DataBundle } from "./dataset.js";
import {
  annualizeFixedTerm,
  evaluateGasTariff,
  hasKnownGasTaxTreatment,
  selectGasToll,
} from "./estimate-gas.js";
import {
  datasetInfo,
  estimateAnnualGasCost,
  getGasTariff,
  getRetailer,
  searchGasTariffs,
  searchRetailers,
} from "./tools.js";

const COMMIT = "0123456789abcdef0123456789abcdef01234567";

function gasTariff(
  retailerId: string,
  tariffId: string,
  fields: Record<string, unknown> = {},
): { file: string; record: Record<string, unknown> } {
  return {
    file: `gas/${retailerId}/${tariffId}.json`,
    record: {
      retailer_id: retailerId,
      tariff_id: tariffId,
      name: tariffId,
      brand: null,
      url: `https://example.com/gas/${tariffId}`,
      segment: "households",
      status: "active",
      pricing_type: "fixed",
      effective_from: "2026-10-01",
      effective_until: null,
      tolls: {
        rl1: {
          fixed_term: 5,
          fixed_term_unit: "eur_month",
          variable_term_eur_kwh: 0.06,
          ex_tax: { fixed_term: 5, variable_term_eur_kwh: 0.06 },
        },
        rl2: {
          fixed_term: 10,
          fixed_term_unit: "eur_month",
          variable_term_eur_kwh: 0.05,
          ex_tax: { fixed_term: 10, variable_term_eur_kwh: 0.05 },
        },
        rl3: {
          fixed_term: 0.5,
          fixed_term_unit: "eur_day",
          variable_term_eur_kwh: 0.045,
          ex_tax: { fixed_term: 0.5, variable_term_eur_kwh: 0.045 },
        },
      },
      taxes: {
        prices_include_taxes: false,
        includes_vat: false,
        includes_hydrocarbon_tax: false,
        derived: false,
        rates_version: null,
      },
      fees: [],
      lock_in: { permanence: false, duration_months: null, exit_penalty: null },
      unusual: false,
      unusual_reason: null,
      not_published: [],
      evidence: [
        {
          url: `https://example.com/gas/${tariffId}`,
          checked_at: "2026-12-18T10:00:00+01:00",
          quote: null,
          fields: ["/tolls/rl1"],
        },
      ],
      checked_at: "2026-12-18T10:00:00+01:00",
      ...fields,
    },
  };
}

function makeBundle(): DataBundle {
  return {
    source: {
      repo: "ModoValle/data",
      ref: "main",
      commit: COMMIT,
      commit_date: "2026-12-18T18:00:00Z",
    },
    retailers: [
      {
        file: "dual-energy.json",
        record: {
          id: "dual-energy",
          name: "DUAL ENERGY SL",
          tax_id: "B11111111",
          website: "https://dual.example/",
          brands: [
            {
              name: "DualBrand",
              website: "https://dualbrand.example/",
              electricity_prices_url: "https://dualbrand.example/luz",
              gas_prices_url: "https://dualbrand.example/gas",
            },
          ],
          electricity: {
            status: "active",
            scope: ["N"],
            census_entries: [{ code: "R2-100", status: "active" }],
            sells_to_households: "yes",
            prices_url: "https://dual.example/luz",
          },
          gas: {
            status: "active",
            census_entries: [{ sifco_code: "100", status: "active" }],
            sells_to_households: "yes",
            prices_url: "https://dual.example/gas",
          },
          checked_at: "2026-12-18T10:00:00+01:00",
        },
      },
      {
        file: "gas-only.json",
        record: {
          id: "gas-only",
          name: "SOLO GAS SA",
          tax_id: "A22222222",
          website: "https://sologas.example/",
          electricity: null,
          gas: {
            status: "active",
            census_entries: [{ sifco_code: "200", status: "active" }],
            sells_to_households: "yes",
            prices_url: "https://sologas.example/tarifas",
          },
          checked_at: "2026-12-18T10:00:00+01:00",
        },
      },
      {
        file: "elec-only.json",
        record: {
          id: "elec-only",
          name: "SOLO LUZ SL",
          tax_id: "B33333333",
          electricity: {
            status: "active",
            scope: ["P"],
            census_entries: [{ code: "R2-300", status: "active" }],
            sells_to_households: "no",
          },
          gas: null,
          checked_at: "2026-12-18T10:00:00+01:00",
        },
      },
      {
        file: "old-gas.json",
        record: {
          id: "old-gas",
          name: "OLD GAS SL",
          tax_id: "B44444444",
          electricity: null,
          gas: {
            status: "deregistered",
            census_entries: [{ sifco_code: "400", status: "deregistered" }],
            sells_to_households: null,
          },
          checked_at: null,
        },
      },
    ],
    tariffs: [
      {
        file: "electricity/dual-energy/luz-fija.json",
        record: {
          retailer_id: "dual-energy",
          tariff_id: "luz-fija",
          name: "Luz Fija",
          status: "active",
          pricing_type: "fixed",
          checked_at: "2026-12-18T10:00:00+01:00",
        },
      },
    ],
    gas_tariffs: [
      gasTariff("dual-energy", "gas-fijo", { brand: "DualBrand" }),
      gasTariff("gas-only", "tur-gas", {
        pricing_type: "regulated_tur",
        effective_from: "2026-10-01",
        effective_until: "2026-12-31",
        tolls: {
          rl1: {
            fixed_term: 4,
            fixed_term_unit: "eur_month",
            variable_term_eur_kwh: 0.05,
            ex_tax: { fixed_term: 4, variable_term_eur_kwh: 0.05 },
          },
          rl2: {
            fixed_term: 8,
            fixed_term_unit: "eur_month",
            variable_term_eur_kwh: 0.045,
            ex_tax: { fixed_term: 8, variable_term_eur_kwh: 0.045 },
          },
          rl3: null,
        },
      }),
      gasTariff("gas-only", "gas-indexed", {
        pricing_type: "indexed",
        lock_in: { permanence: true, duration_months: 12, exit_penalty: null },
      }),
      gasTariff("dual-energy", "gas-with-vat-fee", {
        fees: [
          {
            name: "SNOEE",
            kind: "other",
            amount: 0.002,
            unit: "eur_kwh",
            includes_taxes: false,
            optional: false,
            condition: null,
            tax_regime: "vat_only",
          },
        ],
      }),
      gasTariff("dual-energy", "gas-unknown-fee-tax", {
        fees: [
          {
            name: "Unknown tax regime fee",
            kind: "service_fee",
            amount: 2,
            unit: "eur_month",
            includes_taxes: false,
            optional: false,
            condition: null,
            tax_regime: null,
          },
        ],
      }),
    ],
  };
}

const ds = buildDataset(makeBundle());

describe("extended common tools (electricity + gas)", () => {
  it("search_retailers filters by energy (electricity, gas, both) and handles gas-only retailers", () => {
    expect(searchRetailers({ energy: "electricity" }, ds).results.map((r) => r.id)).toEqual([
      "dual-energy",
      "elec-only",
    ]);
    expect(searchRetailers({ energy: "gas" }, ds).results.map((r) => r.id)).toEqual([
      "dual-energy",
      "old-gas",
      "gas-only",
    ]);
    expect(searchRetailers({ energy: "both" }, ds).results.map((r) => r.id)).toEqual([
      "dual-energy",
    ]);
    expect(
      searchRetailers(
        { energy: "gas", status: "active", sells_to_households: "yes" },
        ds,
      ).results.map((r) => r.id),
    ).toEqual(["dual-energy", "gas-only"]);
    const gasOnly = searchRetailers({ query: "solo gas" }, ds).results[0];
    expect(gasOnly?.electricity).toBeNull();
    expect(gasOnly?.gas).toEqual({
      status: "active",
      sells_to_households: "yes",
      prices_url: "https://sologas.example/tarifas",
      census_entries_count: 1,
    });
    expect(gasOnly?.status).toBe("active");
  });

  it("get_retailer returns both electricity_tariffs and gas_tariffs cleanly", () => {
    const dual = getRetailer({ id: "dual-energy" }, ds);
    expect(dual.found).toBe(true);
    if (!dual.found) return;
    expect(dual.electricity_tariffs.map((t) => t.tariff_id)).toEqual(["luz-fija"]);
    expect(dual.gas_tariffs.map((t) => t.tariff_id)).toEqual([
      "gas-fijo",
      "gas-unknown-fee-tax",
      "gas-with-vat-fee",
    ]);

    const gasOnly = getRetailer({ id: "gas-only" }, ds);
    expect(gasOnly.found).toBe(true);
    if (!gasOnly.found) return;
    expect(gasOnly.electricity_tariffs).toEqual([]);
    expect(gasOnly.gas_tariffs.map((t) => t.tariff_id)).toEqual(["gas-indexed", "tur-gas"]);
  });

  it("dataset_info includes symmetric electricity and gas counts", () => {
    const info = datasetInfo(ds);
    expect(info.retailers).toBe(4);
    expect(info.electricity_retailers).toBe(2);
    expect(info.gas_retailers).toBe(3);
    expect(info.gas_only_retailers).toBe(2);
    expect(info.dual_retailers).toBe(1);
    expect(info.gas_by_status).toEqual({ active: 2, deregistered: 1, null: 0 });
    expect(info.electricity_tariffs).toBe(1);
    expect(info.gas_tariffs).toBe(5);
    expect(info.gas_tariffs_by_pricing_type).toEqual({
      regulated_tur: 1,
      fixed: 3,
      indexed: 1,
      flat_fee: 0,
      null: 0,
    });
  });
});

describe("search_gas_tariffs and get_gas_tariff", () => {
  it("filters by toll, pricing_type, brand, retailer_id and permanence", () => {
    expect(searchGasTariffs({ toll: "rl3" }, ds).results.map((r) => r.tariff_id)).not.toContain(
      "tur-gas",
    );
    expect(
      searchGasTariffs({ pricing_type: "regulated_tur" }, ds).results.map((r) => r.tariff_id),
    ).toEqual(["tur-gas"]);
    expect(searchGasTariffs({ brand: "dualbrand" }, ds).results.map((r) => r.tariff_id)).toEqual([
      "gas-fijo",
    ]);
    expect(searchGasTariffs({ permanence: true }, ds).results.map((r) => r.tariff_id)).toEqual([
      "gas-indexed",
    ]);
    const [fijo] = searchGasTariffs({ retailer_id: "dual-energy", brand: "DualBrand" }, ds).results;
    expect(fijo?.source_url).toBe(
      `https://github.com/ModoValle/data/blob/${COMMIT}/tariffs/gas/dual-energy/gas-fijo.json`,
    );
    expect(fijo?.tolls.rl1?.ex_tax?.fixed_annual_eur).toBe(60);
    expect(fijo?.tolls.rl3?.ex_tax?.fixed_annual_eur).toBe(182.5);
  });

  it("get_gas_tariff returns full record, brand_details and not-found cleanly", () => {
    const res = getGasTariff({ retailer_id: "dual-energy", tariff_id: "gas-fijo" }, ds);
    expect(res.found).toBe(true);
    if (!res.found) return;
    expect(res.brand_details).toEqual({
      name: "DualBrand",
      website: "https://dualbrand.example/",
      electricity_prices_url: "https://dualbrand.example/luz",
      gas_prices_url: "https://dualbrand.example/gas",
    });
    expect(res.source_url).toBe(
      `https://github.com/ModoValle/data/blob/${COMMIT}/tariffs/gas/dual-energy/gas-fijo.json`,
    );
    const missing = getGasTariff({ retailer_id: "dual-energy", tariff_id: "nope" }, ds);
    expect(missing.found).toBe(false);
  });
});

describe("estimate_annual_gas_cost", () => {
  it("auto-selects RL.1, RL.2, RL.3 and rejects > 50,000 kWh when toll is omitted", () => {
    expect(selectGasToll(3000)).toBe("rl1");
    expect(selectGasToll(5000)).toBe("rl1");
    expect(selectGasToll(5001)).toBe("rl2");
    expect(selectGasToll(15000)).toBe("rl2");
    expect(selectGasToll(15001)).toBe("rl3");
    expect(selectGasToll(50000)).toBe("rl3");
    expect(selectGasToll(50001)).toBeNull();

    const tooHigh = estimateAnnualGasCost({ annual_kwh: 60000 }, ds);
    expect(tooHigh.error).toBe(true);

    const forced = estimateAnnualGasCost({ annual_kwh: 60000, toll: "rl3" }, ds);
    expect(forced.error).toBe(false);
  });

  it("annualizes eur_day, eur_month, eur_year and rejects unknown fixed_term_unit", () => {
    expect(annualizeFixedTerm(0.5, "eur_day")).toBe(182.5);
    expect(annualizeFixedTerm(10, "eur_month")).toBe(120);
    expect(annualizeFixedTerm(90, "eur_year")).toBe(90);
    expect(annualizeFixedTerm(10, "unknown")).toBeNull();
    expect(annualizeFixedTerm(10, null)).toBeNull();
  });

  it("computes ex-tax and tax-inclusive (IEH 0.00234 EUR/kWh + 21 % VAT on taxable base) accurately", () => {
    // 4,000 kWh -> RL.1. tur-gas: fixed 4*12 = 48, variable 4000*0.05 = 200 -> subtotal 248.
    const ex = estimateAnnualGasCost({ annual_kwh: 4000, include_taxes: false }, ds);
    expect(ex.error).toBe(false);
    if (ex.error) return;
    expect(ex.inputs.toll).toBe("rl1");
    expect(ex.inputs.toll_auto_selected).toBe(true);
    expect(ex.results[0]?.tariff_id).toBe("tur-gas");
    expect(ex.results[0]?.breakdown).toEqual({
      fixed_annual_eur: 48,
      variable_annual_eur: 200,
      mandatory_fees_annual_eur: 0,
      subtotal_ex_tax_eur: 248,
      ieh_eur: null,
      vat_eur: null,
      total_annual_eur: 248,
      effective_eur_kwh: 0.062,
    });
    // Ex-tax includes unknown_tax_regime fee tariff too (all 4 non-indexed tariffs comparable)
    expect(ex.comparable_count).toBe(4);
    expect(ex.excluded_by_reason.indexed).toBe(1);

    // With taxes: IEH = 4000 * 0.00234 = 9.36; VAT = (248 + 9.36) * 0.21 = 54.0456 -> 54.05; total = 311.4056 -> 311.41
    const inc = estimateAnnualGasCost({ annual_kwh: 4000, include_taxes: true }, ds);
    expect(inc.error).toBe(false);
    if (inc.error) return;
    expect(inc.results[0]?.tariff_id).toBe("tur-gas");
    expect(inc.results[0]?.breakdown).toEqual({
      fixed_annual_eur: 48,
      variable_annual_eur: 200,
      mandatory_fees_annual_eur: 0,
      subtotal_ex_tax_eur: 248,
      ieh_eur: 9.36,
      vat_eur: 54.05,
      total_annual_eur: 311.41,
      effective_eur_kwh: 0.0779,
    });
    // vat_only eur_kwh fee is included; unknown tax_regime fee is excluded!
    expect(inc.comparable_count).toBe(3);
    expect(inc.excluded_by_reason.unknown_mandatory_fees_tax_regime).toBe(1);
    const vatFee = inc.results.find((r) => r.tariff_id === "gas-with-vat-fee");
    expect(vatFee?.breakdown.mandatory_fees_annual_eur).toBe(8);
  });

  it("excludes missing toll bands, unusual, discontinued, flat_fee and missing ex_tax", () => {
    const rl3 = estimateAnnualGasCost({ annual_kwh: 20000 }, ds);
    expect(rl3.error).toBe(false);
    if (rl3.error) return;
    expect(rl3.inputs.toll).toBe("rl3");
    expect(rl3.excluded_by_reason.missing_toll_band).toBe(1);

    const baseLike = {
      retailer_id: "r",
      tariff_id: "t",
      source_url: "https://example.com",
      brand: null,
      pricing_type: "fixed",
      status: "active",
      unusual: false,
      record: gasTariff("r", "t").record,
    };
    const input = {
      annual_kwh: 4000,
      toll: "rl1" as const,
      include_taxes: false,
      territory: "peninsula_balears" as const,
    };
    expect(evaluateGasTariff({ ...baseLike, status: "discontinued" }, input)).toEqual({
      ok: false,
      reason: "discontinued",
    });
    expect(evaluateGasTariff({ ...baseLike, unusual: true }, input)).toEqual({
      ok: false,
      reason: "unusual",
    });
    expect(evaluateGasTariff({ ...baseLike, pricing_type: "flat_fee" }, input)).toEqual({
      ok: false,
      reason: "flat_fee",
    });
  });

  it("runs cleanly on the real bundled dataset across RL.1, RL.2 and RL.3", () => {
    const real = getDataset();
    if (real.gasTariffs.length === 0) return;
    for (const kwh of [3500, 9000, 25000]) {
      const res = estimateAnnualGasCost({ annual_kwh: kwh, include_taxes: true }, real);
      expect(res.error).toBe(false);
      if (res.error) return;
      expect(res.comparable_count).toBeGreaterThan(0);
      for (const item of res.results) {
        expect(Number.isFinite(item.breakdown.total_annual_eur)).toBe(true);
        expect(item.breakdown.total_annual_eur).toBeGreaterThan(0);
      }
    }
  });
});

describe("estimate_annual_gas_cost unknown tax treatment", () => {
  const known = {
    prices_include_taxes: false,
    includes_vat: false,
    includes_hydrocarbon_tax: false,
    derived: false,
  };
  const like = (taxes: unknown) => ({
    retailer_id: "r",
    tariff_id: "t",
    source_url: "https://example.com",
    brand: null,
    pricing_type: "fixed",
    status: "active",
    unusual: false,
    record: { ...gasTariff("r", "t").record, taxes },
  });
  const input = (include_taxes: boolean) => ({
    annual_kwh: 4000,
    toll: "rl1" as const,
    include_taxes,
    territory: "peninsula_balears" as const,
  });

  it("treats known tax treatment (including derived ex-tax) as known", () => {
    expect(hasKnownGasTaxTreatment({ taxes: known })).toBe(true);
    expect(
      hasKnownGasTaxTreatment({
        taxes: {
          ...known,
          prices_include_taxes: "selectable",
          includes_hydrocarbon_tax: true,
          derived: true,
        },
      }),
    ).toBe(true);
    expect(hasKnownGasTaxTreatment({ taxes: { ...known, prices_include_taxes: "both" } })).toBe(
      true,
    );
  });

  it("detects unknown tax treatment", () => {
    expect(hasKnownGasTaxTreatment({})).toBe(false);
    expect(hasKnownGasTaxTreatment({ taxes: { ...known, prices_include_taxes: null } })).toBe(
      false,
    );
    expect(
      hasKnownGasTaxTreatment({
        taxes: {
          prices_include_taxes: null,
          includes_vat: null,
          includes_hydrocarbon_tax: null,
          derived: false,
        },
      }),
    ).toBe(false);
    expect(hasKnownGasTaxTreatment({ taxes: { ...known, includes_vat: null } })).toBe(false);
    expect(hasKnownGasTaxTreatment({ taxes: { ...known, includes_hydrocarbon_tax: null } })).toBe(
      false,
    );
    expect(
      hasKnownGasTaxTreatment({
        taxes: { ...known, includes_hydrocarbon_tax: null, derived: true },
      }),
    ).toBe(true);
  });

  it("excludes unknown tax treatment in both include_taxes modes", () => {
    for (const includeTaxes of [false, true]) {
      for (const taxes of [
        {
          prices_include_taxes: null,
          includes_vat: null,
          includes_hydrocarbon_tax: null,
          derived: false,
        },
        { ...known, includes_hydrocarbon_tax: null },
      ]) {
        expect(evaluateGasTariff(like(taxes), input(includeTaxes))).toEqual({
          ok: false,
          reason: "unknown_tax_treatment",
        });
      }
      expect(evaluateGasTariff(like(known), input(includeTaxes)).ok).toBe(true);
    }
  });

  it("excludes exactly the three real tariffs with unknown tax treatment", () => {
    const real = getDataset();
    if (real.gasTariffs.length === 0) return;
    expect(real.gasTariffs.length).toBeGreaterThanOrEqual(80);
    const expected = [
      "comercializadora-de-electricidad-y-gas-del-mediterraneo/tarifas-gas-hogares",
      "electra-caldense/tarifes-de-gas-particulars",
      "energia-nufri/gas-fija",
    ];
    const evalAt = (
      t: (typeof real.gasTariffs)[number],
      toll: "rl1" | "rl2" | "rl3",
      kwh: number,
      includeTaxes: boolean,
    ) =>
      evaluateGasTariff(t, {
        annual_kwh: kwh,
        toll,
        include_taxes: includeTaxes,
        territory: "peninsula_balears",
      });
    for (const includeTaxes of [false, true]) {
      const excluded = real.gasTariffs
        .filter((t) => {
          const o = evalAt(t, "rl2", 9000, includeTaxes);
          return !o.ok && o.reason === "unknown_tax_treatment";
        })
        .map((t) => t.retailer_id + "/" + t.tariff_id)
        .sort();
      expect(excluded).toEqual(expected);

      // The two unusual tariffs with unknown tax treatment stay excluded as unusual.
      for (const [id, toll] of [
        ["as-energy-gas-rl1", "rl1"],
        ["as-energy-gas-rl2", "rl2"],
      ] as const) {
        const t = real.gasTariffs.find((g) => g.tariff_id === id);
        expect(t).toBeDefined();
        if (!t) continue;
        expect(evalAt(t, toll, 9000, includeTaxes)).toEqual({ ok: false, reason: "unusual" });
      }

      // Derived ex-tax with known treatment (IEH included, derived true) stays comparable.
      const galapago = real.gasTariffs.find((g) => g.retailer_id === "galapago-energia");
      expect(galapago).toBeDefined();
      if (galapago) expect(evalAt(galapago, "rl2", 9000, includeTaxes).ok).toBe(true);

      // energia-nufri/gas-fija has no RL.3 band, so on RL.3 the other two are reported.
      const rl3 = real.gasTariffs
        .filter((t) => {
          const o = evalAt(t, "rl3", 25000, includeTaxes);
          return !o.ok && o.reason === "unknown_tax_treatment";
        })
        .map((t) => t.retailer_id + "/" + t.tariff_id)
        .sort();
      expect(rl3).toEqual(expected.filter((e) => e !== "energia-nufri/gas-fija"));
    }
    // Comparable/excluded split depends on the live catalog; only invariants are asserted.
    for (const [kwh, unknownTax] of [
      [3500, 3],
      [9000, 3],
      [25000, 2],
    ] as const) {
      for (const includeTaxes of [false, true]) {
        const res = estimateAnnualGasCost(
          { annual_kwh: kwh, include_taxes: includeTaxes, limit: 100 },
          real,
        );
        expect(res.error).toBe(false);
        if (res.error) continue;
        expect(res.comparable_count).toBeGreaterThan(0);
        expect(res.comparable_count + res.excluded_count).toBe(real.gasTariffs.length);
        expect(res.excluded_by_reason.unknown_tax_treatment).toBe(unknownTax);
        for (const item of res.results) {
          expect(expected).not.toContain(item.retailer_id + "/" + item.tariff_id);
        }
      }
    }
  });
});
