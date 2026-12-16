import { z } from "zod";

import { Retailer } from "./retailer.js";
import { Tariff } from "./tariff.js";

export const SCHEMA_BASE_URL = "https://raw.githubusercontent.com/ModoValle/data/main/schemas";

type JsonSchema = Record<string, unknown>;

function toJson(schema: z.ZodType, id: string, title: string): JsonSchema {
  const json = z.toJSONSchema(schema, { target: "draft-2020-12", io: "input" }) as JsonSchema;
  const { $schema, ...rest } = json;
  return { $schema, $id: `${SCHEMA_BASE_URL}/${id}`, title, ...rest };
}

/** Builds the JSON Schema 2020-12 documents generated from the Zod schemas. */
export function buildJsonSchemas(): Record<
  "tariff.schema.json" | "retailer.schema.json",
  JsonSchema
> {
  const retailer = toJson(Retailer, "retailer.schema.json", "Modo Valle retailer");
  // Post-processing: Zod refinements (superRefine) are not representable in JSON Schema,
  // so the cross-field rules of the retailer schema are mirrored here by hand.
  retailer.allOf = [
    // unclear_reason is set only when sells_to_households is "unclear".
    {
      if: { properties: { sells_to_households: { const: "unclear" } } },
      then: { properties: { unclear_reason: { type: "string" } } },
      else: { properties: { unclear_reason: { const: null } } },
    },
    // sells_to_households, segments and checked_at may be null only when status is
    // "deregistered". When status is missing or anything else, they must not be null.
    {
      if: { properties: { status: { const: "deregistered" } }, required: ["status"] },
      else: {
        properties: {
          sells_to_households: { type: "string" },
          segments: { type: "array" },
          checked_at: { type: "string" },
        },
      },
    },
  ];
  const segments = (retailer.properties as Record<string, JsonSchema>).segments;
  if (segments) segments.uniqueItems = true;

  const tariff = toJson(Tariff, "tariff.schema.json", "Modo Valle tariff");
  // Post-processing: cross-field rules from the Zod superRefine, mirrored by hand.
  tariff.allOf = [
    // indexed block set if and only if pricing_type is indexed.
    {
      if: { properties: { pricing_type: { const: "indexed" } }, required: ["pricing_type"] },
      then: { properties: { indexed: { type: "object" } } },
      else: { properties: { indexed: { type: "null" } } },
    },
    // flat_fee block set if and only if pricing_type is flat_fee.
    {
      if: { properties: { pricing_type: { const: "flat_fee" } }, required: ["pricing_type"] },
      then: { properties: { flat_fee: { type: "object" } } },
      else: { properties: { flat_fee: { type: "null" } } },
    },
    // single energy price: p2 and p3 are null.
    {
      if: { properties: { energy_periods: { const: "single" } } },
      then: {
        properties: {
          energy_price_eur_kwh: { properties: { p2: { type: "null" }, p3: { type: "null" } } },
        },
      },
    },
    // power passed through at cost: power prices are null.
    {
      if: { properties: { power_pass_through: { const: true } } },
      then: {
        properties: { power_price: { properties: { p1: { type: "null" }, p2: { type: "null" } } } },
      },
    },
    // derived ex-tax values require ex_tax and the rates version.
    {
      if: { properties: { taxes: { properties: { derived: { const: true } } } } },
      then: {
        properties: {
          taxes: { properties: { ex_tax: { type: "object" }, rates_version: { type: "string" } } },
        },
      },
      else: { properties: { taxes: { properties: { rates_version: { type: "null" } } } } },
    },
    // conditional extras need a non-empty condition.
    {
      properties: {
        extras: {
          items: {
            if: { properties: { mode: { const: "conditional" } }, required: ["mode"] },
            then: { properties: { condition: { type: "string", minLength: 1 } } },
            else: { properties: { condition: { type: "null" } } },
          },
        },
      },
    },
    // power published in EUR/kW without a time period is flagged unusual with a reason.
    {
      if: {
        properties: { power_price: { properties: { unit: { const: "eur_kw_no_period" } } } },
      },
      then: {
        properties: { unusual: { const: true }, unusual_reason: { type: "string" } },
        required: ["unusual", "unusual_reason"],
      },
    },
    // unusual_reason only when unusual is true.
    {
      if: { properties: { unusual: { const: true } }, required: ["unusual"] },
      else: { properties: { unusual_reason: { type: "null" } } },
    },
  ];
  const notPublished = (tariff.properties as Record<string, JsonSchema>).not_published;
  if (notPublished) notPublished.uniqueItems = true;
  return { "tariff.schema.json": tariff, "retailer.schema.json": retailer };
}

export function serializeJsonSchema(schema: JsonSchema): string {
  return JSON.stringify(schema, null, 2) + "\n";
}
