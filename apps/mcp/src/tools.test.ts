import { describe, expect, it } from "vitest";

import { buildDataset, getDataset, type DataBundle } from "./dataset.js";
import { DEFAULT_LIMIT, datasetInfo, getRetailer, searchRetailers } from "./tools.js";

const COMMIT = "0123456789abcdef0123456789abcdef01234567";

function bundle(): DataBundle {
  return {
    source: {
      repo: "ModoValle/data",
      ref: "main",
      commit: COMMIT,
      commit_date: "2026-12-16T13:37:45Z",
    },
    retailers: [
      {
        file: "energia-del-sur.json",
        record: {
          id: "energia-del-sur",
          name: "ENERGÍA DEL SUR, S.L.",
          tax_id: "B12345678",
          website: "https://example.com/",
          electricity: {
            status: "active",
            sells_to_households: "yes",
            evidence_url: "https://example.com/prices",
          },
          gas: null,
          evidence: [
            { url: "https://example.com/prices", note: "x" },
            { url: "https://example.com/terms" },
            { url: null },
          ],
          checked_at: "2026-12-16T10:00:00+01:00",
        },
      },
      {
        file: "electra-norte.json",
        record: {
          id: "electra-norte",
          name: "ELECTRA NORTE ENERGÍA, S.A.",
          tax_id: "A33531690",
          website: null,
          electricity: {
            status: "active",
            sells_to_households: "no_public_prices",
            evidence_url: null,
          },
          gas: null,
          evidence: [],
          checked_at: "2026-12-15T10:00:00+01:00",
        },
      },
      {
        file: "old-energy.json",
        record: {
          id: "old-energy",
          name: "OLD ENERGY SL",
          tax_id: "B00000001",
          electricity: {
            status: "deregistered",
            sells_to_households: null,
          },
          gas: null,
          checked_at: null,
        },
      },
      {
        file: "business-only.json",
        record: {
          id: "business-only",
          name: "BUSINESS ONLY SA",
          tax_id: "A00000002",
          electricity: {
            status: "active",
            sells_to_households: "no",
          },
          gas: null,
          checked_at: "2026-12-14T10:00:00+01:00",
        },
      },
    ],
  };
}

const ds = buildDataset(bundle());

describe("search_retailers", () => {
  it("matches names ignoring case and accents", () => {
    const r = searchRetailers({ query: "energia del sur" }, ds);
    expect(r.results.map((x) => x.id)).toEqual(["energia-del-sur"]);
    expect(searchRetailers({ query: "NORTE energia" }, ds).results.map((x) => x.id)).toEqual([
      "electra-norte",
    ]);
  });

  it("matches tax ids ignoring case, spaces and hyphens", () => {
    expect(searchRetailers({ query: "b-1234 5678" }, ds).results.map((x) => x.id)).toEqual([
      "energia-del-sur",
    ]);
  });

  it("filters by sells_to_households and status", () => {
    expect(
      searchRetailers({ sells_to_households: "no_public_prices" }, ds).results.map((x) => x.id),
    ).toEqual(["electra-norte"]);
    expect(searchRetailers({ status: "deregistered" }, ds).results.map((x) => x.id)).toEqual([
      "old-energy",
    ]);
    expect(searchRetailers({ status: "active" }, ds).total_matches).toBe(3);
    // Deregistered retailers have no sells_to_households value and never match that filter.
    expect(
      searchRetailers({ sells_to_households: "yes", status: "deregistered" }, ds).results,
    ).toEqual([]);
  });

  it("applies the default limit, the limit and the offset", () => {
    const all = searchRetailers({}, ds);
    expect(all.limit).toBe(DEFAULT_LIMIT);
    expect(all.results).toHaveLength(4);
    const page = searchRetailers({ limit: 2, offset: 1 }, ds);
    expect(page.results).toHaveLength(2);
    expect(page.total_matches).toBe(4);
    expect(page.offset).toBe(1);
  });

  it("returns the source URL at the bundled commit, evidence URLs and checked_at", () => {
    const [first] = searchRetailers({ query: "sur" }, ds).results;
    expect(first).toMatchObject({
      source_url: `https://github.com/ModoValle/data/blob/${COMMIT}/retailers/energia-del-sur.json`,
      evidence_urls: ["https://example.com/prices", "https://example.com/terms"],
      checked_at: "2026-12-16T10:00:00+01:00",
    });
    const [old] = searchRetailers({ status: "deregistered" }, ds).results;
    expect(old?.checked_at).toBeNull();
    expect(old?.sells_to_households).toBeNull();
    expect(old?.evidence_urls).toEqual([]);
  });
});

describe("get_retailer", () => {
  it("returns the full record as published", () => {
    const r = getRetailer({ id: "energia-del-sur" }, ds);
    expect(r.found).toBe(true);
    if (!r.found) return;
    expect(r.retailer).toEqual(bundle().retailers[0]?.record);
    expect(r.source_url).toBe(
      `https://github.com/ModoValle/data/blob/${COMMIT}/retailers/energia-del-sur.json`,
    );
    expect(r.checked_at).toBe("2026-12-16T10:00:00+01:00");
  });

  it("accepts a tax id", () => {
    const r = getRetailer({ id: "a33531690" }, ds);
    expect(r.found && r.retailer.id).toBe("electra-norte");
  });

  it("reports an unknown id without inventing data", () => {
    const r = getRetailer({ id: "does-not-exist" }, ds);
    expect(r.found).toBe(false);
    expect(r.data_commit).toBe(COMMIT);
  });

  it("keeps null values of deregistered retailers as null", () => {
    const r = getRetailer({ id: "old-energy" }, ds);
    expect(r.found && r.retailer.checked_at).toBeNull();
    expect(r.found && r.checked_at).toBeNull();
  });
});

describe("dataset_info", () => {
  it("returns counts, the data commit and date, licence and disclaimer", () => {
    const info = datasetInfo(ds);
    expect(info.retailers).toBe(4);
    expect(info.by_status).toEqual({ active: 3, deregistered: 1, null: 0 });
    expect(info.by_sells_to_households).toEqual({
      yes: 1,
      no_public_prices: 1,
      no: 1,
      unclear: 0,
      null: 1,
    });
    expect(info.data_commit).toBe(COMMIT);
    expect(info.data_date).toBe("2026-12-16T13:37:45Z");
    expect(info.data_commit_url).toBe(`https://github.com/ModoValle/data/commit/${COMMIT}`);
    expect(info.license).toBe("CC BY 4.0");
    expect(info.license_url).toBe("https://creativecommons.org/licenses/by/4.0/");
    expect(info.disclaimer).toBe(
      "Data is provided for information only. Always check the current price with the retailer before signing a contract.",
    );
  });

  it("describes the real bundled dataset", () => {
    const real = getDataset();
    const info = datasetInfo(real);
    expect(info.retailers).toBe(real.retailers.length);
    expect(info.retailers).toBeGreaterThan(0);
    if (info.data_commit !== null) expect(info.data_commit).toMatch(/^[0-9a-f]{40}$/);
  });
});
