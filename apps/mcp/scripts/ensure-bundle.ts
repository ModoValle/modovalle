/**
 * Creates an empty placeholder bundle when none exists, so type-checking and
 * linting work on a fresh checkout. The build always replaces it with the latest
 * ModoValle/data main commit (`bundle:data`).
 */
import { mkdir, stat, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

import { BUNDLE_PATH, type DataBundle } from "./bundle-data.js";

const exists = await stat(BUNDLE_PATH).then(
  () => true,
  () => false,
);
if (!exists) {
  const placeholder: DataBundle = {
    source: { repo: "ModoValle/data", ref: "main", commit: null, commit_date: null },
    retailers: [],
    schemas: [],
    tariffs: [],
    gas_tariffs: [],
  };
  await mkdir(dirname(BUNDLE_PATH), { recursive: true });
  await writeFile(BUNDLE_PATH, JSON.stringify(placeholder));
  console.log(`[modovalle] data: wrote placeholder bundle at ${BUNDLE_PATH}`);
}
