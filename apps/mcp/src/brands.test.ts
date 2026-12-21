import { describe, expect, it } from "vitest";

import { buildDataset, type DataBundle } from "./dataset.js";
import { getRetailer, getTariff, searchRetailers, searchTariffs } from "./tools.js";

const COMMIT = "0123456789abcdef0123456789abcdef01234567";

const brands = [
  {
    name: "Alfa Energía",
    website: "https://alfa.example/",
    electricity_prices_url: "https://alfa.example/tarifas",
  },
  { name: "Chippío", website: "https://chippio.example/", electricity_prices_url: null },
];

function tariff(retailerId: string, tariffId: string, brand?: string | null) {
  return {
    file: retailerId + "/" + tariffId + ".json",
    record: {
      retailer_id: retailerId,
      tariff_id: tariffId,
      name: tariffId,
      ...(brand === undefined ? {} : { brand }),
      status: "active",
      pricing_type: "fixed",
      unusual: false,
    },
  };
}

const bundle: DataBundle = {
  source: { repo: "ModoValle/data", ref: "main", commit: COMMIT, commit_date: null },
  retailers: [
    {
      file: "alfa.json",
      record: {
        id: "alfa",
        name: "ALFA COMERCIALIZADORA SL",
        electricity: { status: "active" },
        gas: null,
        brands,
      },
    },
    {
      file: "beta.json",
      record: { id: "beta", name: "BETA ENERGY SL", electricity: { status: "active" }, gas: null },
    },
  ],
  tariffs: [
    tariff("alfa", "chippio-plan", "Chippío"),
    tariff("alfa", "alfa-plan", null),
    tariff("beta", "basic"),
  ],
};

const ds = buildDataset(bundle);

describe("multi-brand retailers in the MCP tools", () => {
  it("search_retailers finds a retailer by a brand name, ignoring case and accents", () => {
    for (const query of ["chippio", "CHIPPÍO", "Chippío"]) {
      const res = searchRetailers({ query }, ds);
      expect(res.results.map((r) => r.id)).toEqual(["alfa"]);
    }
    expect(searchRetailers({ query: "alfa chippio" }, ds).results.map((r) => r.id)).toEqual([
      "alfa",
    ]);
  });

  it("search_retailers returns the brands, or null when the retailer has none", () => {
    const [alfa] = searchRetailers({ query: "alfa" }, ds).results;
    expect(alfa?.brands).toEqual(brands);
    const [beta] = searchRetailers({ query: "beta" }, ds).results;
    expect(beta).toHaveProperty("brands", null);
  });

  it("get_retailer returns the full record with brands and brand on each tariff", () => {
    const res = getRetailer({ id: "alfa" }, ds);
    expect(res.found).toBe(true);
    if (!res.found) return;
    expect(res.retailer.brands).toEqual(brands);
    expect(
      res.electricity_tariffs.map(({ tariff_id, name, brand, pricing_type }) => ({
        tariff_id,
        name,
        brand,
        pricing_type,
      })),
    ).toEqual([
      { tariff_id: "alfa-plan", name: "alfa-plan", brand: null, pricing_type: "fixed" },
      { tariff_id: "chippio-plan", name: "chippio-plan", brand: "Chippío", pricing_type: "fixed" },
    ]);
  });

  it("search_electricity_tariffs filters by brand, ignoring case and accents, and returns brand", () => {
    for (const brand of ["chippio", "CHIPPÍO", " Chippío "]) {
      const res = searchTariffs({ brand }, ds);
      expect(res.results.map((r) => r.tariff_id)).toEqual(["chippio-plan"]);
      expect(res.filters.brand).toBe(brand);
    }
    expect(searchTariffs({ brand: "chippio", retailer_id: "beta" }, ds).total_matches).toBe(0);
    expect(searchTariffs({ brand: "unknown-brand" }, ds).total_matches).toBe(0);
    const all = searchTariffs({}, ds).results;
    expect(all.map((r) => [r.tariff_id, r.brand])).toEqual([
      ["alfa-plan", null],
      ["chippio-plan", "Chippío"],
      ["basic", null],
    ]);
  });

  it("get_electricity_tariff returns the full record with brand and the matching brand details", () => {
    const res = getTariff({ retailer_id: "alfa", tariff_id: "chippio-plan" }, ds);
    expect(res.found).toBe(true);
    if (!res.found) return;
    expect(res.tariff.brand).toBe("Chippío");
    expect(res.brand_details).toEqual(brands[1]);

    const own = getTariff({ retailer_id: "alfa", tariff_id: "alfa-plan" }, ds);
    expect(own.found && own.brand_details).toBe(null);
    const none = getTariff({ retailer_id: "beta", tariff_id: "basic" }, ds);
    expect(none.found && none.brand_details).toBe(null);
  });
});

