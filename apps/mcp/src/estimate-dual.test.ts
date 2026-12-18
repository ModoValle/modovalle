import { describe, expect, it } from "vitest";

import { DUAL_BUNDLE_WARNING } from "./bundle.js";
import { buildDataset, getDataset, type DataBundle } from "./dataset.js";
import { estimateAnnualDualCost } from "./estimate-dual.js";
import { estimateAnnualCost, estimateAnnualGasCost } from "./tools.js";

const COMMIT = "0123456789abcdef0123456789abcdef01234567";

function elecTariff(
  retailerId: string,
  tariffId: string,
  p1Energy: number,
  p1Power: number,
  fields: Record<string, unknown> = {},
) {
  return {
    file: `electricity/${retailerId}/${tariffId}.json`,
    record: {
      retailer_id: retailerId,
      tariff_id: tariffId,
      name: tariffId,
      brand: null,
      url: `https://example.com/elec/${tariffId}`,
      status: "active",
      pricing_type: "fixed",
      energy_periods: "single",
      energy_price_eur_kwh: { p1: p1Energy, p2: null, p3: null },
      power_price: { p1: p1Power, p2: p1Power, unit: "eur_kw_day" },
      taxes: {
        prices_include_taxes: false,
        ex_tax: {
          energy_price_eur_kwh: { p1: p1Energy, p2: null, p3: null },
          power_price: { p1: p1Power, p2: p1Power, unit: "eur_kw_day" },
        },
      },
      fees: [],
      lock_in: { permanence: false, duration_months: null, exit_penalty: null },
      bundle: null,
      unusual: false,
      not_published: [],
      checked_at: "2026-12-18T10:00:00+01:00",
      ...fields,
    },
  };
}

