/**
 * Read-only MCP tools over the bundled retailer data.
 *
 * Every value returned comes from the bundled files or from the bundle metadata
 * (commit SHA and date). Unknown values stay null. Each retailer carries the
 * GitHub URL of its file and its evidence URLs, plus its checked_at.
 */
import { z } from "zod";

import {
  DATA_REPO_URL,
  DISCLAIMER,
  LICENSE,
  LICENSE_URL,
  getDataset,
  normaliseTaxId,
  normaliseText,
  type Dataset,
  type IndexedRetailer,
} from "./dataset.js";

export const DEFAULT_LIMIT = 20;
export const MAX_LIMIT = 100;

export const SELLS_TO_HOUSEHOLDS = ["yes", "no_public_prices", "no", "unclear"] as const;
export const RETAILER_STATUS = ["active", "deregistered"] as const;

export interface RetailerSource {
  /** GitHub URL of the retailer file in ModoValle/data, at the bundled commit. */
  source_url: string;
  /** Evidence URLs recorded in the retailer file. Empty when the file has none. */
  evidence_urls: string[];
  /** When the retailer data was last checked. Null when the file has no date. */
  checked_at: string | null;
}

function sourceOf(r: IndexedRetailer): RetailerSource {
  return { source_url: r.source_url, evidence_urls: r.evidence_urls, checked_at: r.checked_at };
}

function datasetRef(ds: Dataset) {
  return {
    data_commit: ds.data_commit,
    data_date: ds.data_date,
    data_commit_url: ds.data_commit_url,
  };
}

export const searchInput = {
  query: z
    .string()
    .trim()
    .min(1)
    .optional()
    .describe(
      "Text to look for in the retailer name or tax id (Spanish NIF/CIF). Case- and accent-insensitive; matches any part of the name. All words must appear. Omit to list retailers matching only the filters.",
    ),
  sells_to_households: z
    .enum(SELLS_TO_HOUSEHOLDS)
    .optional()
    .describe(
      "Filter by whether the retailer sells to households: 'yes' (publishes household prices), 'no_public_prices' (sells to households but publishes no prices), 'no' (does not sell to households), 'unclear' (could not be determined). Deregistered retailers have no value and never match this filter.",
    ),
  status: z
    .enum(RETAILER_STATUS)
    .optional()
    .describe(
      "Filter by census status: 'active' (currently in the CNMC census) or 'deregistered' (removed from the census). Omit for both.",
    ),
  limit: z
    .int()
    .min(1)
    .max(MAX_LIMIT)
    .optional()
    .describe(`Maximum number of results to return (1-${MAX_LIMIT}). Default ${DEFAULT_LIMIT}.`),
  offset: z
    .int()
    .min(0)
    .optional()
    .describe("Number of matching results to skip, for paging. Default 0."),
};

export const getRetailerInput = {
  id: z
    .string()
    .trim()
    .min(1)
    .describe(
      "Retailer id (slug), exactly as returned by search_retailers, e.g. 'electra-norte'. A tax id (NIF/CIF) is also accepted.",
    ),
};

export type SearchArgs = {
  query?: string | undefined;
  sells_to_households?: (typeof SELLS_TO_HOUSEHOLDS)[number] | undefined;
  status?: (typeof RETAILER_STATUS)[number] | undefined;
  limit?: number | undefined;
  offset?: number | undefined;
};

function matchesQuery(r: IndexedRetailer, query: string): boolean {
  const text = normaliseText(query);
  const tax = normaliseTaxId(query);
  if (tax.length >= 3 && r.taxKey !== null && r.taxKey.includes(tax)) return true;
  const words = text.split(" ").filter((w) => w !== "");
  return words.every((w) => r.nameKey.includes(w) || r.idKey.includes(w));
}

export function searchRetailers(args: SearchArgs, ds: Dataset = getDataset()) {
  const limit = args.limit ?? DEFAULT_LIMIT;
  const offset = args.offset ?? 0;
  const matches = ds.retailers.filter((r) => {
    if (args.status !== undefined && r.status !== args.status) return false;
    if (
      args.sells_to_households !== undefined &&
      r.sells_to_households !== args.sells_to_households
    ) {
      return false;
    }
    if (args.query !== undefined && !matchesQuery(r, args.query)) return false;
    return true;
  });
  const page = matches.slice(offset, offset + limit);
  return {
    query: args.query ?? null,
    filters: {
      sells_to_households: args.sells_to_households ?? null,
      status: args.status ?? null,
    },
    total_matches: matches.length,
    offset,
    limit,
    results: page.map((r) => ({
      id: r.id,
      name: r.record.name ?? null,
      tax_id: r.record.tax_id ?? null,
      status: r.status,
      sells_to_households: r.sells_to_households,
      website: r.record.website ?? null,
      ...sourceOf(r),
    })),
    ...datasetRef(ds),
    license: LICENSE,
    license_url: LICENSE_URL,
    disclaimer: DISCLAIMER,
  };
}

export function getRetailer(args: { id: string }, ds: Dataset = getDataset()) {
  const wanted = args.id.trim();
  let found = ds.byId.get(wanted);
  if (!found) {
    const lower = wanted.toLowerCase();
    found = ds.retailers.find((r) => r.id.toLowerCase() === lower);
  }
  if (!found) {
    const tax = normaliseTaxId(wanted);
    const byTax = ds.retailers.filter((r) => r.taxKey !== null && r.taxKey === tax);
    if (byTax.length === 1) found = byTax[0];
  }
  if (!found) {
    return {
      found: false as const,
      id: wanted,
      message: `No retailer with id or tax id '${wanted}'. Use search_retailers to find the id.`,
      ...datasetRef(ds),
    };
  }
  return {
    found: true as const,
    retailer: found.record,
    ...sourceOf(found),
    ...datasetRef(ds),
    license: LICENSE,
    license_url: LICENSE_URL,
    disclaimer: DISCLAIMER,
  };
}

function countBy(values: (string | null)[], keys: readonly string[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const key of keys) counts[key] = 0;
  let nulls = 0;
  for (const v of values) {
    if (v === null) nulls += 1;
    else counts[v] = (counts[v] ?? 0) + 1;
  }
  counts.null = nulls;
  return counts;
}

export function datasetInfo(ds: Dataset = getDataset()) {
  return {
    retailers: ds.retailers.length,
    by_status: countBy(
      ds.retailers.map((r) => r.status),
      RETAILER_STATUS,
    ),
    by_sells_to_households: countBy(
      ds.retailers.map((r) => r.sells_to_households),
      SELLS_TO_HOUSEHOLDS,
    ),
    ...datasetRef(ds),
    source_url: ds.data_commit_url ?? DATA_REPO_URL,
    data_repo_url: DATA_REPO_URL,
    license: LICENSE,
    license_url: LICENSE_URL,
    attribution: "Modo Valle",
    disclaimer: DISCLAIMER,
  };
}
