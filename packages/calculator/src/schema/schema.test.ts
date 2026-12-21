import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { buildJsonSchemas, GasTariff, Retailer, serializeJsonSchema, Tariff } from "./index.js";
import { exampleGasTariff, exampleRetailer, exampleTariff } from "./fixtures.test-data.js";

const schemasDir = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "schemas");

describe("Retailer schema", () => {
  it("accepts the fictional example retailer", () => {
    expect(Retailer.safeParse(exampleRetailer).success).toBe(true);
  });

  it("validates optional commercial_name (omitted, null, non-empty string, rejects empty)", () => {
    const base = exampleRetailer;
    expect(Retailer.safeParse(base).success).toBe(true);
    expect(Retailer.safeParse({ ...base, commercial_name: null }).success).toBe(true);
    expect(Retailer.safeParse({ ...base, commercial_name: "bonÀrea Energía" }).success).toBe(true);
    expect(Retailer.safeParse({ ...base, commercial_name: "" }).success).toBe(false);

    const jsonSchema = buildJsonSchemas()["retailer.schema.json"] as {
      properties?: Record<string, unknown>;
      required?: string[];
    };
    expect(jsonSchema.required ?? []).not.toContain("commercial_name");
    expect(jsonSchema.properties?.commercial_name).toMatchObject({
      anyOf: [{ type: "string", minLength: 1 }, { type: "null" }],
    });
  });

  it("validates contact and social at the top level and in brands[] alongside commercial_name", () => {
    const withAll = {
      ...exampleRetailer,
      commercial_name: "Ejemplo Energía",
      contact: { email: "clientes@example.com" },
      social: { x: "@EjemploES" },
      brands: [
        {
          name: "Marca Dos",
          website: "https://marca-dos.example/",
          contact: { email: "hola@marca-dos.example" },
          social: { x: "@MarcaDos_ES" },
        },
        { name: "Marca Tres", website: null, contact: null, social: { x: null } },
      ],
    };
    expect(Retailer.safeParse(withAll).success).toBe(true);
    expect(Retailer.safeParse({ ...withAll, contact: null, social: null }).success).toBe(true);
    expect(Retailer.safeParse({ ...withAll, contact: { email: "not-an-email" } }).success).toBe(
      false,
    );
    expect(Retailer.safeParse({ ...withAll, social: { x: "EjemploES" } }).success).toBe(false);
    expect(
      Retailer.safeParse({ ...withAll, social: { x: "@this_handle_is_too_long" } }).success,
    ).toBe(false);
    expect(Retailer.safeParse({ ...withAll, contact: { email: null, phone: "1" } }).success).toBe(
      false,
    );
    const badBrand = { ...withAll, brands: [{ name: "B", website: null, social: { x: "nope" } }] };
    expect(Retailer.safeParse(badBrand).success).toBe(false);

    const json = buildJsonSchemas()["retailer.schema.json"] as {
      properties: Record<string, { items?: { properties: Record<string, unknown> } }>;
      required?: string[];
    };
    for (const key of ["contact", "social"]) {
      expect(json.required ?? []).not.toContain(key);
      expect(json.properties.brands?.items?.properties[key]).toEqual(json.properties[key]);
    }
    expect(json.properties.contact).toMatchObject({
      anyOf: [
        {
          type: "object",
          additionalProperties: false,
          properties: { email: { anyOf: [{ type: "string", format: "email" }, { type: "null" }] } },
        },
        { type: "null" },
      ],
    });
    expect(JSON.stringify(json.properties.contact)).not.toContain('"pattern"');
    expect(json.properties.social).toMatchObject({
      anyOf: [
        {
          type: "object",
          additionalProperties: false,
          properties: {
            x: { anyOf: [{ type: "string", pattern: "^@[A-Za-z0-9_]{1,15}$" }, { type: "null" }] },
          },
        },
        { type: "null" },
      ],
    });
  });

  it("keeps unknown CNMC scope codes and malformed values raw", () => {
    const parsed = Retailer.parse({
      ...exampleRetailer,
      electricity: {
        ...exampleRetailer.electricity!,
        scope: ["CAMPRODON LLANARS (GE)", "SB: CE", "V"],
      },
    });
    expect(parsed.electricity?.scope).toEqual(["CAMPRODON LLANARS (GE)", "SB: CE", "V"]);
  });

  it("requires at least one of electricity or gas to be non-null", () => {
    expect(Retailer.safeParse({ ...exampleRetailer, electricity: null, gas: null }).success).toBe(
      false,
    );
    expect(
      Retailer.safeParse({
        ...exampleRetailer,
        electricity: null,
        gas: {
          status: "active",
          census_entries: [
            {
              sifco_code: "1001",
              status: "active",
              registered_at: "2027-02-01",
              deregistered_at: null,
              scope_text: "Mayorista",
              customer_service_phone: "900123456",
            },
          ],
          sells_to_households: "no",
          unclear_reason: null,
          segments: ["businesses"],
        },
      }).success,
    ).toBe(true);
  });

  it("requires unclear_reason only when sells_to_households is unclear", () => {
    expect(
      Retailer.safeParse({
        ...exampleRetailer,
        electricity: { ...exampleRetailer.electricity!, sells_to_households: "unclear" },
      }).success,
    ).toBe(false);
    expect(
      Retailer.safeParse({
        ...exampleRetailer,
        electricity: {
          ...exampleRetailer.electricity!,
          sells_to_households: "unclear",
          unclear_reason: "website_down",
        },
      }).success,
    ).toBe(true);
    expect(
      Retailer.safeParse({
        ...exampleRetailer,
        electricity: { ...exampleRetailer.electricity!, unclear_reason: "website_down" },
      }).success,
    ).toBe(false);
  });

  it("rejects bad ids, census codes and duplicate segments", () => {
    expect(Retailer.safeParse({ ...exampleRetailer, id: "Example Energia" }).success).toBe(false);
    expect(
      Retailer.safeParse({
        ...exampleRetailer,
        electricity: {
          ...exampleRetailer.electricity!,
          census_entries: [{ code: "X-1", status: "active" }],
        },
      }).success,
    ).toBe(false);
    expect(
      Retailer.safeParse({
        ...exampleRetailer,
        electricity: { ...exampleRetailer.electricity!, segments: ["households", "households"] },
      }).success,
    ).toBe(false);
  });
});

