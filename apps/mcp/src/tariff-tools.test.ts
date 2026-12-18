import { describe, expect, it } from "vitest";

import { buildDataset, getDataset, type DataBundle } from "./dataset.js";
import { datasetInfo, getRetailer, getTariff, searchTariffs } from "./tools.js";

const COMMIT = "0123456789abcdef0123456789abcdef01234567";

function retailer(id: string) {
  return {
    file: `${id}.json`,
    record: { id, name: id, electricity: { status: "active" }, gas: null },
  };
}

function tariff(
  retailerId: string,
  tariffId: string,
  fields: Record<string, unknown> = {},
): { file: string; record: Record<string, unknown> } {
  return {
    file: `electricity/${retailerId}/${tariffId}.json`,
    record: {
      retailer_id: retailerId,
      tariff_id: tariffId,
      name: tariffId,
      status: "active",
      pricing_type: "fixed",
      unusual: false,
      energy_periods: "single",
      energy_price_eur_kwh: { p1: 0.12, p2: null, p3: null },
      energy_price_unit: "eur_kwh",
      power_price: { unit: "eur_kw_day", p1: 0.1, p2: 0.1 },
      taxes: { prices_include_taxes: "none" },
      url: "https://example.com/tarifa",
      not_published: [],
      evidence: [{ url: "https://example.com/tarifa", checked_at: "2026-12-16T10:00:00+01:00" }],
      checked_at: "2026-12-16T10:00:00+01:00",
      ...fields,
    },
  };
}

function bundle(tariffs: DataBundle["tariffs"]): DataBundle {
  return {
    source: {
      repo: "ModoValle/data",
      ref: "main",
      commit: COMMIT,
      commit_date: "2026-12-16T13:37:45Z",
    },
    retailers: [retailer("alpha"), retailer("beta"), retailer("gamma")],
    ...(tariffs === undefined ? {} : { tariffs }),
  };
}

const fixture = buildDataset(
  bundle([
    tariff("beta", "indexed-plan", { pricing_type: "indexed", unusual: true }),
    tariff("alpha", "tou", { pricing_type: "time_of_use", energy_periods: "p1p2p3" }),
    tariff("alpha", "basic"),
    tariff("alpha", "unpublished", { pricing_type: null, name: null, status: "unknown" }),
    tariff("beta", "flat", { pricing_type: "flat_fee", status: "discontinued" }),
  ]),
);

describe("search_electricity_tariffs", () => {
  it("lists tariffs sorted by retailer_id then tariff_id with compact items", () => {
    const res = searchTariffs({}, fixture);
    expect(res.total_matches).toBe(5);
    expect(res.limit).toBe(20);
    expect(res.offset).toBe(0);
    expect(res.results.map((r) => `${r.retailer_id}/${r.tariff_id}`)).toEqual([
      "alpha/basic",
      "alpha/tou",
      "alpha/unpublished",
      "beta/flat",
      "beta/indexed-plan",
    ]);
    expect(res.results[0]).toMatchObject({
      retailer_id: "alpha",
      tariff_id: "basic",
      name: "basic",
      pricing_type: "fixed",
      status: "active",
      unusual: false,
      source_url: `https://github.com/ModoValle/data/blob/${COMMIT}/tariffs/electricity/alpha/basic.json`,
      checked_at: "2026-12-16T10:00:00+01:00",
    });
    expect(res.results[0]).not.toHaveProperty("evidence");
  });

  it("filters by retailer_id, pricing_type, status and unusual", () => {
    expect(searchTariffs({ retailer_id: "ALPHA" }, fixture).total_matches).toBe(3);
    expect(
      searchTariffs({ pricing_type: "indexed" }, fixture).results.map((r) => r.tariff_id),
    ).toEqual(["indexed-plan"]);
    expect(searchTariffs({ status: "unknown" }, fixture).results.map((r) => r.tariff_id)).toEqual([
      "unpublished",
    ]);
    expect(searchTariffs({ unusual: true }, fixture).results.map((r) => r.tariff_id)).toEqual([
      "indexed-plan",
    ]);
    expect(
      searchTariffs({ retailer_id: "beta", unusual: false }, fixture).results.map(
        (r) => r.tariff_id,
      ),
    ).toEqual(["flat"]);
  });

  it("keeps unpublished pricing types null and excludes them from a pricing_type filter", () => {
    const all = searchTariffs({ retailer_id: "alpha" }, fixture).results;
    const unpublished = all.find((r) => r.tariff_id === "unpublished");
    expect(unpublished?.pricing_type).toBeNull();
    expect(unpublished?.name).toBeNull();
    expect(
      searchTariffs({ pricing_type: "fixed" }, fixture).results.map((r) => r.tariff_id),
    ).not.toContain("unpublished");
  });

  it("pages with limit and offset like search_retailers", () => {
    const page = searchTariffs({ limit: 2, offset: 2 }, fixture);
    expect(page.total_matches).toBe(5);
    expect(page.limit).toBe(2);
    expect(page.offset).toBe(2);
    expect(page.results.map((r) => r.tariff_id)).toEqual(["unpublished", "flat"]);
    expect(searchTariffs({ offset: 10 }, fixture).results).toEqual([]);
  });
});

