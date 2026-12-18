/**
 * Validates the published data in ModoValle/data against the Zod schemas.
 *
 * Downloads the repository tarball of ModoValle/data main (read-only, public),
 * validates every retailers/*.json file with the retailer schema, every
 * tariffs/electricity/<retailer_id>/<tariff_id>.json file with the electricity tariff
 * schema, and every tariffs/gas/<retailer_id>/<tariff_id>.json file with the gas tariff
 * schema. Then it verifies parent retailer energy blocks and cross-checks brands:
 * brand names are unique within each retailer (trimmed, case-insensitive), and a
 * non-null tariff brand must be one of the brands[].name values of its retailer.
 * Prints a summary and exits with a non-zero status on any error.
 *
 * Usage: pnpm validate:data
 * Set MODOVALLE_DATA_DIR to validate a local checkout of the data repository instead
 * of downloading it.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";

import type { z } from "zod";

import { GasTariff, Retailer, Tariff } from "../src/schema/index.js";
import { checkBrands, type ParsedFile } from "../src/schema/brand-checks.js";

const DATA_TARBALL = "https://github.com/ModoValle/data/archive/refs/heads/main.tar.gz";

interface Summary {
  checked: number;
  failed: number;
}

function listJsonFiles(dir: string, recursive: boolean): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory() && recursive) {
      files.push(...listJsonFiles(path, true));
    } else if (entry.isFile() && entry.name.endsWith(".json")) {
      files.push(path);
    }
  }
  return files.sort();
}

function validateFiles(root: string, files: string[], schema: z.ZodType): Summary {
  let failed = 0;
  for (const file of files) {
    const name = relative(root, file);
    let data: unknown;
    try {
      data = JSON.parse(readFileSync(file, "utf8"));
    } catch (error) {
      failed += 1;
      console.error(
        `FAIL ${name}: invalid JSON (${error instanceof Error ? error.message : String(error)})`,
      );
      continue;
    }
    const result = schema.safeParse(data);
    if (!result.success) {
      failed += 1;
      for (const issue of result.error.issues) {
        const path = issue.path.length > 0 ? issue.path.join(".") : "(root)";
        console.error(`FAIL ${name}: ${path}: ${issue.message}`);
      }
    }
  }
  return { checked: files.length, failed };
}

/** Reads every JSON file; unreadable files are skipped here (validateFiles reports them). */
function readJsonFiles(root: string, files: string[]): ParsedFile[] {
  const parsed: ParsedFile[] = [];
  for (const file of files) {
    try {
      parsed.push({ name: relative(root, file), data: JSON.parse(readFileSync(file, "utf8")) });
    } catch {
      // Reported by validateFiles.
    }
  }
  return parsed;
}

function checkEnergyBlocks(
  retailers: ParsedFile[],
  tariffs: ParsedFile[],
  energy: "electricity" | "gas",
): number {
  const byId = new Map<string, Record<string, unknown>>();
  for (const { data } of retailers) {
    if (typeof data === "object" && data !== null && !Array.isArray(data)) {
      const id = (data as Record<string, unknown>).id;
      if (typeof id === "string") byId.set(id, data as Record<string, unknown>);
    }
  }
  let errors = 0;
  for (const { name, data } of tariffs) {
    if (typeof data !== "object" || data === null || Array.isArray(data)) continue;
    const retailerId = (data as Record<string, unknown>).retailer_id;
    if (typeof retailerId !== "string") continue;
    const parent = byId.get(retailerId);
    if (!parent) {
      console.error(`FAIL ${name}: parent retailer '${retailerId}' not found`);
      errors += 1;
    } else if (typeof parent[energy] !== "object" || parent[energy] === null) {
      console.error(`FAIL ${name}: retailer '${retailerId}' has ${energy}: null`);
      errors += 1;
    }
  }
  return errors;
}