describe("deregistered retailers", () => {
  const deregistered = {
    ...exampleRetailer,
    electricity: {
      ...exampleRetailer.electricity!,
      status: "deregistered" as const,
      census_entries: [
        {
          code: "R2-998",
          status: "deregistered" as const,
          registered_at: "2016-11-30",
          deregistered_at: "2023-07-12",
        },
      ],
      sells_to_households: null,
      segments: null,
    },
    checked_at: null,
  };

  it("accepts a deregistered retailer with sells_to_households, segments and checked_at null", () => {
    const r = Retailer.safeParse(deregistered);
    expect(r.error?.issues).toBeUndefined();
  });

  it("still accepts a deregistered retailer with those fields filled in", () => {
    expect(
      Retailer.safeParse({
        ...exampleRetailer,
        electricity: { ...exampleRetailer.electricity!, status: "deregistered" },
      }).success,
    ).toBe(true);
  });

  it("rejects an active retailer with sells_to_households, segments or checked_at null", () => {
    expect(
      Retailer.safeParse({
        ...exampleRetailer,
        electricity: { ...exampleRetailer.electricity!, sells_to_households: null },
      }).success,
    ).toBe(false);
    expect(
      Retailer.safeParse({
        ...exampleRetailer,
        electricity: { ...exampleRetailer.electricity!, segments: null },
      }).success,
    ).toBe(false);
    expect(Retailer.safeParse({ ...exampleRetailer, checked_at: null }).success).toBe(false);
  });

  it("keeps checked_at as a date-time when it is a string", () => {
    expect(Retailer.safeParse({ ...deregistered, checked_at: "2026-12-16" }).success).toBe(false);
    expect(
      Retailer.safeParse({ ...deregistered, checked_at: "2026-12-16T10:00:00+01:00" }).success,
    ).toBe(true);
  });

  it("generated JSON Schema: requires at least one of electricity or gas", () => {
    const allOf = buildJsonSchemas()["retailer.schema.json"].allOf as unknown[];
    expect(allOf).toContainEqual({
      anyOf: [
        { properties: { electricity: { type: "object" } }, required: ["electricity"] },
        { properties: { gas: { type: "object" } }, required: ["gas"] },
      ],
    });
  });
});