describe("get_electricity_tariff", () => {
  it("returns the full record with evidence, checked_at and the source URL", () => {
    const res = getTariff({ retailer_id: "alpha", tariff_id: "tou" }, fixture);
    expect(res.found).toBe(true);
    if (!res.found) return;
    expect(res.tariff).toEqual(fixture.tariffs.find((t) => t.tariff_id === "tou")?.record);
    expect(res.evidence).toEqual([
      { url: "https://example.com/tarifa", checked_at: "2026-12-16T10:00:00+01:00" },
    ]);
    expect(res.checked_at).toBe("2026-12-16T10:00:00+01:00");
    expect(res.source_url).toBe(
      `https://github.com/ModoValle/data/blob/${COMMIT}/tariffs/electricity/alpha/tou.json`,
    );
  });

  it("reports an unknown tariff without inventing data", () => {
    const res = getTariff({ retailer_id: "alpha", tariff_id: "flat" }, fixture);
    expect(res.found).toBe(false);
    expect(res).not.toHaveProperty("tariff");
  });
});

describe("get_retailer tariffs", () => {
  it("lists the retailer's tariffs with id, name and pricing_type", () => {
    const res = getRetailer({ id: "alpha" }, fixture);
    expect(res.found).toBe(true);
    if (!res.found) return;
    expect(
      res.electricity_tariffs.map(({ tariff_id, name, brand, pricing_type, status }) => ({
        tariff_id,
        name,
        brand,
        pricing_type,
        status,
      })),
    ).toEqual([
      { tariff_id: "basic", name: "basic", brand: null, pricing_type: "fixed", status: "active" },
      {
        tariff_id: "tou",
        name: "tou",
        brand: null,
        pricing_type: "time_of_use",
        status: "active",
      },
      {
        tariff_id: "unpublished",
        name: null,
        brand: null,
        pricing_type: null,
        status: "unknown",
      },
    ]);
  });

  it("returns an empty list for a retailer without tariffs", () => {
    const res = getRetailer({ id: "gamma" }, fixture);
    expect(res.found && res.electricity_tariffs).toEqual([]);
  });
});

describe("dataset_info tariffs", () => {
  it("counts tariffs by pricing_type, keeping null as its own bucket", () => {
    const info = datasetInfo(fixture);
    expect(info.tariffs).toBe(5);
    expect(info.tariffs_by_pricing_type).toEqual({
      fixed: 1,
      time_of_use: 1,
      indexed: 1,
      flat_fee: 1,
      null: 1,
    });
  });

  it("treats a bundle without tariffs as empty", () => {
    const ds = buildDataset(bundle(undefined));
    expect(datasetInfo(ds).tariffs).toBe(0);
    expect(searchTariffs({}, ds).results).toEqual([]);
  });

  it("counts the real bundled tariffs", () => {
    const ds = getDataset();
    const info = datasetInfo(ds);
    const byType = info.tariffs_by_pricing_type;
    expect(Object.values(byType).reduce((a, b) => a + b, 0)).toBe(info.tariffs);
    expect(info.tariffs).toBe(ds.tariffs.length);
  });
});

