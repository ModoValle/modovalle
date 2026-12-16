import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { execFileSync } from "node:child_process";

import { describe, expect, it } from "vitest";

import { buildJsonSchemas, Retailer, serializeJsonSchema, Tariff } from "./index.js";
import { exampleRetailer, exampleTariff } from "./fixtures.test-data.js";

const schemasDir = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "schemas");

describe("Retailer schema", () => {
  it("accepts the fictional example retailer", () => {
    expect(Retailer.safeParse(exampleRetailer).success).toBe(true);
  });

  it("keeps unknown CNMC scope codes and malformed values raw", () => {
    const parsed = Retailer.parse({
      ...exampleRetailer,
      scope: ["CAMPRODON LLANARS (GE)", "SB: CE", "V"],
    });
    expect(parsed.scope).toEqual(["CAMPRODON LLANARS (GE)", "SB: CE", "V"]);
  });

  it("requires unclear_reason only when sells_to_households is unclear", () => {
    expect(Retailer.safeParse({ ...exampleRetailer, sells_to_households: "unclear" }).success).toBe(
      false,
    );
    expect(
      Retailer.safeParse({
        ...exampleRetailer,
        sells_to_households: "unclear",
        unclear_reason: "website_down",
      }).success,
    ).toBe(true);
    expect(Retailer.safeParse({ ...exampleRetailer, unclear_reason: "website_down" }).success).toBe(
      false,
    );
  });

  it("rejects bad ids, census codes and duplicate segments", () => {
    expect(Retailer.safeParse({ ...exampleRetailer, id: "Example Energia" }).success).toBe(false);
    expect(
      Retailer.safeParse({
        ...exampleRetailer,
        census_entries: [{ code: "X-1", status: "active" }],
      }).success,
    ).toBe(false);
    expect(
      Retailer.safeParse({ ...exampleRetailer, segments: ["households", "households"] }).success,
    ).toBe(false);
  });
});

describe("deregistered retailers", () => {
  const nulls = { sells_to_households: null, segments: null, checked_at: null };
  const deregistered = {
    ...exampleRetailer,
    status: "deregistered",
    census_entries: [
      {
        code: "R2-998",
        status: "deregistered",
        registered_at: "2016-11-30",
        deregistered_at: "2023-07-12",
      },
    ],
    ...nulls,
  };

  it("accepts a deregistered retailer with sells_to_households, segments and checked_at null", () => {
    const r = Retailer.safeParse(deregistered);
    expect(r.error?.issues).toBeUndefined();
  });

  it("still accepts a deregistered retailer with those fields filled in", () => {
    expect(
      Retailer.safeParse({ ...deregistered, ...exampleRetailer, status: "deregistered" }).success,
    ).toBe(true);
  });

  it.each(["sells_to_households", "segments", "checked_at"] as const)(
    "rejects an active retailer with %s null",
    (field) => {
      expect(Retailer.safeParse({ ...exampleRetailer, [field]: null }).success).toBe(false);
    },
  );

  it("rejects nulls when status is missing", () => {
    const noStatus: Record<string, unknown> = { ...exampleRetailer, ...nulls };
    delete noStatus.status;
    expect(Retailer.safeParse(noStatus).success).toBe(false);
  });

  it("keeps checked_at as a date-time when it is a string", () => {
    expect(Retailer.safeParse({ ...deregistered, checked_at: "2026-12-16" }).success).toBe(false);
    expect(
      Retailer.safeParse({ ...deregistered, checked_at: "2026-12-16T10:00:00+01:00" }).success,
    ).toBe(true);
  });

  it("generated JSON Schema: nulls only allowed when status is deregistered", () => {
    const allOf = buildJsonSchemas()["retailer.schema.json"].allOf as unknown[];
    expect(allOf).toContainEqual({
      if: { properties: { status: { const: "deregistered" } }, required: ["status"] },
      else: {
        properties: {
          sells_to_households: { type: "string" },
          segments: { type: "array" },
          checked_at: { type: "string" },
        },
      },
    });
  });
});

