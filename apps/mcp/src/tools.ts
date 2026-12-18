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
import {
  EXCLUSION_REASONS,
  TAX_RATES_VERSION,
  TERRITORIES,
  compareResults,
  evaluateTariff,
  territoryTaxes,
  type EstimateInput,
  type EstimateResult,
  type ExclusionReason,
  type Territory,
} from "./estimate.js";
import {
  GAS_ESTIMATE_PRICING_TYPES,
  GAS_EXCLUSION_REASONS,
  GAS_PRICING_TYPES,
  GAS_TAX_RATES_VERSION,
  GAS_TERRITORIES,
  GAS_TOLLS,
  compareGasResults,
  evaluateGasTariff,
  gasFeesSummary,
  hasGasToll,
  normalizedGasTolls,
  selectGasToll,
  type GasEstimateInput,
  type GasEstimateResult,
  type GasExclusionReason,
  type GasTerritory,
  type GasToll,
} from "./estimate-gas.js";
import { getGasTaxRates } from "../../../packages/calculator/src/schema/tax-rates.js";

export const DEFAULT_LIMIT = 20;
export const MAX_LIMIT = 100;

export const SELLS_TO_HOUSEHOLDS = ["yes", "no_public_prices", "no", "unclear"] as const;
export const RETAILER_STATUS = ["active", "deregistered"] as const;
export const ENERGY_FILTERS = ["electricity", "gas", "both"] as const;
export type EnergyFilter = (typeof ENERGY_FILTERS)[number];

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
  energy: z
    .enum(ENERGY_FILTERS)
    .optional()
    .describe(
      "Filter by energy supply: 'electricity' (retailers in the CNMC electricity census), 'gas' (retailers in the CNMC gas census), or 'both' (retailers present in both censuses). Omit for all retailers.",
    ),
  sells_to_households: z
    .enum(SELLS_TO_HOUSEHOLDS)
    .optional()
    .describe(
      "Filter by whether the retailer sells to households: 'yes' (publishes household prices), 'no_public_prices' (sells to households but publishes no prices), 'no' (does not sell to households), 'unclear' (could not be determined). Checked on the selected energy block when energy is 'electricity' or 'gas', or on either block when energy is 'both' or omitted.",
    ),
  status: z
    .enum(RETAILER_STATUS)
    .optional()
    .describe(
      "Filter by census status: 'active' (currently in the CNMC census) or 'deregistered' (removed from the census). Checked on the selected energy block when energy is 'electricity' or 'gas', or on either block when energy is 'both' or omitted.",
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
  energy?: EnergyFilter | undefined;
  sells_to_households?: (typeof SELLS_TO_HOUSEHOLDS)[number] | undefined;
  status?: (typeof RETAILER_STATUS)[number] | undefined;
  limit?: number | undefined;
  offset?: number | undefined;
};

