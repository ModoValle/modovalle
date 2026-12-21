import { z } from "zod";

import { GasTariff } from "./gas-tariff.js";
import { Retailer } from "./retailer.js";
import { Tariff } from "./tariff.js";

export const SCHEMA_BASE_URL = "https://raw.githubusercontent.com/ModoValle/data/main/schemas";

type JsonSchema = Record<string, unknown>;

function toJson(schema: z.ZodType, id: string, title: string): JsonSchema {
  const json = z.toJSONSchema(schema, {
    target: "draft-2020-12",
    io: "input",
    // Emails are described by "format": "email" only, as in ModoValle/data, without
    // Zod's internal regex as an extra "pattern".
    override: (ctx) => {
      if (ctx.jsonSchema.format === "email") delete ctx.jsonSchema.pattern;
    },
  }) as JsonSchema;
  const { $schema, ...rest } = json;
  return { $schema, $id: `${SCHEMA_BASE_URL}/${id}`, title, ...rest };
}

function energyBlockRules(key: "electricity" | "gas"): JsonSchema[] {
  return [
    // unclear_reason is set only when sells_to_households is "unclear".
    {
      if: { properties: { [key]: { type: "object" } }, required: [key] },
      then: {
        properties: {
          [key]: {
            allOf: [
              {
                if: { properties: { sells_to_households: { const: "unclear" } } },
                then: { properties: { unclear_reason: { type: "string" } } },
                else: { properties: { unclear_reason: { const: null } } },
              },
              {
                if: { properties: { status: { const: "deregistered" } }, required: ["status"] },
                else: {
                  properties: {
                    sells_to_households: { type: "string" },
                    segments: { type: "array" },
                  },
                },
              },
            ],
          },
        },
      },
    },
  ];
}

function markSegmentsUnique(schema: JsonSchema, blockKey: "electricity" | "gas"): void {
  const block = (schema.properties as Record<string, JsonSchema>)[blockKey];
  const anyOf = block?.anyOf as JsonSchema[] | undefined;
  const objBranch = anyOf?.find((b) => b.type === "object");
  const segments = (objBranch?.properties as Record<string, JsonSchema> | undefined)?.segments;
  if (segments) segments.uniqueItems = true;
}

/** Builds the JSON Schema 2020-12 documents generated from the Zod schemas. */
export function buildJsonSchemas(): Record<
  "retailer.schema.json" | "electricity-tariff.schema.json" | "gas-tariff.schema.json",
  JsonSchema
> {
  const retailer = toJson(Retailer, "retailer.schema.json", "Modo Valle retailer");
  // Post-processing: Zod refinements (superRefine) are not representable in JSON Schema,
  // so the cross-field rules of the retailer schema are mirrored here by hand.
  retailer.allOf = [
    // At least one of electricity or gas must be non-null.
    {
      anyOf: [
        { properties: { electricity: { type: "object" } }, required: ["electricity"] },
        { properties: { gas: { type: "object" } }, required: ["gas"] },
      ],
    },
    ...energyBlockRules("electricity"),
    ...energyBlockRules("gas"),
    // checked_at may be null only when every non-null energy block is deregistered.
    {
      if: {
        anyOf: [
          {
            properties: {
              electricity: { type: "object", properties: { status: { const: "active" } } },
            },
          },
          {
            properties: {
              gas: { type: "object", properties: { status: { const: "active" } } },
            },
          },
        ],
      },
      then: { properties: { checked_at: { type: "string" } } },
    },
  ];
  markSegmentsUnique(retailer, "electricity");
  markSegmentsUnique(retailer, "gas");

  const electricityTariff = toJson(
    Tariff,
    "electricity-tariff.schema.json",
    "Modo Valle electricity tariff",
  );
  // Post-processing: cross-field rules from the Zod superRefine, mirrored by hand.
  electricityTariff.allOf = [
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
  const elecNotPublished = (electricityTariff.properties as Record<string, JsonSchema>)
    .not_published;
  if (elecNotPublished) elecNotPublished.uniqueItems = true;

  const gasTariff = toJson(GasTariff, "gas-tariff.schema.json", "Modo Valle gas tariff");
  gasTariff.allOf = [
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
    // derived requires rates_version.
    {
      if: { properties: { taxes: { properties: { derived: { const: true } } } } },
      then: { properties: { taxes: { properties: { rates_version: { type: "string" } } } } },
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
    // unusual_reason required when unusual is true, null otherwise.
    {
      if: { properties: { unusual: { const: true } }, required: ["unusual"] },
      then: { properties: { unusual_reason: { type: "string", minLength: 1 } } },
      else: { properties: { unusual_reason: { type: "null" } } },
    },
  ];
  const gasNotPublished = (gasTariff.properties as Record<string, JsonSchema>).not_published;
  if (gasNotPublished) gasNotPublished.uniqueItems = true;

  return {
    "retailer.schema.json": retailer,
    "electricity-tariff.schema.json": electricityTariff,
    "gas-tariff.schema.json": gasTariff,
  };
}

export function serializeJsonSchema(schema: JsonSchema): string {
  return JSON.stringify(schema, null, 2) + "\n";
}