describe("Tariff schema", () => {
  it("accepts the fictional example tariff", () => {
    const r = Tariff.safeParse(exampleTariff);
    expect(r.error?.issues).toBeUndefined();
  });

  it("rejects 0 as a price (unknown is null, never 0)", () => {
    const bad = { ...exampleTariff, energy_price_eur_kwh: { p1: 0, p2: 0.15, p3: 0.1 } };
    expect(Tariff.safeParse(bad).success).toBe(false);
  });

  it("requires p2/p3 to be null for single-period tariffs", () => {
    expect(Tariff.safeParse({ ...exampleTariff, energy_periods: 1 }).success).toBe(false);
    const single = {
      ...exampleTariff,
      energy_periods: 1,
      energy_price_eur_kwh: { p1: 0.15, p2: null, p3: null },
    };
    expect(Tariff.safeParse(single).success).toBe(true);
  });

  it("requires null power prices when power is passed through at cost", () => {
    expect(Tariff.safeParse({ ...exampleTariff, power_pass_through: true }).success).toBe(false);
    const passThrough = {
      ...exampleTariff,
      power_pass_through: true,
      power_price_eur_kw_day: { p1: null, p2: null },
    };
    expect(Tariff.safeParse(passThrough).success).toBe(true);
  });

  it("ties the indexed block to pricing_type", () => {
    expect(Tariff.safeParse({ ...exampleTariff, pricing_type: "indexed" }).success).toBe(false);
    const indexed = {
      ...exampleTariff,
      pricing_type: "indexed",
      indexed: {
        index: "OMIE",
        margin_eur_kwh: 0.01,
        management_fee: null,
        formula_text: "OMIE + margin",
      },
    };
    expect(Tariff.safeParse(indexed).success).toBe(true);
  });

  it("requires exactly one of percent or eur_amount in a discount", () => {
    const discount = {
      applies_to: "energy",
      percent: 5,
      eur_amount: 2,
      months: null,
      condition: null,
      note: null,
    };
    expect(Tariff.safeParse({ ...exampleTariff, discounts: [discount] }).success).toBe(false);
  });

  it("requires virtual_battery when surplus mode is virtual_battery", () => {
    const vb = { ...exampleTariff, surplus: { mode: "virtual_battery", price: null, cap: null } };
    expect(Tariff.safeParse(vb).success).toBe(false);
  });

  it("rejects unknown fields", () => {
    expect(Tariff.safeParse({ ...exampleTariff, territories: ["P"] }).success).toBe(false);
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

  it("tariff evidence rejects the removed fecha field and requires checked_at", () => {
    const base = exampleTariff.evidence[0];
    expect(
      Tariff.safeParse({ ...exampleTariff, evidence: [{ ...base, fecha: "2026-12-16" }] }).success,
    ).toBe(false);
    const noDate = { ...base, checked_at: undefined };
    delete (noDate as { checked_at?: unknown }).checked_at;
    expect(Tariff.safeParse({ ...exampleTariff, evidence: [noDate] }).success).toBe(false);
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
    expect(schemas["tariff.schema.json"].$id).toBe(
      "https://raw.githubusercontent.com/ModoValle/data/main/schemas/tariff.schema.json",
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

const DATA_TARBALL = "https://github.com/ModoValle/data/archive/refs/heads/main.tar.gz";

describe("current ModoValle/data retailer files", () => {
  it("all validate against the retailer schema", async () => {
    const dir = mkdtempSync(join(tmpdir(), "modovalle-data-"));
    try {
      // Read-only download of the public data repository.
      const response = await fetch(DATA_TARBALL);
      expect(response.ok).toBe(true);
      const archive = join(dir, "data.tar.gz");
      writeFileSync(archive, Buffer.from(await response.arrayBuffer()));
      execFileSync("tar", ["-xzf", archive, "-C", dir]);
      const retailersDir = join(dir, "data-main", "retailers");
      const files = readdirSync(retailersDir).filter((name) => name.endsWith(".json"));
      expect(files.length).toBeGreaterThanOrEqual(956);
      const failures: string[] = [];
      for (const file of files) {
        const result = Retailer.safeParse(
          JSON.parse(readFileSync(join(retailersDir, file), "utf8")),
        );
        if (!result.success) {
          failures.push(file + ": " + result.error.issues.map((i) => i.message).join("; "));
        }
      }
      expect(failures).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 60_000);
});
