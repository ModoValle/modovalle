import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { buildJsonSchemas, serializeJsonSchema } from "../src/schema/json-schema.js";

const outDir = join(dirname(fileURLToPath(import.meta.url)), "..", "schemas");
mkdirSync(outDir, { recursive: true });
for (const [name, schema] of Object.entries(buildJsonSchemas())) {
  writeFileSync(join(outDir, name), serializeJsonSchema(schema));
  console.log(`wrote schemas/${name}`);
}
