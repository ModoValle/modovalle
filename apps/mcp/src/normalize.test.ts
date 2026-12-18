import { describe, expect, it } from "vitest";

import {
  energyPricesExTax,
  feeToEurMonth,
  hasExTaxPrices,
  hasSurplusCompensation,
  mandatoryFees,
  permanenceOf,
  powerPricesEurKwDayExTax,
  powerToEurKwDay,
  serviceAreaOf,
  surplusSummary,
} from "./normalize.js";

const energy = (p1: number | null, p2: number | null = null, p3: number | null = null) => ({
  p1,
  p2,
  p3,
});

function tariff(
  fields: Record<string, unknown> = {},
  exTax: Record<string, unknown> | null = null,
) {
  return {
    energy_price_eur_kwh: energy(0.15, 0.12, 0.1),
    energy_price_unit: "eur_kwh",
    power_price: { unit: "eur_kw_day", p1: 0.1, p2: 0.05 },
    power_pass_through: null,
    taxes: { prices_include_taxes: false, ex_tax: exTax },
    fees: [],
    not_published: [],
    lock_in: { permanence: null, duration_months: null },
    surplus_compensation: { offered: null, type: "not_published", price: null },
    ...fields,
  };
}

const exBlock = (unit: string | null, p1: number | null, p2: number | null) => ({
  energy_price_eur_kwh: energy(0.15, 0.12, 0.1),
  power_price: { unit, p1, p2 },
});

describe("ex-tax prices", () => {
  it("reports whether ex-tax prices are stored", () => {
    expect(hasExTaxPrices(tariff())).toBe(false);
    expect(hasExTaxPrices(tariff({}, exBlock("eur_kw_day", 0.1, 0.05)))).toBe(true);
    expect(hasExTaxPrices({ taxes: null })).toBe(false);
  });

  it("returns stored ex-tax energy prices, or null when not stored", () => {
    expect(energyPricesExTax(tariff({}, exBlock("eur_kw_day", 0.1, 0.05)))).toEqual(
      energy(0.15, 0.12, 0.1),
    );
    expect(energyPricesExTax(tariff())).toBeNull();
  });

  it("returns null ex-tax energy prices when the energy unit is not EUR/kWh", () => {
    expect(
      energyPricesExTax(tariff({ energy_price_unit: "unknown" }, exBlock("eur_kw_day", 0.1, 0.05))),
    ).toBeNull();
  });
});

describe("power price conversion to EUR/kW/day", () => {
  it("keeps EUR/kW/day as-is", () => {
    expect(powerToEurKwDay(0.076, "eur_kw_day")).toBe(0.076);
  });

  it("divides EUR/kW/year by 365 and rounds to 6 decimals", () => {
    expect(powerToEurKwDay(30.817416, "eur_kw_year")).toBe(0.084431);
    expect(powerToEurKwDay(36.5, "eur_kw_year")).toBe(0.1);
  });

  it("multiplies EUR/kW/month by 12/365", () => {
    expect(powerToEurKwDay(3.041667, "eur_kw_month")).toBe(0.1);
  });

  it("returns null for units that cannot be converted and for null values", () => {
    for (const unit of ["eur_kw_no_period", "unknown", null, undefined, "eur_kw"]) {
      expect(powerToEurKwDay(1, unit)).toBeNull();
    }
    expect(powerToEurKwDay(null, "eur_kw_day")).toBeNull();
  });

  it("normalises ex-tax power prices for every unit", () => {
    expect(powerPricesEurKwDayExTax(tariff({}, exBlock("eur_kw_day", 0.1, 0.05)))).toEqual({
      p1: 0.1,
      p2: 0.05,
    });
    expect(powerPricesEurKwDayExTax(tariff({}, exBlock("eur_kw_year", 36.5, 18.25)))).toEqual({
      p1: 0.1,
      p2: 0.05,
    });
    expect(powerPricesEurKwDayExTax(tariff({}, exBlock("eur_kw_month", 3.041667, null)))).toEqual({
      p1: 0.1,
      p2: null,
    });
    expect(powerPricesEurKwDayExTax(tariff({}, exBlock("eur_kw_no_period", 30, 1)))).toBeNull();
    expect(powerPricesEurKwDayExTax(tariff({}, exBlock("unknown", 30, 1)))).toBeNull();
    expect(powerPricesEurKwDayExTax(tariff({}, exBlock(null, null, null)))).toBeNull();
  });

  it("returns null when ex-tax prices are missing or power is passed through", () => {
    expect(powerPricesEurKwDayExTax(tariff())).toBeNull();
    expect(
      powerPricesEurKwDayExTax(
        tariff({ power_pass_through: true }, exBlock("eur_kw_day", null, null)),
      ),
    ).toBeNull();
  });

  it("uses the ex-tax block, not the published prices, when prices include taxes", () => {
    const t = tariff(
      {
        power_price: { unit: "eur_kw_day", p1: 0.076, p2: 0.002 },
        taxes: {
          prices_include_taxes: true,
          ex_tax: exBlock("eur_kw_day", 0.059755, 0.001572),
        },
      },
      null,
    );
    expect(powerPricesEurKwDayExTax(t)).toEqual({ p1: 0.059755, p2: 0.001572 });
  });
});

