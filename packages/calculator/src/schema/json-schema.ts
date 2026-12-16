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
  // Zod refinements are not representable in JSON Schema; mirror the unclear_reason rule from the draft.
  retailer.allOf = [
    {
      if: { properties: { sells_to_households: { const: "unclear" } } },
      then: { properties: { unclear_reason: { type: "string" } } },
      else: { properties: { unclear_reason: { const: null } } },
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