function gasTariff(
  retailerId: string,
  tariffId: string,
  fixedMonth: number,
  variableKwh: number,
  fields: Record<string, unknown> = {},
) {
  return {
    file: `gas/${retailerId}/${tariffId}.json`,
    record: {
      retailer_id: retailerId,
      tariff_id: tariffId,
      name: tariffId,
      brand: null,
      url: `https://example.com/gas/${tariffId}`,
      status: "active",
      pricing_type: "fixed",
      effective_from: "2026-10-01",
      effective_until: null,
      tolls: {
        rl1: {
          fixed_term: fixedMonth,
          fixed_term_unit: "eur_month",
          variable_term_eur_kwh: variableKwh,
          ex_tax: { fixed_term: fixedMonth, variable_term_eur_kwh: variableKwh },
        },
        rl2: {
          fixed_term: fixedMonth * 2,
          fixed_term_unit: "eur_month",
          variable_term_eur_kwh: variableKwh,
          ex_tax: { fixed_term: fixedMonth * 2, variable_term_eur_kwh: variableKwh },
        },
        rl3: null,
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
      bundle: null,
      unusual: false,
      not_published: [],
      checked_at: "2026-12-18T10:00:00+01:00",
      ...fields,
    },
  };
}

function makeFixture(): DataBundle {
  return {
    source: {
      repo: "ModoValle/data",
      ref: "main",
      commit: COMMIT,
      commit_date: "2026-12-18T18:00:00Z",
    },
    retailers: [
      {
        file: "alpha.json",
        record: {
          id: "alpha",
          name: "ALPHA ENERGIA SL",
          electricity: { status: "active", scope: ["N"], sells_to_households: "yes" },
          gas: null,
        },
      },
      {
        file: "beta.json",
        record: {
          id: "beta",
          name: "BETA GAS SA",
          electricity: null,
          gas: { status: "active", sells_to_households: "yes" },
        },
      },
      {
        file: "gamma.json",
        record: {
          id: "gamma",
          name: "GAMMA DUAL SL",
          electricity: { status: "active", scope: ["N"], sells_to_households: "yes" },
          gas: { status: "active", sells_to_households: "yes" },
        },
      },
      {
        file: "delta.json",
        record: {
          id: "delta",
          name: "DELTA DUAL SL",
          electricity: { status: "active", scope: ["N"], sells_to_households: "yes" },
          gas: { status: "active", sells_to_households: "yes" },
        },
      },
    ],
    tariffs: [
      // Standalone cheapest electricity (alpha): 3500*0.10 + (4.6*0.05*2)*365 = 350 + 167.9 = 517.90
      elecTariff("alpha", "elec-cheap", 0.1, 0.05),
      // Gamma standalone electricity: 3500*0.12 + 167.9 = 587.90
      elecTariff("gamma", "elec-std", 0.12, 0.05, { brand: "GammaBrand" }),
      // Gamma dual bundle electricity (cheaper than alpha standalone!): 3500*0.09 + 167.9 = 482.90
      elecTariff("gamma", "elec-dual", 0.09, 0.05, {
        brand: "GammaBrand",
        bundle: {
          kind: "electricity_gas",
          base_tariff_name: "elec-std",
          price_note: "Lower electricity price when contracted with Gamma gas.",
        },
      }),
      // Delta standalone electricity with permanence: 3500*0.15 + 167.9 = 692.90
      elecTariff("delta", "elec-perm", 0.15, 0.05, {
        lock_in: { permanence: true, duration_months: 12, exit_penalty: null },
      }),
    ],
    gas_tariffs: [
      // Standalone cheapest gas (beta): 4*12 + 5000*0.05 = 298.00
      gasTariff("beta", "gas-tur", 4, 0.05, { pricing_type: "regulated_tur" }),
      // Gamma standalone gas: 5*12 + 5000*0.06 = 360.00
      gasTariff("gamma", "gas-std", 5, 0.06, { brand: "GammaBrand" }),
      // Gamma dual bundle gas (cheaper than beta standalone!): 3*12 + 5000*0.045 = 261.00
      gasTariff("gamma", "gas-dual", 3, 0.045, {
        brand: "GammaBrand",
        bundle: {
          kind: "electricity_gas",
          base_tariff_name: "gas-std",
          price_note: "Dual discount for Gamma electricity customers.",
        },
      }),
      // Delta standalone gas with permanence: 6*12 + 5000*0.07 = 422.00
      gasTariff("delta", "gas-perm", 6, 0.07, {
        lock_in: { permanence: true, duration_months: 12, exit_penalty: null },
      }),
    ],
  };
}

const ds = buildDataset(makeFixture());

describe("individual estimators expose bundle and dual-bundle warning", () => {
  it("exposes bundle and appends warning on electricity_gas tariffs", () => {
    const elec = estimateAnnualCost({ power_p1_kw: 4.6, annual_kwh: 3500 }, ds);
    expect(elec.error).toBe(false);
    if (elec.error) return;
    const dualElec = elec.results.find((r) => r.tariff_id === "elec-dual");
    const stdElec = elec.results.find((r) => r.tariff_id === "elec-cheap");
    expect(dualElec?.bundle).toEqual({
      kind: "electricity_gas",
      base_tariff_name: "elec-std",
      price_note: "Lower electricity price when contracted with Gamma gas.",
    });
    expect(dualElec?.warnings).toContain(DUAL_BUNDLE_WARNING);
    expect(stdElec?.bundle).toBeNull();
    expect(stdElec?.warnings).not.toContain(DUAL_BUNDLE_WARNING);

    const gas = estimateAnnualGasCost({ annual_kwh: 5000 }, ds);
    expect(gas.error).toBe(false);
    if (gas.error) return;
    const dualGas = gas.results.find((r) => r.tariff_id === "gas-dual");
    const stdGas = gas.results.find((r) => r.tariff_id === "gas-tur");
    expect(dualGas?.bundle?.kind).toBe("electricity_gas");
    expect(dualGas?.warnings).toContain(DUAL_BUNDLE_WARNING);
    expect(stdGas?.bundle).toBeNull();
    expect(stdGas?.warnings).not.toContain(DUAL_BUNDLE_WARNING);
  });
});

describe("estimate_annual_dual_cost", () => {
  it("excludes dual bundles from best_separate and unlocks them in same_retailer_rankings", () => {
    const res = estimateAnnualDualCost(
      { power_p1_kw: 4.6, annual_electricity_kwh: 3500, annual_gas_kwh: 5000 },
      ds,
    );
    expect(res.error).toBe(false);
    if (res.error) return;

    // best_separate must pick standalone alpha (517.90) + beta (298.00) = 815.90, NOT gamma dual bundles.
    expect(res.best_separate).not.toBeNull();
    expect(res.best_separate?.electricity.retailer_id).toBe("alpha");
    expect(res.best_separate?.electricity.tariff_id).toBe("elec-cheap");
    expect(res.best_separate?.gas.retailer_id).toBe("beta");
    expect(res.best_separate?.gas.tariff_id).toBe("gas-tur");
    expect(res.best_separate?.total_annual_eur).toBe(815.9);
    expect(res.best_separate?.same_retailer).toBe(false);

    // same_retailer_rankings unlocks gamma's dual bundle: 482.90 + 261.00 = 743.90 (delta -72.00)
    expect(res.comparable_same_retailer_count).toBe(2);
    expect(res.same_retailer_rankings.map((r) => r.retailer_id)).toEqual(["gamma", "delta"]);

    const [gamma, delta] = res.same_retailer_rankings;
    expect(gamma?.retailer_name).toBe("GAMMA DUAL SL");
    expect(gamma?.total_annual_eur).toBe(743.9);
    expect(gamma?.delta_vs_best_separate_eur).toBe(-72);
    expect(gamma?.uses_dual_bundle).toBe(true);
    expect(gamma?.electricity.tariff_id).toBe("elec-dual");
    expect(gamma?.gas.tariff_id).toBe("gas-dual");
    expect(gamma?.electricity.bundle?.kind).toBe("electricity_gas");
    expect(gamma?.gas.bundle?.kind).toBe("electricity_gas");
    expect(gamma?.warnings).toContain(DUAL_BUNDLE_WARNING);
    expect(gamma?.warnings).toContain("Lower electricity price when contracted with Gamma gas.");
    expect(gamma?.warnings).toContain("Dual discount for Gamma electricity customers.");
    // Deduped warning (only once even though both legs carry it)
    expect(gamma?.warnings.filter((w) => w === DUAL_BUNDLE_WARNING)).toHaveLength(1);

    expect(delta?.uses_dual_bundle).toBe(false);
    expect(delta?.total_annual_eur).toBe(1114.9);
    expect(delta?.delta_vs_best_separate_eur).toBe(299);
  });

  it("supports include_taxes: true with consistent electricity (IEE+VAT) and gas (IEH+VAT) totals", () => {
    const ex = estimateAnnualDualCost(
      {
        power_p1_kw: 4.6,
        annual_electricity_kwh: 3500,
        annual_gas_kwh: 5000,
        include_taxes: false,
      },
      ds,
    );
    const inc = estimateAnnualDualCost(
      { power_p1_kw: 4.6, annual_electricity_kwh: 3500, annual_gas_kwh: 5000, include_taxes: true },
      ds,
    );
    expect(ex.error || inc.error).toBe(false);
    if (ex.error || inc.error) return;
    expect(inc.best_separate!.total_annual_eur).toBeGreaterThan(ex.best_separate!.total_annual_eur);
    expect(inc.best_separate!.electricity.breakdown.iee_eur).not.toBeNull();
    expect(inc.best_separate!.electricity.breakdown.indirect_tax_eur).not.toBeNull();
    expect(inc.best_separate!.gas.breakdown.ieh_eur).toBe(11.7); // 5000 * 0.00234
    expect(inc.best_separate!.gas.breakdown.vat_eur).not.toBeNull();
  });

  it("applies retailer_id, brand and permanence filters", () => {
    const byRetailer = estimateAnnualDualCost(
      {
        power_p1_kw: 4.6,
        annual_electricity_kwh: 3500,
        annual_gas_kwh: 5000,
        retailer_id: "gamma",
      },
      ds,
    );
    expect(byRetailer.error).toBe(false);
    if (!byRetailer.error) {
      expect(byRetailer.best_separate?.same_retailer).toBe(true);
      expect(byRetailer.best_separate?.electricity.tariff_id).toBe("elec-std");
      expect(byRetailer.best_separate?.gas.tariff_id).toBe("gas-std");
      expect(byRetailer.same_retailer_rankings.map((r) => r.retailer_id)).toEqual(["gamma"]);
    }

    const byBrand = estimateAnnualDualCost(
      { power_p1_kw: 4.6, annual_electricity_kwh: 3500, annual_gas_kwh: 5000, brand: "gammabrand" },
      ds,
    );
    expect(byBrand.error).toBe(false);
    if (!byBrand.error) {
      expect(byBrand.same_retailer_rankings.map((r) => r.retailer_id)).toEqual(["gamma"]);
    }

    const noPerm = estimateAnnualDualCost(
      { power_p1_kw: 4.6, annual_electricity_kwh: 3500, annual_gas_kwh: 5000, permanence: false },
      ds,
    );
    expect(noPerm.error).toBe(false);
    if (!noPerm.error) {
      expect(noPerm.same_retailer_rankings.map((r) => r.retailer_id)).toEqual(["gamma"]);
    }

    const withPerm = estimateAnnualDualCost(
      { power_p1_kw: 4.6, annual_electricity_kwh: 3500, annual_gas_kwh: 5000, permanence: true },
      ds,
    );
    expect(withPerm.error).toBe(false);
    if (!withPerm.error) {
      expect(withPerm.same_retailer_rankings.map((r) => r.retailer_id)).toEqual(["delta"]);
    }
  });

  it("validates period split mismatch and >50,000 kWh gas without gas_toll", () => {
    const mismatch = estimateAnnualDualCost(
      {
        power_p1_kw: 4.6,
        annual_electricity_kwh: 3500,
        p1_kwh: 1000,
        p2_kwh: 1000,
        p3_kwh: 500,
        annual_gas_kwh: 5000,
      },
      ds,
    );
    expect(mismatch.error).toBe(true);

    const tooHighGas = estimateAnnualDualCost(
      { power_p1_kw: 4.6, annual_electricity_kwh: 3500, annual_gas_kwh: 60000 },
      ds,
    );
    expect(tooHighGas.error).toBe(true);
  });

  it("runs cleanly on the real bundled ModoValle/data dataset and handles real dual bundles", () => {
    const real = getDataset();
    if (real.gasTariffs.length === 0 || real.tariffs.length === 0) return;

    const res = estimateAnnualDualCost(
      {
        power_p1_kw: 4.6,
        annual_electricity_kwh: 3500,
        annual_gas_kwh: 5000,
        include_taxes: true,
        limit: 50,
      },
      real,
    );
    expect(res.error).toBe(false);
    if (res.error) return;

    expect(res.best_separate).not.toBeNull();
    expect(res.best_separate?.electricity.bundle?.kind).not.toBe("electricity_gas");
    expect(res.best_separate?.gas.bundle?.kind).not.toBe("electricity_gas");
    expect(res.comparable_same_retailer_count).toBeGreaterThan(0);

    // Real dual-bundle gas variants (Endesa and Love Energy) appear in individual gas estimator with warning
    const realGas = estimateAnnualGasCost(
      { annual_kwh: 5000, include_taxes: true, limit: 100 },
      real,
    );
    expect(realGas.error).toBe(false);
    if (!realGas.error) {
      for (const id of ["tarifa-one-gas-clientes", "duo-gas-love"]) {
        const item = realGas.results.find((r) => r.tariff_id === id);
        expect(item).toBeDefined();
        expect(item?.bundle?.kind).toBe("electricity_gas");
        expect(item?.warnings).toContain(DUAL_BUNDLE_WARNING);
      }
    }

    // Love Energy: best_separate (filtered to love-energy) excludes duo-gas-love,
    // while same_retailer_rankings unlocks duo-gas-love as the cheaper dual bundle.
    const loveOnly = estimateAnnualDualCost(
      {
        power_p1_kw: 4.6,
        annual_electricity_kwh: 3500,
        p1_kwh: 1000,
        p2_kwh: 1000,
        p3_kwh: 1500,
        annual_gas_kwh: 5000,
        include_taxes: true,
        retailer_id: "love-energy",
      },
      real,
    );
    expect(loveOnly.error).toBe(false);
    if (!loveOnly.error) {
      expect(loveOnly.best_separate?.gas.tariff_id).toBe("gas-love");
      expect(loveOnly.same_retailer_rankings[0]?.gas.tariff_id).toBe("duo-gas-love");
      expect(loveOnly.same_retailer_rankings[0]?.uses_dual_bundle).toBe(true);
      expect(loveOnly.same_retailer_rankings[0]!.delta_vs_best_separate_eur!).toBeLessThan(0);
    }
  });
});