describe("retailer commercial_name in MCP tools", () => {
  const commercialBundle: DataBundle = {
    source: { repo: "ModoValle/data", ref: "main", commit: COMMIT, commit_date: null },
    retailers: [
      {
        file: "bonarea.json",
        record: {
          id: "bonarea",
          name: "COMERCIALIZADORA DE ENERGIA AGROPECUARIA SL",
          commercial_name: "bonÀrea Energía",
          tax_id: "B12345678",
          electricity: { status: "active" },
          gas: null,
        },
      },
      {
        file: "plain.json",
        record: {
          id: "plain",
          name: "PLAIN ENERGY SL",
          electricity: { status: "active" },
          gas: null,
        },
      },
    ],
    tariffs: [],
  };
  const cds = buildDataset(commercialBundle);

  it("search_retailers matches commercial_name case- and accent-insensitively", () => {
    for (const query of ["bonArea", "bonÀrea", "bonarea energia", "BONÀREA"]) {
      const res = searchRetailers({ query }, cds);
      expect(res.results.map((r) => r.id)).toEqual(["bonarea"]);
      expect(res.results[0]?.commercial_name).toBe("bonÀrea Energía");
    }
    const plain = searchRetailers({ query: "plain" }, cds).results[0];
    expect(plain?.commercial_name).toBeNull();
  });

  it("get_retailer exposes commercial_name on the retailer record", () => {
    const res = getRetailer({ id: "bonarea" }, cds);
    expect(res.found).toBe(true);
    if (!res.found) return;
    expect(res.retailer.commercial_name).toBe("bonÀrea Energía");
  });
});

describe("retailer and brand contact/social in MCP tools", () => {
  const contactBundle: DataBundle = {
    source: { repo: "ModoValle/data", ref: "main", commit: COMMIT, commit_date: null },
    retailers: [
      {
        file: "gamma.json",
        record: {
          id: "gamma",
          name: "GAMMA ENERGIA SL",
          contact: { email: "clientes@gamma.example" },
          social: { x: "@GammaES" },
          brands: [
            {
              name: "Gamma Dos",
              website: "https://dos.example/",
              contact: { email: "hola@dos.example" },
              social: { x: "@GammaDos" },
            },
          ],
          electricity: { status: "active" },
          gas: null,
        },
      },
      {
        file: "delta.json",
        record: { id: "delta", name: "DELTA SL", electricity: { status: "active" }, gas: null },
      },
    ],
    tariffs: [],
  };
  const cds = buildDataset(contactBundle);

  it("get_retailer exposes contact and social on the retailer and on brands[]", () => {
    const res = getRetailer({ id: "gamma" }, cds);
    expect(res.found).toBe(true);
    if (!res.found) return;
    expect(res.retailer.contact).toEqual({ email: "clientes@gamma.example" });
    expect(res.retailer.social).toEqual({ x: "@GammaES" });
    const brandsOut = res.retailer.brands as Record<string, unknown>[];
    expect(brandsOut[0]?.contact).toEqual({ email: "hola@dos.example" });
    expect(brandsOut[0]?.social).toEqual({ x: "@GammaDos" });
  });

  it("search_retailers returns contact and social, or null when absent", () => {
    const [gamma] = searchRetailers({ query: "gamma" }, cds).results;
    expect(gamma?.contact).toEqual({ email: "clientes@gamma.example" });
    expect(gamma?.social).toEqual({ x: "@GammaES" });
    const [delta] = searchRetailers({ query: "delta" }, cds).results;
    expect(delta?.contact).toBeNull();
    expect(delta?.social).toBeNull();
  });
});
