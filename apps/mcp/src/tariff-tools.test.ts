import { describe, expect, it } from "vitest";

import { buildDataset, getDataset, type DataBundle } from "./dataset.js";
import { datasetInfo, getRetailer, getTariff, searchTariffs } from "./tools.js";

const COMMIT = "0123456789abcdef0123456789abcdef01234567";

function retailer(id: string) {
  return { file: `${id}.json`, record: { id, name: id, status: "active" } };
}

function tariff(
  retailerId: string,
  tariffId: string,
  fields: Record<string, unknown> = {},
): { file: string; record: Record<string, unknown> } {
  return {
    file: `${retailerId}/${tariffId}.json`,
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

describe("search_tariffs", () => {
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
      source_url: `https://github.com/ModoValle/data/blob/${COMMIT}/tariffs/alpha/basic.json`,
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

describe("get_tariff", () => {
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
      `https://github.com/ModoValle/data/blob/${COMMIT}/tariffs/alpha/tou.json`,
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
    expect(res.tariffs).toEqual([
      { tariff_id: "basic", name: "basic", brand: null, pricing_type: "fixed" },
      { tariff_id: "tou", name: "tou", brand: null, pricing_type: "time_of_use" },
      { tariff_id: "unpublished", name: null, brand: null, pricing_type: null },
    ]);
  });

  it("returns an empty list for a retailer without tariffs", () => {
    const res = getRetailer({ id: "gamma" }, fixture);
    expect(res.found && res.tariffs).toEqual([]);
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
