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
  return { "tariff.schema.json": tariff, "retailer.schema.json": retailer };
}

export function serializeJsonSchema(schema: JsonSchema): string {
  return JSON.stringify(schema, null, 2) + "\n";
}
