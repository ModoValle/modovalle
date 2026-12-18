/**
 * Validates the published data in ModoValle/data against the Zod schemas.
 *
 * Downloads the repository tarball of ModoValle/data main (read-only, public),
 * validates every retailers/*.json file with the retailer schema and, when the
 * tariffs/ folder exists, every tariffs/<retailer_id>/<tariff_id>.json file with the
 * tariff schema. Then it cross-checks brands: brand names are unique within each
 * retailer (trimmed, case-insensitive), and a non-null tariff brand must be one of
 * the brands[].name values of its retailer (exact match). Prints a summary and exits with a non-zero status on any error.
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

import { Retailer, Tariff } from "../src/schema/index.js";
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

    const tariffsDir = join(root, "tariffs");
    let tariffs: Summary | null = null;
    let parsedTariffs: ParsedFile[] = [];
    if (existsSync(tariffsDir)) {
      const tariffFiles = listJsonFiles(tariffsDir, true);
      tariffs = validateFiles(root, tariffFiles, Tariff);
      parsedTariffs = readJsonFiles(root, tariffFiles);
    }
    const brandErrors = checkBrands(parsedRetailers, parsedTariffs);
    console.log(`  brand checks: ${brandErrors === 0 ? "OK" : `${brandErrors} error(s)`}`);

    console.log("");
    console.log("Summary");
    console.log(
      `  retailers: ${retailers.checked} checked, ${retailers.checked - retailers.failed} valid, ${retailers.failed} invalid`,
    );
    console.log(
      tariffs
        ? `  tariffs:   ${tariffs.checked} checked, ${tariffs.checked - tariffs.failed} valid, ${tariffs.failed} invalid`
        : "  tariffs:   no tariffs/ folder, skipped",
    );
    const failed = retailers.failed + (tariffs?.failed ?? 0) + brandErrors;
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