describe("GasTariff schema", () => {
  it("accepts the fictional example gas tariff", () => {
    expect(GasTariff.safeParse(exampleGasTariff).success).toBe(true);
  });

  it("requires unusual_reason when unusual is true", () => {
    expect(GasTariff.safeParse({ ...exampleGasTariff, unusual: true }).success).toBe(false);
    expect(
      GasTariff.safeParse({ ...exampleGasTariff, unusual: true, unusual_reason: "Special promo" })
        .success,
    ).toBe(true);
  });
});

describe("Tariff schema", () => {
  const ok = (t: unknown) => Tariff.safeParse(t).success;

  it("accepts the fictional example tariff", () => {
    const r = Tariff.safeParse(exampleTariff);
    expect(r.error?.issues).toBeUndefined();
  });

  it("rejects 0 as a price (unknown is null, never 0)", () => {
    const bad = { ...exampleTariff, energy_price_eur_kwh: { p1: 0, p2: 0.15, p3: 0.1 } };
    expect(ok(bad)).toBe(false);
  });

  it("requires p2/p3 to be null for a single energy price", () => {
    const single = {
      ...exampleTariff,
      pricing_type: "fixed",
      energy_periods: "single",
      energy_price_eur_kwh: { p1: 0.15, p2: null, p3: null },
      taxes: { ...exampleTariff.taxes, ex_tax: null },
    };
    expect(ok(single)).toBe(true);
    expect(ok({ ...single, energy_price_eur_kwh: { p1: 0.15, p2: 0.1, p3: null } })).toBe(false);
    expect(ok({ ...single, energy_periods: 1 })).toBe(false);
  });

  it("accepts time_of_use and rejects it with a single energy price", () => {
    expect(ok({ ...exampleTariff, pricing_type: "time_of_use" })).toBe(true);
    expect(
      ok({
        ...exampleTariff,
        energy_periods: "single",
        energy_price_eur_kwh: { p1: 0.2, p2: null, p3: null },
        taxes: { ...exampleTariff.taxes, ex_tax: null },
      }),
    ).toBe(false);
  });

  it("keeps the power price unit as published", () => {
    for (const unit of ["eur_kw_day", "eur_kw_month", "eur_kw_year", null]) {
      expect(ok({ ...exampleTariff, power_price: { ...exampleTariff.power_price, unit } })).toBe(
        true,
      );
    }
    expect(
      ok({ ...exampleTariff, power_price: { ...exampleTariff.power_price, unit: "eur_kw" } }),
    ).toBe(false);
  });

  it("requires null power prices when power is passed through at cost", () => {
    expect(ok({ ...exampleTariff, power_pass_through: true })).toBe(false);
    const passThrough = {
      ...exampleTariff,
      power_pass_through: true,
      power_price: { unit: null, p1: null, p2: null },
    };
    expect(ok(passThrough)).toBe(true);
  });

  it("ties the indexed block to pricing_type", () => {
    expect(ok({ ...exampleTariff, pricing_type: "indexed" })).toBe(false);
    const indexed = {
      ...exampleTariff,
      pricing_type: "indexed",
      indexed: { index: "OMIE", margin_eur_kwh: 0.01, formula_text: "OMIE + margin" },
    };
    expect(ok(indexed)).toBe(true);
  });

  it("ties the flat_fee block to pricing_type flat_fee", () => {
    expect(ok({ ...exampleTariff, pricing_type: "flat_fee" })).toBe(false);
    const flat = {
      ...exampleTariff,
      pricing_type: "flat_fee",
      flat_fee: { monthly_fee: null, includes_taxes: false, included: "fixed_fee: personalised" },
    };
    expect(ok(flat)).toBe(true);
    expect(ok({ ...exampleTariff, flat_fee: flat.flat_fee })).toBe(false);
  });

  it("requires ex_tax and rates_version when ex_tax is derived", () => {
    const taxes = exampleTariff.taxes;
    expect(ok({ ...exampleTariff, taxes: { ...taxes, derived: true } })).toBe(false);
    expect(
      ok({ ...exampleTariff, taxes: { ...taxes, derived: true, rates_version: "2026-06" } }),
    ).toBe(true);
    expect(ok({ ...exampleTariff, taxes: { ...taxes, rates_version: "2026-06" } })).toBe(false);
  });

  it("accepts status active, discontinued and unknown only", () => {
    for (const status of ["active", "discontinued", "unknown"]) {
      expect(ok({ ...exampleTariff, status })).toBe(true);
    }
    expect(ok({ ...exampleTariff, status: "retired" })).toBe(false);
  });

  it("allows unusual_reason only when unusual is true", () => {
    expect(ok({ ...exampleTariff, unusual_reason: "reason" })).toBe(false);
    expect(ok({ ...exampleTariff, unusual: true, unusual_reason: "reason" })).toBe(true);
  });

  it("validates extras modes", () => {
    const extra = exampleTariff.extras[0]!;
    expect(
      ok({
        ...exampleTariff,
        extras: [
          { ...extra, mode: "restricted_to_tariffs", restricted_to_tariffs: null, condition: null },
        ],
      }),
    ).toBe(false);
    expect(
      ok({
        ...exampleTariff,
        extras: [
          {
            ...extra,
            mode: "restricted_to_tariffs",
            restricted_to_tariffs: ["Other"],
            condition: null,
          },
        ],
      }),
    ).toBe(true);
    expect(ok({ ...exampleTariff, extras: [{ ...extra, restricted_to_tariffs: ["Other"] }] })).toBe(
      false,
    );
  });

  it("requires the verbatim condition on conditional extras only", () => {
    const extra = exampleTariff.extras[0]!;
    expect(extra.mode).toBe("conditional");
    expect(ok({ ...exampleTariff, extras: [{ ...extra, condition: null }] })).toBe(false);
    expect(ok({ ...exampleTariff, extras: [{ ...extra, condition: "  " }] })).toBe(false);
    expect(
      ok({ ...exampleTariff, extras: [{ ...extra, condition: "domiciliación bancaria" }] }),
    ).toBe(true);
    expect(
      ok({ ...exampleTariff, extras: [{ ...extra, mode: "included", condition: "direct debit" }] }),
    ).toBe(false);
  });

  it("accepts eur_kw_no_period only when flagged unusual with a reason", () => {
    const power = { ...exampleTariff.power_price, unit: "eur_kw_no_period" };
    expect(ok({ ...exampleTariff, power_price: power })).toBe(false);
    expect(ok({ ...exampleTariff, power_price: power, unusual: true })).toBe(false);
    expect(
      ok({
        ...exampleTariff,
        power_price: power,
        unusual: true,
        unusual_reason: "Power price published in EUR/kW without a time period",
      }),
    ).toBe(true);
  });

  it("keeps surplus type not_published without a price", () => {
    const s = exampleTariff.surplus_compensation;
    expect(
      ok({
        ...exampleTariff,
        surplus_compensation: { ...s, offered: null, type: "not_published", price: null },
      }),
    ).toBe(true);
    expect(ok({ ...exampleTariff, surplus_compensation: { ...s, type: "not_published" } })).toBe(
      false,
    );
  });

  it("rejects duplicate not_published pointers and non-pointer strings", () => {
    expect(ok({ ...exampleTariff, not_published: ["/valid_from", "/valid_from"] })).toBe(false);
    expect(ok({ ...exampleTariff, not_published: ["valid_from"] })).toBe(false);
    expect(ok({ ...exampleTariff, not_published: ["/valid_from"] })).toBe(true);
  });

  it("accepts unknown power units and rejects other units", () => {
    for (const unit of [
      "eur_kw_day",
      "eur_kw_month",
      "eur_kw_year",
      "eur_kw_no_period",
      "unknown",
      null,
    ]) {
      const unusual = unit === "eur_kw_no_period";
      expect(
        ok({
          ...exampleTariff,
          power_price: { ...exampleTariff.power_price, unit },
          unusual: unusual ? true : exampleTariff.unusual,
          unusual_reason: unusual ? "no period" : exampleTariff.unusual_reason,
        }),
      ).toBe(true);
    }
    expect(
      ok({
        ...exampleTariff,
        power_price: { ...exampleTariff.power_price, unit: "eur_kw_30_days" },
      }),
    ).toBe(false);
  });

  it("accepts energy_price_unit eur_kwh, unknown or null, and files without it", () => {
    expect(ok(exampleTariff)).toBe(true);
    for (const unit of ["eur_kwh", "unknown", null]) {
      expect(ok({ ...exampleTariff, energy_price_unit: unit })).toBe(true);
    }
    expect(ok({ ...exampleTariff, energy_price_unit: "eur_kw" })).toBe(false);
  });

  it("accepts a null name when the retailer publishes no tariff name", () => {
    expect(ok({ ...exampleTariff, name: null })).toBe(true);
    expect(ok({ ...exampleTariff, name: 3 })).toBe(false);
  });

  it("rejects unknown fields, including sells_gas", () => {
    expect(ok({ ...exampleTariff, territories: ["P"] })).toBe(false);
    expect(ok({ ...exampleTariff, sells_gas: true })).toBe(false);
  });
});