function energySummary(record: Record<string, unknown>, key: "electricity" | "gas") {
  const raw = record[key];
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const block = raw as Record<string, unknown>;
  const entries = Array.isArray(block.census_entries) ? block.census_entries : [];
  return {
    status: typeof block.status === "string" ? block.status : null,
    sells_to_households:
      typeof block.sells_to_households === "string" ? block.sells_to_households : null,
    prices_url: typeof block.prices_url === "string" ? block.prices_url : null,
    census_entries_count: entries.length,
  };
}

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
    if (args.energy === "electricity" && !r.has_electricity) return false;
    if (args.energy === "gas" && !r.has_gas) return false;
    if (args.energy === "both" && (!r.has_electricity || !r.has_gas)) return false;

    if (args.status !== undefined) {
      const statusMatches =
        args.energy === "electricity"
          ? r.status === args.status
          : args.energy === "gas"
            ? r.gas_status === args.status
            : r.status === args.status || r.gas_status === args.status;
      if (!statusMatches) return false;
    }
    if (args.sells_to_households !== undefined) {
      const sellsMatches =
        args.energy === "electricity"
          ? r.sells_to_households === args.sells_to_households
          : args.energy === "gas"
            ? r.gas_sells_to_households === args.sells_to_households
            : r.sells_to_households === args.sells_to_households ||
              r.gas_sells_to_households === args.sells_to_households;
      if (!sellsMatches) return false;
    }
    if (args.query !== undefined && !matchesQuery(r, args.query)) return false;
    return true;
  });
  const page = matches.slice(offset, offset + limit);
  return {
    query: args.query ?? null,
    filters: {
      energy: args.energy ?? null,
      sells_to_households: args.sells_to_households ?? null,
      status: args.status ?? null,
    },
    total_matches: matches.length,
    offset,
    limit,
    results: page.map((r) => {
      const primaryStatus = args.energy === "gas" ? r.gas_status : (r.status ?? r.gas_status);
      const primarySells =
        args.energy === "gas"
          ? r.gas_sells_to_households
          : r.has_electricity
            ? r.sells_to_households
            : r.gas_sells_to_households;
      return {
        id: r.id,
        name: r.record.name ?? null,
        tax_id: r.record.tax_id ?? null,
        status: primaryStatus,
        sells_to_households: primarySells,
        electricity: energySummary(r.record, "electricity"),
        gas: energySummary(r.record, "gas"),
        website: r.record.website ?? null,
        brands: r.record.brands ?? null,
        ...sourceOf(r),
      };
    }),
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
    electricity_tariffs: (ds.tariffsByRetailer.get(found.id) ?? []).map(tariffSummary),
    gas_tariffs: (ds.gasTariffsByRetailer.get(found.id) ?? []).map(tariffSummary),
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
  const elecRetailers = ds.retailers.filter((r) => r.has_electricity);
  const gasRetailers = ds.retailers.filter((r) => r.has_gas);
  const gasOnlyRetailers = ds.retailers.filter((r) => !r.has_electricity && r.has_gas);
  const dualRetailers = ds.retailers.filter((r) => r.has_electricity && r.has_gas);
  const elecTariffsByType = countBy(
    ds.tariffs.map((t) => t.pricing_type),
    PRICING_TYPES,
  );
  const gasTariffsByType = countBy(
    ds.gasTariffs.map((t) => t.pricing_type),
    GAS_PRICING_TYPES,
  );
  return {
    retailers: ds.retailers.length,
    electricity_retailers: elecRetailers.length,
    gas_retailers: gasRetailers.length,
    gas_only_retailers: gasOnlyRetailers.length,
    dual_retailers: dualRetailers.length,
    by_status: countBy(
      elecRetailers.map((r) => r.status),
      RETAILER_STATUS,
    ),
    by_sells_to_households: countBy(
      elecRetailers.map((r) => r.sells_to_households),
      SELLS_TO_HOUSEHOLDS,
    ),
    gas_by_status: countBy(
      gasRetailers.map((r) => r.gas_status),
      RETAILER_STATUS,
    ),
    gas_by_sells_to_households: countBy(
      gasRetailers.map((r) => r.gas_sells_to_households),
      SELLS_TO_HOUSEHOLDS,
    ),
    tariffs: ds.tariffs.length,
    tariffs_by_pricing_type: elecTariffsByType,
    electricity_tariffs: ds.tariffs.length,
    electricity_tariffs_by_pricing_type: elecTariffsByType,
    gas_tariffs: ds.gasTariffs.length,
    gas_tariffs_by_pricing_type: gasTariffsByType,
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
    .describe("Retailer id (slug), as returned by search_electricity_tariffs or get_retailer."),
  tariff_id: z
    .string()
    .trim()
    .min(1)
    .describe(
      "Tariff id (slug), as returned by search_electricity_tariffs or in get_retailer electricity_tariffs.",
    ),
};

function tariffSummary(t: IndexedTariff) {
  return {
    tariff_id: t.tariff_id,
    name: t.record.name ?? null,
    brand: t.brand,
    pricing_type: t.pricing_type,
    status: t.status,
    source_url: t.source_url,
    checked_at: t.record.checked_at ?? null,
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
      message: `No electricity tariff '${tariffId}' for retailer '${retailerId}'. Use search_electricity_tariffs to find tariff ids.`,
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

export const ESTIMATE_PRICING_TYPES = ["fixed", "time_of_use"] as const;

const kwh = (description: string) => z.number().nonnegative().optional().describe(description);

export const estimateAnnualCostInput = {
  power_p1_kw: z
    .number()
    .positive()
    .describe("Contracted power in power period P1 (punta), in kW, e.g. 4.6."),
  power_p2_kw: z
    .number()
    .positive()
    .optional()
    .describe(
      "Contracted power in power period P2 (valle), in kW. Defaults to power_p1_kw when omitted.",
    ),
  annual_kwh: kwh(
    "Total annual consumption in kWh, without a period split. Only fixed (single energy price) tariffs can be costed this way; time-of-use tariffs are excluded with reason requires_period_consumption, because no period split is assumed. Give either annual_kwh or the energy_p1_kwh/energy_p2_kwh/energy_p3_kwh split, not both.",
  ),
  energy_p1_kwh: kwh(
    "Annual consumption in energy period P1 (punta), in kWh. Omitted periods count as 0.",
  ),
  energy_p2_kwh: kwh(
    "Annual consumption in energy period P2 (llano), in kWh. Omitted periods count as 0.",
  ),
  energy_p3_kwh: kwh(
    "Annual consumption in energy period P3 (valle), in kWh. Omitted periods count as 0.",
  ),
  surplus_kwh: kwh(
    "Annual solar surplus fed into the grid, in kWh. Default 0. Credited only when the tariff offers a fixed surplus price stored ex-tax, and capped at the energy term.",
  ),
  include_taxes: z
    .boolean()
    .optional()
    .describe(
      "true to add the electricity tax (IEE) and VAT/IGIC/IPSI to the annual total; false for ex-tax totals. Default false. The response echoes the value and the rates.",
    ),
  territory: z
    .enum(TERRITORIES)
    .optional()
    .describe(
      "Tax territory: 'peninsula_balears' (VAT), 'canarias' (IGIC) or 'ceuta_melilla' (IPSI). Default 'peninsula_balears'. Also used to exclude tariffs whose retailer clearly does not serve that territory.",
    ),
  retailer_id: z
    .string()
    .trim()
    .min(1)
    .optional()
    .describe(
      "Only tariffs of this retailer. Retailer id (slug), as returned by search_retailers.",
    ),
  brand: z
    .string()
    .trim()
    .min(1)
    .optional()
    .describe("Only tariffs sold under this commercial brand, case- and accent-insensitive."),
  pricing_type: z
    .enum(ESTIMATE_PRICING_TYPES)
    .optional()
    .describe("Only tariffs of this pricing type: 'fixed' or 'time_of_use'."),
  permanence: z
    .boolean()
    .optional()
    .describe(
      "true for tariffs with permanence, false for tariffs explicitly without permanence. Unknown permanence matches neither.",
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
    .describe("Number of ranked results to skip, for paging. Default 0."),
};

export type EstimateAnnualCostArgs = {
  power_p1_kw: number;
  power_p2_kw?: number | undefined;
  annual_kwh?: number | undefined;
  energy_p1_kwh?: number | undefined;
  energy_p2_kwh?: number | undefined;
  energy_p3_kwh?: number | undefined;
  surplus_kwh?: number | undefined;
  include_taxes?: boolean | undefined;
  territory?: Territory | undefined;
  retailer_id?: string | undefined;
  brand?: string | undefined;
  pricing_type?: (typeof ESTIMATE_PRICING_TYPES)[number] | undefined;
  permanence?: boolean | undefined;
  limit?: number | undefined;
  offset?: number | undefined;
};

export const ESTIMATE_ASSUMPTIONS = [
  "Annual cost for one year of 365 days, using the stored ex-tax prices (taxes.ex_tax).",
  "Energy: fixed tariffs use the single energy price times total kWh; time-of-use tariffs use each P1/P2/P3 consumption times its period price.",
  "Power: (power_p1_kw x P1 price + power_p2_kw x P2 price) in EUR/kW/day ex-tax x 365. EUR/kW/year prices are divided by 365 and EUR/kW/month prices multiplied by 12/365.",
  "Mandatory fees: monthly ex-tax fees x 12. Tariffs whose mandatory fees are not published or have an unknown amount or tax basis are excluded.",
  "Surplus: credited only for a fixed surplus price stored ex-tax, and never more than the energy term.",
  "Taxes, when include_taxes is true: IEE on the electricity base (energy - surplus credit + power), then VAT/IGIC/IPSI on that base + IEE.",
  "Mandatory fees can be subject to IEE plus VAT/IGIC/IPSI or to VAT/IGIC/IPSI only, and fees[] has no structured field that says which. When taxes are applied, tariffs with mandatory fees above 0 are excluded with reason unknown_mandatory_fees_tax_regime. When taxes are not applied, they stay comparable because all amounts are ex-tax.",
  "Excludes promotions, introductory offers (intro_offer) and conditional discounts (extras).",
  "Excludes regulated meter rental and social bonus financing.",
  "Excluded from the ranking: indexed and flat-fee tariffs, unusual tariffs, discontinued tariffs, tariffs without stored ex-tax prices or with missing required prices, tariffs with unknown mandatory fees, time-of-use tariffs when no period split is given, and tariffs whose retailer clearly does not serve the territory.",
  "No missing value is invented.",
];

export function estimateAnnualCost(args: EstimateAnnualCostArgs, ds: Dataset = getDataset()) {
  const split =
    args.energy_p1_kwh !== undefined ||
    args.energy_p2_kwh !== undefined ||
    args.energy_p3_kwh !== undefined;
  const fail = (message: string) => ({
    error: true as const,
    message,
    ...datasetRef(ds),
  });
  if (split && args.annual_kwh !== undefined) {
    return fail(
      "Give either annual_kwh or the energy_p1_kwh/energy_p2_kwh/energy_p3_kwh split, not both.",
    );
  }
  if (!split && args.annual_kwh === undefined) {
    return fail("Give annual_kwh or the energy_p1_kwh/energy_p2_kwh/energy_p3_kwh split.");
  }
  if (
    split &&
    (args.energy_p1_kwh ?? 0) + (args.energy_p2_kwh ?? 0) + (args.energy_p3_kwh ?? 0) <= 0
  ) {
    return fail(
      "The energy_p1_kwh/energy_p2_kwh/energy_p3_kwh split must add up to more than 0 kWh.",
    );
  }

  const territory = args.territory ?? "peninsula_balears";
  const includeTaxes = args.include_taxes ?? false;
  const powerP2 = args.power_p2_kw ?? args.power_p1_kw;
  const input: EstimateInput = {
    power_p1_kw: args.power_p1_kw,
    power_p2_kw: powerP2,
    annual_kwh: args.annual_kwh,
    energy_p1_kwh: args.energy_p1_kwh,
    energy_p2_kwh: args.energy_p2_kwh,
    energy_p3_kwh: args.energy_p3_kwh,
    surplus_kwh: args.surplus_kwh ?? 0,
    include_taxes: includeTaxes,
    territory,
  };
  const taxes = territoryTaxes(territory, Math.max(args.power_p1_kw, powerP2));

  const retailerId = args.retailer_id?.trim().toLowerCase();
  const brandKey = args.brand === undefined ? undefined : normaliseText(args.brand);
  const candidates = ds.tariffs.filter((t) => {
    if (retailerId !== undefined && t.retailer_id.toLowerCase() !== retailerId) return false;
    if (brandKey !== undefined && t.brandKey !== brandKey) return false;
    if (args.pricing_type !== undefined && t.pricing_type !== args.pricing_type) return false;
    if (args.permanence !== undefined && permanenceOf(t.record).permanence !== args.permanence) {
      return false;
    }
    return true;
  });

  const results: EstimateResult[] = [];
  const excludedByReason: Record<string, number> = {};
  for (const reason of EXCLUSION_REASONS) excludedByReason[reason] = 0;
  const excludedSample: { retailer_id: string; tariff_id: string; reason: ExclusionReason }[] = [];
  for (const t of candidates) {
    const outcome = evaluateTariff(t, ds.byId.get(t.retailer_id)?.record, input, taxes);
    if (outcome.ok) {
      results.push(outcome.result);
    } else {
      excludedByReason[outcome.reason] = (excludedByReason[outcome.reason] ?? 0) + 1;
      if (excludedSample.length < 10) {
        excludedSample.push({
          retailer_id: t.retailer_id,
          tariff_id: t.tariff_id,
          reason: outcome.reason,
        });
      }
    }
  }
  results.sort(compareResults);
  const limit = args.limit ?? DEFAULT_LIMIT;
  const offset = args.offset ?? 0;
  const excludedCount = candidates.length - results.length;
  const taxesApplied = includeTaxes && taxes.indirect_tax_rate !== null;

  return {
    error: false as const,
    inputs: {
      power_p1_kw: args.power_p1_kw,
      power_p2_kw: powerP2,
      power_p2_kw_defaulted: args.power_p2_kw === undefined,
      annual_kwh: args.annual_kwh ?? null,
      energy_p1_kwh: split ? (args.energy_p1_kwh ?? 0) : null,
      energy_p2_kwh: split ? (args.energy_p2_kwh ?? 0) : null,
      energy_p3_kwh: split ? (args.energy_p3_kwh ?? 0) : null,
      surplus_kwh: input.surplus_kwh,
      include_taxes: includeTaxes,
      territory,
    },
    taxes: {
      applied: taxesApplied,
      territory,
      rates_version: TAX_RATES_VERSION,
      electricity_tax_rate: taxes.electricity_tax_rate,
      indirect_tax_name: taxes.indirect_tax_name,
      indirect_tax_rate: taxes.indirect_tax_rate,
      note: taxes.note,
      excluded_regulated_charges:
        "Regulated meter rental and social bonus financing are not included.",
      mandatory_fees_tax_regime:
        "Whether a mandatory fee is subject to IEE is not stored in a structured field. When taxes are applied, tariffs with mandatory fees above 0 are excluded (unknown_mandatory_fees_tax_regime); when taxes are not applied, they are included ex-tax.",
    },
    filters: {
      retailer_id: args.retailer_id ?? null,
      brand: args.brand ?? null,
      pricing_type: args.pricing_type ?? null,
      permanence: args.permanence ?? null,
    },
    candidates: candidates.length,
    comparable_count: results.length,
    excluded_count: excludedCount,
    excluded_by_reason: excludedByReason,
    excluded_sample: excludedSample,
    offset,
    limit,
    results: results.slice(offset, offset + limit),
    assumptions: ESTIMATE_ASSUMPTIONS,
    ...datasetRef(ds),
    license: LICENSE,
    license_url: LICENSE_URL,
    disclaimer:
      "Estimates are indicative and exclude promotions and discounts. Always check the current price with the retailer before signing a contract.",
  };
}

// ---------------------------------------------------------------------------
// Gas tariff tools
// ---------------------------------------------------------------------------

export const searchGasTariffsInput = {
  retailer_id: z
    .string()
    .trim()
    .min(1)
    .optional()
    .describe(
      "Only gas tariffs of this retailer. Retailer id (slug), as returned by search_retailers.",
    ),
  brand: z
    .string()
    .trim()
    .min(1)
    .optional()
    .describe("Only gas tariffs sold under this commercial brand, case- and accent-insensitive."),
  toll: z
    .enum(GAS_TOLLS)
    .optional()
    .describe(
      "Only gas tariffs that publish a non-null band for this domestic toll: 'rl1' (<= 5,000 kWh/yr), 'rl2' (5,001-15,000 kWh/yr) or 'rl3' (15,001-50,000 kWh/yr).",
    ),
  pricing_type: z
    .enum(GAS_PRICING_TYPES)
    .optional()
    .describe(
      "Filter by pricing type: 'regulated_tur' (quarterly BOE regulated tariff), 'fixed', 'indexed' (e.g. MIBGAS + margin) or 'flat_fee'.",
    ),
  status: z
    .enum(TARIFF_STATUS)
    .optional()
    .describe("Filter by tariff status: 'active', 'discontinued' or 'unknown'. Omit for all."),
  permanence: z
    .boolean()
    .optional()
    .describe(
      "Filter by lock-in (permanencia): true for tariffs with permanence, false for tariffs explicitly without permanence. Unknown permanence matches neither.",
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

export type SearchGasTariffsArgs = {
  retailer_id?: string | undefined;
  brand?: string | undefined;
  toll?: GasToll | undefined;
  pricing_type?: (typeof GAS_PRICING_TYPES)[number] | undefined;
  status?: (typeof TARIFF_STATUS)[number] | undefined;
  permanence?: boolean | undefined;
  limit?: number | undefined;
  offset?: number | undefined;
};

export function searchGasTariffs(args: SearchGasTariffsArgs, ds: Dataset = getDataset()) {
  const limit = args.limit ?? DEFAULT_LIMIT;
  const offset = args.offset ?? 0;
  const retailerId = args.retailer_id?.trim().toLowerCase();
  const brandKey = args.brand === undefined ? undefined : normaliseText(args.brand);
  const matches = ds.gasTariffs.filter((t) => {
    if (retailerId !== undefined && t.retailer_id.toLowerCase() !== retailerId) return false;
    if (brandKey !== undefined && t.brandKey !== brandKey) return false;
    if (args.toll !== undefined && !hasGasToll(t.record, args.toll)) return false;
    if (args.pricing_type !== undefined && t.pricing_type !== args.pricing_type) return false;
    if (args.status !== undefined && t.status !== args.status) return false;
    if (args.permanence !== undefined && permanenceOf(t.record).permanence !== args.permanence) {
      return false;
    }
    return true;
  });
  const page = matches.slice(offset, offset + limit);
  return {
    filters: {
      retailer_id: args.retailer_id ?? null,
      brand: args.brand ?? null,
      toll: args.toll ?? null,
      pricing_type: args.pricing_type ?? null,
      status: args.status ?? null,
      permanence: args.permanence ?? null,
    },
    total_matches: matches.length,
    offset,
    limit,
    results: page.map((t) => {
      const lock = permanenceOf(t.record);
      return {
        retailer_id: t.retailer_id,
        tariff_id: t.tariff_id,
        name: t.record.name ?? null,
        brand: t.brand,
        pricing_type: t.pricing_type,
        status: t.status,
        unusual: t.unusual,
        effective_from:
          typeof t.record.effective_from === "string" ? t.record.effective_from : null,
        effective_until:
          typeof t.record.effective_until === "string" ? t.record.effective_until : null,
        tolls: normalizedGasTolls(t.record),
        prices_include_taxes:
          typeof t.record.taxes === "object" && t.record.taxes !== null
            ? ((t.record.taxes as Record<string, unknown>).prices_include_taxes ?? null)
            : null,
        fees: gasFeesSummary(t.record),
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

export const getGasTariffInput = {
  retailer_id: z
    .string()
    .trim()
    .min(1)
    .describe("Retailer id (slug), as returned by search_gas_tariffs or get_retailer."),
  tariff_id: z
    .string()
    .trim()
    .min(1)
    .describe(
      "Gas tariff id (slug), as returned by search_gas_tariffs or in get_retailer gas_tariffs.",
    ),
};

export function getGasTariff(
  args: { retailer_id: string; tariff_id: string },
  ds: Dataset = getDataset(),
) {
  const retailerId = args.retailer_id.trim();
  const tariffId = args.tariff_id.trim();
  const list = ds.gasTariffsByRetailer.get(retailerId) ?? [];
  const found =
    list.find((t) => t.tariff_id === tariffId) ??
    list.find((t) => t.tariff_id.toLowerCase() === tariffId.toLowerCase());
  if (!found) {
    return {
      found: false as const,
      retailer_id: retailerId,
      tariff_id: tariffId,
      message: `No gas tariff '${tariffId}' for retailer '${retailerId}'. Use search_gas_tariffs to find tariff ids.`,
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

export const estimateAnnualGasCostInput = {
  annual_kwh: z
    .number()
    .positive()
    .describe(
      "Annual natural gas consumption in kWh (positive number). Domestic toll bands RL.1-RL.3 cover up to 50,000 kWh/yr.",
    ),
  toll: z
    .enum(GAS_TOLLS)
    .optional()
    .describe(
      "Domestic gas toll band: 'rl1' (<= 5,000 kWh/yr), 'rl2' (5,001-15,000 kWh/yr) or 'rl3' (15,001-50,000 kWh/yr). Auto-selected from annual_kwh when omitted.",
    ),
  include_taxes: z
    .boolean()
    .optional()
    .describe(
      "true to add the domestic hydrocarbon tax (IEH, 0.00234 EUR/kWh volumetric) and 21 % VAT on (fixed + variable + mandatory fees + IEH); false for ex-tax totals. Default false.",
    ),
  territory: z
    .enum(GAS_TERRITORIES)
    .optional()
    .describe(
      "Tax territory for piped natural gas in Spain: 'peninsula_balears' (default and only piped natural gas territory).",
    ),
  retailer_id: z.string().trim().min(1).optional().describe("Only gas tariffs of this retailer."),
  brand: z
    .string()
    .trim()
    .min(1)
    .optional()
    .describe("Only gas tariffs sold under this commercial brand, case- and accent-insensitive."),
  pricing_type: z
    .enum(GAS_ESTIMATE_PRICING_TYPES)
    .optional()
    .describe("Only gas tariffs of this pricing type: 'regulated_tur' or 'fixed'."),
  permanence: z
    .boolean()
    .optional()
    .describe(
      "true for tariffs with permanence, false for tariffs explicitly without permanence. Unknown permanence matches neither.",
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
    .describe("Number of ranked results to skip, for paging. Default 0."),
};

export type EstimateAnnualGasCostArgs = {
  annual_kwh: number;
  toll?: GasToll | undefined;
  include_taxes?: boolean | undefined;
  territory?: GasTerritory | undefined;
  retailer_id?: string | undefined;
  brand?: string | undefined;
  pricing_type?: (typeof GAS_ESTIMATE_PRICING_TYPES)[number] | undefined;
  permanence?: boolean | undefined;
  limit?: number | undefined;
  offset?: number | undefined;
};

export const GAS_ESTIMATE_ASSUMPTIONS = [
  "Annual cost for one year of 365 days (12 months), using the stored ex-tax prices for the selected RL.1/RL.2/RL.3 toll band.",
  "Tax treatment: tariffs whose published tax treatment is unknown (taxes.prices_include_taxes null, or taxes.includes_vat or taxes.includes_hydrocarbon_tax null without taxes.derived true) are excluded with reason unknown_tax_treatment, both with and without taxes, because their stored ex_tax prices cannot be assumed to be ex-tax.",
  "Toll band auto-selection when toll is omitted: rl1 for <= 5,000 kWh/yr, rl2 for 5,001-15,000 kWh/yr, rl3 for 15,001-50,000 kWh/yr.",
  "Fixed term annualization: eur_day x 365, eur_month x 12, eur_year x 1. Tariffs with unknown or null fixed_term_unit are excluded.",
  "Mandatory fees (optional=false, stored ex-tax): annualized by unit (eur_month x 12, eur_day x 365, eur_year x 1, eur_kwh x annual_kwh). Tariffs with unknown mandatory fees are excluded.",
  "Taxes, when include_taxes is true (Peninsula and Balearic Islands): domestic hydrocarbon tax (IEH) = annual_kwh x 0.00234 EUR/kWh, then 21 % VAT on (fixed + variable + mandatory fees + IEH).",
  "When include_taxes is true, mandatory fees with tax_regime 'vat_only' or 'ieh_and_vat' are included; fees with unknown or null tax_regime are excluded (unknown_mandatory_fees_tax_regime).",
  "Excludes promotions, introductory offers (intro_offer), dual-fuel discounts (extras), and regulated meter rental when not listed in fees[].",
  "Excluded from the ranking: indexed and flat-fee tariffs, unusual tariffs, discontinued tariffs, tariffs without the requested toll band, and tariffs with missing ex-tax prices or required fields.",
  "No missing value is invented.",
];

export function estimateAnnualGasCost(args: EstimateAnnualGasCostArgs, ds: Dataset = getDataset()) {
  const fail = (message: string) => ({
    error: true as const,
    message,
    ...datasetRef(ds),
  });

  if (!Number.isFinite(args.annual_kwh) || args.annual_kwh <= 0) {
    return fail("annual_kwh must be a positive number.");
  }
  const toll = args.toll ?? selectGasToll(args.annual_kwh);
  if (toll === null) {
    return fail(
      "annual_kwh exceeds 50,000 kWh/yr, which is outside domestic toll bands RL.1-RL.3. Pass an explicit toll ('rl1', 'rl2' or 'rl3') if you still want to evaluate a domestic band.",
    );
  }

  const territory: GasTerritory = args.territory ?? "peninsula_balears";
  const includeTaxes = args.include_taxes ?? false;
  const input: GasEstimateInput = {
    annual_kwh: args.annual_kwh,
    toll,
    include_taxes: includeTaxes,
    territory,
  };

  const retailerId = args.retailer_id?.trim().toLowerCase();
  const brandKey = args.brand === undefined ? undefined : normaliseText(args.brand);
  const candidates = ds.gasTariffs.filter((t) => {
    if (retailerId !== undefined && t.retailer_id.toLowerCase() !== retailerId) return false;
    if (brandKey !== undefined && t.brandKey !== brandKey) return false;
    if (args.pricing_type !== undefined && t.pricing_type !== args.pricing_type) return false;
    if (args.permanence !== undefined && permanenceOf(t.record).permanence !== args.permanence) {
      return false;
    }
    return true;
  });

  const results: GasEstimateResult[] = [];
  const excludedByReason: Record<string, number> = {};
  for (const reason of GAS_EXCLUSION_REASONS) excludedByReason[reason] = 0;
  const excludedSample: { retailer_id: string; tariff_id: string; reason: GasExclusionReason }[] =
    [];
  for (const t of candidates) {
    const outcome = evaluateGasTariff(t, input);
    if (outcome.ok) {
      results.push(outcome.result);
    } else {
      excludedByReason[outcome.reason] = (excludedByReason[outcome.reason] ?? 0) + 1;
      if (excludedSample.length < 10) {
        excludedSample.push({
          retailer_id: t.retailer_id,
          tariff_id: t.tariff_id,
          reason: outcome.reason,
        });
      }
    }
  }
  results.sort(compareGasResults);
  const limit = args.limit ?? DEFAULT_LIMIT;
  const offset = args.offset ?? 0;
  const excludedCount = candidates.length - results.length;
  const rates = getGasTaxRates("peninsula_balearics");

  return {
    error: false as const,
    inputs: {
      annual_kwh: args.annual_kwh,
      toll,
      toll_auto_selected: args.toll === undefined,
      include_taxes: includeTaxes,
      territory,
    },
    taxes: {
      applied: includeTaxes,
      territory,
      rates_version: GAS_TAX_RATES_VERSION,
      hydrocarbon_tax_eur_kwh: rates?.hydrocarbon_tax_eur_kwh ?? null,
      vat_rate: rates?.vat ?? null,
      note: "Piped natural gas in Spain (Peninsula and Balearic Islands): domestic IEH 0.00234 EUR/kWh volumetric on consumption, plus 21 % VAT on (fixed + variable + mandatory fees + IEH).",
    },
    filters: {
      retailer_id: args.retailer_id ?? null,
      brand: args.brand ?? null,
      pricing_type: args.pricing_type ?? null,
      permanence: args.permanence ?? null,
    },
    candidates: candidates.length,
    comparable_count: results.length,
    excluded_count: excludedCount,
    excluded_by_reason: excludedByReason,
    excluded_sample: excludedSample,
    offset,
    limit,
    results: results.slice(offset, offset + limit),
    assumptions: GAS_ESTIMATE_ASSUMPTIONS,
    ...datasetRef(ds),
    license: LICENSE,
    license_url: LICENSE_URL,
    disclaimer: DISCLAIMER,
  };
}