describe("mandatory fees", () => {
  const fee = (fields: Record<string, unknown> = {}) => ({
    name: "fixed fee",
    kind: "management_fee",
    amount: 4.9,
    unit: "eur_month",
    includes_taxes: false,
    optional: null,
    condition: null,
    ...fields,
  });

  it("converts fee units to EUR/month with 365 days per year", () => {
    expect(feeToEurMonth(4.9, "eur_month")).toBe(4.9);
    expect(feeToEurMonth(0.12, "eur_day")).toBeCloseTo(3.65, 10);
    expect(feeToEurMonth(60, "eur_year")).toBe(5);
    expect(feeToEurMonth(0.01, "eur_kwh")).toBeNull();
    expect(feeToEurMonth(1, "unknown")).toBeNull();
    expect(feeToEurMonth(null, "eur_month")).toBeNull();
  });

  it("returns 0 when the tariff lists no fees and fees are not marked not_published", () => {
    expect(mandatoryFees(tariff())).toEqual({
      eur_month_ex_tax: 0,
      count: 0,
      optional_count: 0,
    });
  });

  it("returns null when fees are not published", () => {
    expect(mandatoryFees(tariff({ not_published: ["/fees"] }))).toEqual({
      eur_month_ex_tax: null,
      count: null,
      optional_count: 0,
    });
  });

  it("sums mandatory monthly and daily fees ex-tax", () => {
    const r = mandatoryFees(
      tariff({ fees: [fee(), fee({ amount: 0.1, unit: "eur_day", optional: false })] }),
    );
    expect(r.eur_month_ex_tax).toBe(7.941667);
    expect(r.count).toBe(2);
  });

  it("excludes fees marked optional and counts them separately", () => {
    const r = mandatoryFees(tariff({ fees: [fee({ optional: true, amount: 3.45 })] }));
    expect(r).toEqual({ eur_month_ex_tax: 0, count: 0, optional_count: 1 });
  });

  it("returns null when a mandatory fee has an unknown amount, unit or tax basis, or includes taxes", () => {
    expect(mandatoryFees(tariff({ fees: [fee({ amount: null })] })).eur_month_ex_tax).toBeNull();
    expect(mandatoryFees(tariff({ fees: [fee({ unit: "unknown" })] })).eur_month_ex_tax).toBeNull();
    expect(
      mandatoryFees(tariff({ fees: [fee({ includes_taxes: null })] })).eur_month_ex_tax,
    ).toBeNull();
    expect(
      mandatoryFees(tariff({ fees: [fee({ includes_taxes: true })] })).eur_month_ex_tax,
    ).toBeNull();
    expect(mandatoryFees(tariff({ fees: [fee({ includes_taxes: null })] })).count).toBe(1);
  });
});

describe("permanence", () => {
  it("reads permanence and months from lock_in", () => {
    expect(permanenceOf(tariff({ lock_in: { permanence: true, duration_months: 12 } }))).toEqual({
      permanence: true,
      permanence_months: 12,
    });
    expect(permanenceOf(tariff({ lock_in: { permanence: false, duration_months: null } }))).toEqual(
      {
        permanence: false,
        permanence_months: null,
      },
    );
    expect(permanenceOf(tariff())).toEqual({ permanence: null, permanence_months: null });
    expect(permanenceOf({})).toEqual({ permanence: null, permanence_months: null });
  });
});

describe("surplus compensation", () => {
  it("summarises a fixed surplus price", () => {
    const t = tariff({
      surplus_compensation: {
        offered: true,
        type: "fixed",
        price: { value: 0.06, includes_taxes: false },
      },
    });
    expect(surplusSummary(t)).toEqual({
      offered: true,
      type: "fixed",
      price_eur_kwh: 0.06,
      price_includes_taxes: false,
    });
    expect(hasSurplusCompensation(t)).toBe(true);
  });

  it("has no price for indexed, none or not_published surplus", () => {
    for (const type of ["indexed", "none", "not_published"]) {
      const s = surplusSummary(
        tariff({ surplus_compensation: { offered: null, type, price: null } }),
      );
      expect(s?.price_eur_kwh).toBeNull();
    }
    expect(surplusSummary({})).toBeNull();
  });

  it("derives has_surplus_compensation from offered, then from type", () => {
    const s = (offered: boolean | null, type: string) =>
      hasSurplusCompensation(tariff({ surplus_compensation: { offered, type, price: null } }));
    expect(s(true, "not_published")).toBe(true);
    expect(s(false, "none")).toBe(false);
    expect(s(null, "none")).toBe(false);
    expect(s(null, "indexed")).toBe(true);
    expect(s(null, "not_published")).toBeNull();
  });
});

describe("service area", () => {
  it("returns the retailer service area and scope, or nulls", () => {
    expect(serviceAreaOf({ service_area: ["Canarias"], scope: ["GC"] })).toEqual({
      service_area: ["Canarias"],
      scope: ["GC"],
    });
    expect(serviceAreaOf({ service_area: null, scope: ["P"] })).toEqual({
      service_area: null,
      scope: ["P"],
    });
    expect(serviceAreaOf(undefined)).toEqual({ service_area: null, scope: null });
  });

  it("reads scope from the electricity block of migrated retailers", () => {
    expect(
      serviceAreaOf({
        service_area: null,
        electricity: { status: "active", scope: ["N"] },
        gas: null,
      }),
    ).toEqual({ service_area: null, scope: ["N"] });
    expect(
      serviceAreaOf({ service_area: ["Canarias"], electricity: { scope: ["GC"] }, gas: null }),
    ).toEqual({ service_area: ["Canarias"], scope: ["GC"] });
    // A gas-only retailer has no electricity scope, even if a root scope exists.
    expect(serviceAreaOf({ electricity: null, gas: { status: "active" }, scope: ["P"] })).toEqual({
      service_area: null,
      scope: null,
    });
  });
});