describe("evidence entries", () => {
  it("retailer evidence: checked_at is an optional date-time, url is a nullable URL", () => {
    const evidence = [
      { url: "https://example.com/tarifas", note: "example: no checked_at" },
      { url: null, checked_at: "2026-12-16T10:00:00+01:00", note: "example" },
    ];
    expect(Retailer.safeParse({ ...exampleRetailer, evidence }).success).toBe(true);
    expect(
      Retailer.safeParse({
        ...exampleRetailer,
        evidence: [{ url: "https://example.com/", checked_at: "16/12/2026" }],
      }).success,
    ).toBe(false);
    expect(
      Retailer.safeParse({ ...exampleRetailer, evidence: [{ url: "example dot com" }] }).success,
    ).toBe(false);
  });

  it("retailer evidence keeps unknown extra fields (loose, as in the draft)", () => {
    const r = Retailer.parse({
      ...exampleRetailer,
      evidence: [{ url: null, fecha: "2026-12-16" }],
    });
    expect(r.evidence?.[0]).toHaveProperty("fecha", "2026-12-16");
  });

  it("tariff evidence: checked_at is a date-time and url is a nullable URL", () => {
    const base = exampleTariff.evidence[0];
    expect(Tariff.safeParse(exampleTariff).success).toBe(true);
    expect(Tariff.safeParse({ ...exampleTariff, evidence: [{ ...base, url: null }] }).success).toBe(
      true,
    );
    expect(
      Tariff.safeParse({ ...exampleTariff, evidence: [{ ...base, url: "not a url" }] }).success,
    ).toBe(false);
    expect(
      Tariff.safeParse({ ...exampleTariff, evidence: [{ ...base, checked_at: "2026-12-16" }] })
        .success,
    ).toBe(false);
  });

  it("tariff evidence rejects unknown fields and accepts a null checked_at", () => {
    const base = exampleTariff.evidence[0];
    expect(
      Tariff.safeParse({ ...exampleTariff, evidence: [{ ...base, fecha: "2026-12-16" }] }).success,
    ).toBe(false);
    expect(
      Tariff.safeParse({ ...exampleTariff, evidence: [{ ...base, checked_at: null }] }).success,
    ).toBe(true);
    expect(
      Tariff.safeParse({ ...exampleTariff, evidence: [{ ...base, fields: ["energy"] }] }).success,
    ).toBe(false);
  });
});

