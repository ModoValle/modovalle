/**
 * Cross-file checks for commercial brands, shared by pnpm validate:data.
 *
 * - Brand names are unique within each retailer (compared trimmed and case-insensitively).
 * - A non-null tariff brand must equal one of the brands[].name values of its retailer
 *   (exact match).
 */

import { brandNameKey } from "./retailer.js";

export interface ParsedFile {
  name: string;
  data: unknown;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Cross-file brand checks. Returns the number of errors, printed as FAIL lines.
 * Retailers are keyed by their id.
 */
export function checkBrands(retailers: ParsedFile[], tariffs: ParsedFile[]): number {
  let failed = 0;
  const brandsByRetailer = new Map<string, string[]>();
  for (const { name, data } of retailers) {
    if (!isObject(data) || typeof data.id !== "string") continue;
    const brands = Array.isArray(data.brands) ? data.brands : [];
    const names: string[] = [];
    const seen = new Set<string>();
    for (const brand of brands) {
      if (!isObject(brand) || typeof brand.name !== "string") continue;
      names.push(brand.name);
      const key = brandNameKey(brand.name);
      if (seen.has(key)) {
        failed += 1;
        console.error(
          `FAIL ${name}: brands: duplicate brand name ${JSON.stringify(brand.name)} within the retailer`,
        );
      }
      seen.add(key);
    }
    brandsByRetailer.set(data.id, names);
  }
  for (const { name, data } of tariffs) {
    if (!isObject(data) || data.brand === undefined || data.brand === null) continue;
    if (typeof data.brand !== "string" || typeof data.retailer_id !== "string") continue;
    const names = brandsByRetailer.get(data.retailer_id);
    if (names === undefined) {
      failed += 1;
      console.error(
        `FAIL ${name}: brand: retailer ${JSON.stringify(data.retailer_id)} has no retailer file, so brand ${JSON.stringify(data.brand)} cannot be checked`,
      );
    } else if (!names.includes(data.brand)) {
      failed += 1;
      console.error(
        names.length === 0
          ? `FAIL ${name}: brand: ${JSON.stringify(data.brand)} is set but retailer ${JSON.stringify(data.retailer_id)} lists no brands`
          : `FAIL ${name}: brand: ${JSON.stringify(data.brand)} is not one of the brands of retailer ${JSON.stringify(data.retailer_id)} (${names.map((n) => JSON.stringify(n)).join(", ")})`,
      );
    }
  }
  return failed;
}
