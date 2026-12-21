/**
 * Scans apps/mcp/generated/data-bundle.json and reports any tariff free-text
 * strings missing from apps/web/src/i18n/tariff-notes.es.json.
 */
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

import { extractTranslatableStrings, findUntranslatedStrings } from "../src/lib/tariff-i18n.js";

const bundlePath = resolve(import.meta.dirname, "../../mcp/generated/data-bundle.json");
const bundle = JSON.parse(await readFile(bundlePath, "utf8")) as {
  tariffs?: { record: Record<string, unknown> }[];
  gas_tariffs?: { record: Record<string, unknown> }[];
};

const records = [
  ...(bundle.tariffs ?? []).map((t) => t.record),
  ...(bundle.gas_tariffs ?? []).map((t) => t.record),
];

const total = extractTranslatableStrings(records).size;
const missing = findUntranslatedStrings(records);

if (missing.length === 0) {
  console.log(`[modovalle-web] translations: 100% covered (${total} unique strings, 0 missing)`);
} else {
  console.log(
    `[modovalle-web] translations: ${missing.length} untranslated string(s) out of ${total}:`,
  );
  for (const item of missing.slice(0, 50)) {
    console.log(`  ${item.hash}: ${JSON.stringify(item.text)}`);
  }
  if (missing.length > 50) {
    console.log(`  ... and ${missing.length - 50} more`);
  }
  process.exitCode = 1;
}