describe("generated JSON schemas", () => {
  it.each(Object.entries(buildJsonSchemas()))(
    "%s is up to date (run pnpm gen:schemas)",
    (name, schema) => {
      const committed = readFileSync(join(schemasDir, name), "utf8");
      expect(committed).toBe(serializeJsonSchema(schema));
    },
  );

  it("uses the ModoValle/data ids", () => {
    const schemas = buildJsonSchemas();
    expect(schemas["electricity-tariff.schema.json"].$id).toBe(
      "https://raw.githubusercontent.com/ModoValle/data/main/schemas/electricity-tariff.schema.json",
    );
    expect(schemas["gas-tariff.schema.json"].$id).toBe(
      "https://raw.githubusercontent.com/ModoValle/data/main/schemas/gas-tariff.schema.json",
    );
    expect(schemas["retailer.schema.json"].$id).toBe(
      "https://raw.githubusercontent.com/ModoValle/data/main/schemas/retailer.schema.json",
    );
  });
});

describe("sells_gas", () => {
  it("is optional, so retailers without it still validate", () => {
    expect("sells_gas" in exampleRetailer).toBe(false);
    expect(Retailer.safeParse(exampleRetailer).success).toBe(true);
  });

  it("accepts true, false and null (unknown)", () => {
    for (const value of [true, false, null]) {
      expect(Retailer.safeParse({ ...exampleRetailer, sells_gas: value }).success).toBe(true);
    }
  });

  it("rejects other values, including the string unknown", () => {
    for (const value of ["unknown", "true", "yes", 0, 1]) {
      expect(Retailer.safeParse({ ...exampleRetailer, sells_gas: value }).success).toBe(false);
    }
  });

  it("generated JSON Schema: optional boolean or null", () => {
    const schema = buildJsonSchemas()["retailer.schema.json"];
    const properties = schema.properties as Record<string, { type?: unknown }>;
    expect(properties.sells_gas?.type).toEqual(["boolean", "null"]);
    expect(schema.required).not.toContain("sells_gas");
  });
});