async function downloadData(dir: string): Promise<string> {
  const response = await fetch(DATA_TARBALL);
  if (!response.ok) {
    throw new Error(`download of ${DATA_TARBALL} failed (HTTP ${response.status})`);
  }
  const archive = join(dir, "data.tar.gz");
  writeFileSync(archive, Buffer.from(await response.arrayBuffer()));
  execFileSync("tar", ["-xzf", archive, "-C", dir]);
  return join(dir, "data-main");
}

async function main(): Promise<number> {
  const tempDir = mkdtempSync(join(tmpdir(), "modovalle-validate-data-"));
  try {
    const localDir = process.env.MODOVALLE_DATA_DIR;
    const root = localDir ? localDir : await downloadData(tempDir);
    console.log(
      localDir ? `Validating local data directory ${localDir}` : `Validating ${DATA_TARBALL}`,
    );

    const retailersDir = join(root, "retailers");
    if (!existsSync(retailersDir)) {
      console.error("ERROR: retailers/ not found in the data.");
      return 1;
    }
    const retailerFiles = listJsonFiles(retailersDir, false);
    if (retailerFiles.length === 0) {
      console.error("ERROR: no retailer files found in retailers/.");
      return 1;
    }
    const retailers = validateFiles(root, retailerFiles, Retailer);
    const parsedRetailers = readJsonFiles(root, retailerFiles);

    const electricityDir = join(root, "tariffs", "electricity");
    let electricityTariffs: Summary | null = null;
    let parsedElectricity: ParsedFile[] = [];
    if (existsSync(electricityDir)) {
      const files = listJsonFiles(electricityDir, true);
      electricityTariffs = validateFiles(root, files, Tariff);
      parsedElectricity = readJsonFiles(root, files);
    }

    const gasDir = join(root, "tariffs", "gas");
    let gasTariffs: Summary | null = null;
    let parsedGas: ParsedFile[] = [];
    if (existsSync(gasDir)) {
      const files = listJsonFiles(gasDir, true);
      gasTariffs = validateFiles(root, files, GasTariff);
      parsedGas = readJsonFiles(root, files);
    }

    const energyErrors =
      checkEnergyBlocks(parsedRetailers, parsedElectricity, "electricity") +
      checkEnergyBlocks(parsedRetailers, parsedGas, "gas");
    const brandErrors = checkBrands(parsedRetailers, [...parsedElectricity, ...parsedGas]);
    console.log(`  brand checks: ${brandErrors === 0 ? "OK" : `${brandErrors} error(s)`}`);
    console.log(`  energy block checks: ${energyErrors === 0 ? "OK" : `${energyErrors} error(s)`}`);

    console.log("");
    console.log("Summary");
    console.log(
      `  retailers:           ${retailers.checked} checked, ${retailers.checked - retailers.failed} valid, ${retailers.failed} invalid`,
    );
    console.log(
      electricityTariffs
        ? `  electricity tariffs: ${electricityTariffs.checked} checked, ${electricityTariffs.checked - electricityTariffs.failed} valid, ${electricityTariffs.failed} invalid`
        : "  electricity tariffs: no tariffs/electricity/ folder, skipped",
    );
    console.log(
      gasTariffs
        ? `  gas tariffs:         ${gasTariffs.checked} checked, ${gasTariffs.checked - gasTariffs.failed} valid, ${gasTariffs.failed} invalid`
        : "  gas tariffs:         no tariffs/gas/ folder, skipped",
    );
    const failed =
      retailers.failed +
      (electricityTariffs?.failed ?? 0) +
      (gasTariffs?.failed ?? 0) +
      brandErrors +
      energyErrors;
    console.log(failed === 0 ? "Result: OK" : `Result: ${failed} invalid file(s)`);
    return failed === 0 ? 0 : 1;
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
}

main().then(
  (code) => {
    process.exitCode = code;
  },
  (error: unknown) => {
    console.error(`ERROR: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  },
);
