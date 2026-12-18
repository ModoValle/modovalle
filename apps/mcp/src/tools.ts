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
  type IndexedTariff,
  findBrand,
} from "./dataset.js";
import {
  SURPLUS_TYPES,
  energyPricesExTax,
  hasExTaxPrices,
  hasSurplusCompensation,
  mandatoryFees,
  permanenceOf,
  powerPricesEurKwDayExTax,
  serviceAreaOf,
  surplusSummary,
} from "./normalize.js";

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
      "Text to look for in the retailer name, tax id (Spanish NIF/CIF) or the name of one of its commercial brands. Case- and accent-insensitive; matches any part of the name. All words must appear. Omit to list retailers matching only the filters.",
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
  return words.every(
    (w) => r.nameKey.includes(w) || r.idKey.includes(w) || r.brandKeys.some((b) => b.includes(w)),
  );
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
      brands: r.record.brands ?? null,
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
    tariffs: (ds.tariffsByRetailer.get(found.id) ?? []).map(tariffSummary),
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
    tariffs: ds.tariffs.length,
    tariffs_by_pricing_type: countBy(
      ds.tariffs.map((t) => t.pricing_type),
      PRICING_TYPES,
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

export const PRICING_TYPES = ["fixed", "time_of_use", "indexed", "flat_fee"] as const;
export const TARIFF_STATUS = ["active", "discontinued", "unknown"] as const;

export const searchTariffsInput = {
  retailer_id: z
    .string()
    .trim()
    .min(1)
    .optional()
    .describe(
      "Only tariffs of this retailer. Retailer id (slug), exactly as returned by search_retailers, e.g. 'octopus-energy'.",
    ),
  pricing_type: z
    .enum(PRICING_TYPES)
    .optional()
    .describe(
      "Filter by pricing type: 'fixed' (one energy price all day), 'time_of_use' (energy price depends on the time or period), 'indexed' (follows a market index such as PVPC or OMIE plus a margin), 'flat_fee' (fixed monthly amount for an energy allowance). Tariffs whose pricing_type is null (not published) only appear when this filter is omitted.",
    ),
  status: z
    .enum(TARIFF_STATUS)
    .optional()
    .describe(
      "Filter by tariff status: 'active' (currently offered), 'discontinued' (no longer offered) or 'unknown' (the source does not say). Omit for all.",
    ),
  unusual: z
    .boolean()
    .optional()
    .describe(
      "Filter by the unusual flag: true for tariffs marked as unusual (special conditions, see unusual_reason), false for the others. Omit for all.",
    ),
  brand: z
    .string()
    .trim()
    .min(1)
    .optional()
    .describe(
      "Only tariffs sold under this commercial brand, matched against the tariff's brand name, case- and accent-insensitive, e.g. 'Chippio'. Tariffs without a brand never match this filter.",
    ),
  permanence: z
    .boolean()
    .optional()
    .describe(
      "Filter by lock-in (permanencia): true for tariffs with permanence, false for tariffs that explicitly have no permanence. Tariffs whose permanence is not published match neither value. Omit for all.",
    ),
  has_surplus_compensation: z
    .boolean()
    .optional()
    .describe(
      "Filter by surplus compensation for self-consumption (compensacion de excedentes): true for tariffs that offer it, false for tariffs that explicitly do not. Tariffs where this is not published match neither value. Omit for all.",
    ),
  surplus_type: z
    .enum(SURPLUS_TYPES)
    .optional()
    .describe(
      "Filter by surplus compensation type: 'fixed' (a published EUR/kWh price), 'indexed' (follows an index), 'none' (no compensation offered) or 'not_published' (price or availability not published). Omit for all.",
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

export type SearchTariffsArgs = {
  retailer_id?: string | undefined;
  pricing_type?: (typeof PRICING_TYPES)[number] | undefined;
  status?: (typeof TARIFF_STATUS)[number] | undefined;
  unusual?: boolean | undefined;
  brand?: string | undefined;
  permanence?: boolean | undefined;
  has_surplus_compensation?: boolean | undefined;
  surplus_type?: (typeof SURPLUS_TYPES)[number] | undefined;
  limit?: number | undefined;
  offset?: number | undefined;
};

export const getTariffInput = {
  retailer_id: z
    .string()
    .trim()
    .min(1)
    .describe("Retailer id (slug), as returned by search_tariffs or get_retailer."),
  tariff_id: z
    .string()
    .trim()
    .min(1)
    .describe("Tariff id (slug), as returned by search_tariffs or in get_retailer tariffs."),
};

function tariffSummary(t: IndexedTariff) {
  return {
    tariff_id: t.tariff_id,
    name: t.record.name ?? null,
    brand: t.brand,
    pricing_type: t.pricing_type,
  };
}

export function searchTariffs(args: SearchTariffsArgs, ds: Dataset = getDataset()) {
  const limit = args.limit ?? DEFAULT_LIMIT;
  const offset = args.offset ?? 0;
  const retailerId = args.retailer_id?.trim().toLowerCase();
  const brandKey = args.brand === undefined ? undefined : normaliseText(args.brand);
  const matches = ds.tariffs.filter((t) => {
    if (retailerId !== undefined && t.retailer_id.toLowerCase() !== retailerId) return false;
    if (brandKey !== undefined && t.brandKey !== brandKey) return false;
    if (args.pricing_type !== undefined && t.pricing_type !== args.pricing_type) return false;
    if (args.status !== undefined && t.status !== args.status) return false;
    if (args.unusual !== undefined && t.unusual !== args.unusual) return false;
    if (args.permanence !== undefined && permanenceOf(t.record).permanence !== args.permanence) {
      return false;
    }
    if (
      args.has_surplus_compensation !== undefined &&
      hasSurplusCompensation(t.record) !== args.has_surplus_compensation
    ) {
      return false;
    }
    if (args.surplus_type !== undefined && surplusSummary(t.record)?.type !== args.surplus_type) {
      return false;
    }
    return true;
  });
  const page = matches.slice(offset, offset + limit);
  return {
    filters: {
      retailer_id: args.retailer_id ?? null,
      pricing_type: args.pricing_type ?? null,
      status: args.status ?? null,
      unusual: args.unusual ?? null,
      brand: args.brand ?? null,
      permanence: args.permanence ?? null,
      has_surplus_compensation: args.has_surplus_compensation ?? null,
      surplus_type: args.surplus_type ?? null,
    },
    total_matches: matches.length,
    offset,
    limit,
    results: page.map((t) => {
      const fees = mandatoryFees(t.record);
      const lock = permanenceOf(t.record);
      return {
        retailer_id: t.retailer_id,
        tariff_id: t.tariff_id,
        name: t.record.name ?? null,
        brand: t.brand,
        pricing_type: t.pricing_type,
        status: t.status,
        unusual: t.unusual,
        energy_periods: t.record.energy_periods ?? null,
        energy_price_eur_kwh: t.record.energy_price_eur_kwh ?? null,
        energy_price_unit: t.record.energy_price_unit ?? null,
        power_price: t.record.power_price ?? null,
        prices_include_taxes:
          typeof t.record.taxes === "object" && t.record.taxes !== null
            ? ((t.record.taxes as Record<string, unknown>).prices_include_taxes ?? null)
            : null,
        prices_ex_tax: hasExTaxPrices(t.record),
        energy_price_eur_kwh_ex_tax: energyPricesExTax(t.record),
        power_price_eur_kw_day_ex_tax: powerPricesEurKwDayExTax(t.record),
        mandatory_fees_eur_month_ex_tax: fees.eur_month_ex_tax,
        mandatory_fees_count: fees.count,
        optional_fees_count: fees.optional_count,
        surplus_compensation: surplusSummary(t.record),
        permanence: lock.permanence,
        permanence_months: lock.permanence_months,
        service_area: serviceAreaOf(ds.byId.get(t.retailer_id)?.record),
        url: t.record.url ?? null,
        source_url: t.source_url,
        checked_at: t.record.checked_at ?? null,
      };
    }),
    ...datasetRef(ds),
    license: LICENSE,
    license_url: LICENSE_URL,
    disclaimer: DISCLAIMER,
  };
}

export function getTariff(
  args: { retailer_id: string; tariff_id: string },
  ds: Dataset = getDataset(),
) {
  const retailerId = args.retailer_id.trim();
  const tariffId = args.tariff_id.trim();
  const list = ds.tariffsByRetailer.get(retailerId) ?? [];
  const found =
    list.find((t) => t.tariff_id === tariffId) ??
    list.find((t) => t.tariff_id.toLowerCase() === tariffId.toLowerCase());
  if (!found) {
    return {
      found: false as const,
      retailer_id: retailerId,
      tariff_id: tariffId,
      message: `No tariff '${tariffId}' for retailer '${retailerId}'. Use search_tariffs to find tariff ids.`,
      ...datasetRef(ds),
    };
  }
  const retailer = ds.byId.get(found.retailer_id);
  const brandDetails =
    found.brand !== null && retailer !== undefined ? findBrand(retailer.record, found.brand) : null;
  return {
    found: true as const,
    tariff: found.record,
    brand_details: brandDetails,
    source_url: found.source_url,
    evidence: found.record.evidence ?? null,
    checked_at: found.record.checked_at ?? null,
    ...datasetRef(ds),
    license: LICENSE,
    license_url: LICENSE_URL,
    disclaimer: DISCLAIMER,
  };
}