describe("search_electricity_tariffs polish", () => {
  const ds = buildDataset({
    source: { repo: "ModoValle/data", ref: "main", commit: COMMIT, commit_date: null },
    retailers: [
      {
        file: "alpha.json",
        record: {
          id: "alpha",
          name: "alpha",
          electricity: { status: "active", scope: ["GC"] },
          gas: null,
          service_area: ["Canarias"],
        },
      },
      {
        file: "beta.json",
        record: {
          id: "beta",
          name: "beta",
          electricity: { status: "active", scope: ["P"] },
          gas: null,
          service_area: null,
        },
      },
    ],
    tariffs: [
      tariff("alpha", "locked", {
        taxes: {
          prices_include_taxes: "both",
          ex_tax: {
            energy_price_eur_kwh: { p1: 0.12, p2: null, p3: null },
            power_price: { unit: "eur_kw_year", p1: 36.5, p2: 18.25 },
          },
        },
        power_price: { unit: "eur_kw_year", p1: 36.5, p2: 18.25 },
        lock_in: { permanence: true, duration_months: 12 },
        surplus_compensation: {
          offered: true,
          type: "fixed",
          price: { value: 0.06, includes_taxes: false },
        },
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
      tariff("alpha", "free", {
        taxes: { prices_include_taxes: null, ex_tax: null },
        lock_in: { permanence: false, duration_months: null },
        surplus_compensation: { offered: false, type: "none", price: null },
        fees: [],
        not_published: ["/fees"],
      }),
      tariff("beta", "unknown", {
        lock_in: { permanence: null, duration_months: null },
        surplus_compensation: { offered: true, type: "indexed", price: null },
        fees: [],
      }),
    ],
  });
  const item = (id: string) => {
    const r = searchTariffs({}, ds).results.find((x) => x.tariff_id === id);
    if (!r) throw new Error("missing " + id);
    return r;
  };

  it("adds ex-tax fields and keeps the published prices", () => {
    const locked = item("locked");
    expect(locked.prices_include_taxes).toBe("both");
    expect(locked.prices_ex_tax).toBe(true);
    expect(locked.energy_price_eur_kwh).toEqual({ p1: 0.12, p2: null, p3: null });
    expect(locked.energy_price_eur_kwh_ex_tax).toEqual({ p1: 0.12, p2: null, p3: null });
    expect(locked.power_price).toEqual({ unit: "eur_kw_year", p1: 36.5, p2: 18.25 });
    expect(locked.power_price_eur_kw_day_ex_tax).toEqual({ p1: 0.1, p2: 0.05 });

    const free = item("free");
    expect(free.prices_ex_tax).toBe(false);
    expect(free.energy_price_eur_kwh_ex_tax).toBeNull();
    expect(free.power_price_eur_kw_day_ex_tax).toBeNull();
  });

  it("summarises mandatory fees, surplus compensation, permanence and service area", () => {
    const locked = item("locked");
    expect(locked.mandatory_fees_eur_month_ex_tax).toBe(3.041667);
    expect(locked.mandatory_fees_count).toBe(1);
    expect(locked.surplus_compensation).toEqual({
      offered: true,
      type: "fixed",
      price_eur_kwh: 0.06,
      price_includes_taxes: false,
    });
    expect(locked.permanence).toBe(true);
    expect(locked.permanence_months).toBe(12);
    expect(locked.service_area).toEqual({ service_area: ["Canarias"], scope: ["GC"] });

    const free = item("free");
    expect(free.mandatory_fees_eur_month_ex_tax).toBeNull();
    expect(free.mandatory_fees_count).toBeNull();
    expect(free.permanence).toBe(false);
    expect(free.permanence_months).toBeNull();

    const unknown = item("unknown");
    expect(unknown.mandatory_fees_eur_month_ex_tax).toBe(0);
    expect(unknown.surplus_compensation?.type).toBe("indexed");
    expect(unknown.permanence).toBeNull();
    expect(unknown.service_area).toEqual({ service_area: null, scope: ["P"] });
  });

  it("filters by permanence, leaving unknown permanence out of both values", () => {
    expect(searchTariffs({ permanence: true }, ds).results.map((r) => r.tariff_id)).toEqual([
      "locked",
    ]);
    expect(searchTariffs({ permanence: false }, ds).results.map((r) => r.tariff_id)).toEqual([
      "free",
    ]);
    expect(searchTariffs({ permanence: false }, ds).filters.permanence).toBe(false);
  });

  it("filters by surplus compensation and surplus type", () => {
    expect(
      searchTariffs({ has_surplus_compensation: true }, ds).results.map((r) => r.tariff_id),
    ).toEqual(["locked", "unknown"]);
    expect(
      searchTariffs({ has_surplus_compensation: false }, ds).results.map((r) => r.tariff_id),
    ).toEqual(["free"]);
    expect(searchTariffs({ surplus_type: "indexed" }, ds).results.map((r) => r.tariff_id)).toEqual([
      "unknown",
    ]);
    expect(searchTariffs({ surplus_type: "none" }, ds).results.map((r) => r.tariff_id)).toEqual([
      "free",
    ]);
    expect(searchTariffs({ surplus_type: "fixed", permanence: false }, ds).total_matches).toBe(0);
  });
});

describe("search_electricity_tariffs service area on migrated retailers", () => {
  const ds = buildDataset({
    source: { repo: "ModoValle/data", ref: "main", commit: COMMIT, commit_date: null },
    retailers: [
      {
        file: "iberdrola.json",
        record: {
          id: "iberdrola",
          name: "IBERDROLA CLIENTES, S.A.U.",
          service_area: null,
          electricity: { status: "active", scope: ["N"] },
          gas: null,
        },
      },
    ],
    tariffs: [tariff("iberdrola", "plan-estable")],
  });

  it("keeps service_area.scope from the electricity block", () => {
    const [first] = searchTariffs({ retailer_id: "iberdrola" }, ds).results;
    expect(first?.service_area).toEqual({ service_area: null, scope: ["N"] });
  });
});