describe("multi-brand retailers", () => {
  const brands = [
    { name: "Example", website: "https://example.com/", prices_url: "https://example.com/tarifas" },
    { name: "Chippio", website: null },
  ];

  it("accepts a retailer with brands and a retailer without brands", () => {
    expect(Retailer.safeParse({ ...exampleRetailer, brands }).success).toBe(true);
    expect(Retailer.safeParse({ ...exampleRetailer, brands: [] }).success).toBe(true);
    expect(Retailer.safeParse(exampleRetailer).success).toBe(true);
  });

  it("rejects duplicate brand names, exactly or differing only in case or surrounding spaces", () => {
    for (const dup of ["Chippio", "chippio", " Chippio "]) {
      const result = Retailer.safeParse({
        ...exampleRetailer,
        brands: [...brands, { name: dup, website: null }],
      });
      expect(result.success).toBe(false);
    }
  });

  it("rejects unknown brand fields, an empty name and a non-URL website", () => {
    expect(
      Retailer.safeParse({
        ...exampleRetailer,
        brands: [{ name: "Chippio", website: null, id: "chippio" }],
      }).success,
    ).toBe(false);
    expect(
      Retailer.safeParse({ ...exampleRetailer, brands: [{ name: "", website: null }] }).success,
    ).toBe(false);
    expect(
      Retailer.safeParse({ ...exampleRetailer, brands: [{ name: "Chippio", website: "chippio" }] })
        .success,
    ).toBe(false);
    expect(Retailer.safeParse({ ...exampleRetailer, brands: [{ name: "Chippio" }] }).success).toBe(
      false,
    );
  });

  it("accepts a tariff with a brand name, with brand null and without brand", () => {
    expect(Tariff.safeParse({ ...exampleTariff, brand: "Chippio" }).success).toBe(true);
    expect(Tariff.safeParse({ ...exampleTariff, brand: null }).success).toBe(true);
    expect(Tariff.safeParse(exampleTariff).success).toBe(true);
  });

  it("rejects an empty tariff brand, a non-string brand and brand_id", () => {
    expect(Tariff.safeParse({ ...exampleTariff, brand: "" }).success).toBe(false);
    expect(Tariff.safeParse({ ...exampleTariff, brand: 3 }).success).toBe(false);
    expect(Tariff.safeParse({ ...exampleTariff, brand_id: "chippio" }).success).toBe(false);
  });

  it("generated JSON Schema: optional brands array of { name, website, prices_url }", () => {
    const schema = buildJsonSchemas()["retailer.schema.json"] as {
      properties: Record<string, Record<string, unknown>>;
      required: string[];
    };
    const b = schema.properties.brands as {
      type: string;
      items: {
        required: string[];
        additionalProperties: boolean;
        properties: Record<string, unknown>;
      };
    };
    expect(schema.required).not.toContain("brands");
    expect(b.type).toBe("array");
    expect(b.items.required).toEqual(["name", "website"]);
    expect(b.items.additionalProperties).toBe(false);
    expect(Object.keys(b.items.properties)).toEqual([
      "name",
      "website",
      "electricity_prices_url",
      "gas_prices_url",
      "prices_url",
      "contact",
      "social",
    ]);
  });

  it("generated JSON Schema: optional tariff brand, string or null", () => {
    const schema = buildJsonSchemas()["electricity-tariff.schema.json"] as {
      properties: Record<string, Record<string, unknown>>;
      required: string[];
    };
    expect(schema.required).not.toContain("brand");
    expect(schema.properties.brand?.anyOf).toEqual([
      { type: "string", minLength: 1 },
      { type: "null" },
    ]);
    expect(schema.properties).not.toHaveProperty("brand_id");
  });
});
