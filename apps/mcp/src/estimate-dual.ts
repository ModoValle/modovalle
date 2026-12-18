/**
 * Deterministic annual dual-fuel (electricity + natural gas) cost estimator.
 *
 * Reuses estimate.ts (electricity) and estimate-gas.ts (gas) directly without
 * duplicating cost math or tax tables. Compares the best separate pair (any
 * two standalone tariffs) against the best electricity + gas pair within each
 * retailer, unlocking bundle.kind === "electricity_gas" tariffs only for
 * same-retailer pairings.
 */
import { z } from "zod";

import { bundlePriceNote, isDualBundle } from "./bundle.js";
import { LICENSE, LICENSE_URL, getDataset, normaliseText, type Dataset } from "./dataset.js";
import {
  GAS_TERRITORIES,
  GAS_TOLLS,
  compareGasResults,
  evaluateGasTariff,
  selectGasToll,
  type GasEstimateInput,
  type GasEstimateResult,
  type GasTerritory,
  type GasToll,
} from "./estimate-gas.js";
import {
  compareResults,
  evaluateTariff,
  territoryTaxes,
  type EstimateInput,
  type EstimateResult,
} from "./estimate.js";
import { permanenceOf } from "./normalize.js";

type Rec = Record<string, unknown>;

export const DUAL_DEFAULT_LIMIT = 10;
export const DUAL_MAX_LIMIT = 50;

const kwh = (description: string) => z.number().nonnegative().optional().describe(description);

export const estimateAnnualDualCostInput = {
  power_p1_kw: z
    .number()
    .positive()
    .describe("Contracted electricity power in period P1 (punta), in kW, e.g. 4.6."),
  power_p2_kw: z
    .number()
    .positive()
    .optional()
    .describe(
      "Contracted electricity power in period P2 (valle), in kW. Defaults to power_p1_kw when omitted.",
    ),
  annual_electricity_kwh: z
    .number()
    .nonnegative()
    .describe(
      "Total annual electricity consumption in kWh. When p1_kwh/p2_kwh/p3_kwh are omitted, only fixed (single-price) electricity tariffs are compared; when a period split is given, time-of-use electricity tariffs are also evaluated using the split.",
    ),
  p1_kwh: kwh(
    "Optional annual electricity consumption in period P1 (punta), in kWh. Omitted periods count as 0 when any period is given.",
  ),
  p2_kwh: kwh(
    "Optional annual electricity consumption in period P2 (llano), in kWh. Omitted periods count as 0 when any period is given.",
  ),
  p3_kwh: kwh(
    "Optional annual electricity consumption in period P3 (valle), in kWh. Omitted periods count as 0 when any period is given.",
  ),
  annual_gas_kwh: z
    .number()
    .positive()
    .describe("Total annual natural gas consumption in kWh (positive number)."),
  gas_toll: z
    .enum(GAS_TOLLS)
    .optional()
    .describe(
      "Optional domestic gas toll band: 'rl1' (<= 5,000 kWh/yr), 'rl2' (5,001-15,000 kWh/yr) or 'rl3' (15,001-50,000 kWh/yr). Auto-selected from annual_gas_kwh when omitted.",
    ),
  territory: z
    .enum(GAS_TERRITORIES)
    .optional()
    .describe(
      "Tax territory for dual electricity+gas supply: 'peninsula_balears' (default and only piped natural gas territory).",
    ),
  include_taxes: z
    .boolean()
    .optional()
    .describe(
      "true to include electricity taxes (IEE + 21 % VAT) and gas taxes (IEH 0.00234 EUR/kWh + 21 % VAT); false for ex-tax totals. Default false.",
    ),
  retailer_id: z
    .string()
    .trim()
    .min(1)
    .optional()
    .describe("Only consider tariffs of this retailer id (slug)."),
  brand: z
    .string()
    .trim()
    .min(1)
    .optional()
    .describe(
      "Only consider tariffs sold under this commercial brand, case- and accent-insensitive.",
    ),
  permanence: z
    .boolean()
    .optional()
    .describe(
      "true for tariffs with permanence, false for tariffs explicitly without permanence. Unknown permanence matches neither.",
    ),
  limit: z
    .int()
    .min(1)
    .max(DUAL_MAX_LIMIT)
    .optional()
    .describe(
      `Maximum number of same-retailer pairs to return (1-${DUAL_MAX_LIMIT}). Default ${DUAL_DEFAULT_LIMIT}.`,
    ),
};

export type EstimateAnnualDualCostArgs = {
  power_p1_kw: number;
  power_p2_kw?: number | undefined;
  annual_electricity_kwh: number;
  p1_kwh?: number | undefined;
  p2_kwh?: number | undefined;
  p3_kwh?: number | undefined;
  annual_gas_kwh: number;
  gas_toll?: GasToll | undefined;
  territory?: GasTerritory | undefined;
  include_taxes?: boolean | undefined;
  retailer_id?: string | undefined;
  brand?: string | undefined;
  permanence?: boolean | undefined;
  limit?: number | undefined;
};

export interface DualElectricityLeg {
  retailer_id: string;
  tariff_id: string;
  name: string | null;
  brand: string | null;
  pricing_type: string | null;
  permanence: boolean | null;
  permanence_months: number | null;
  total_annual_eur: number;
  breakdown: EstimateResult["breakdown"];
  url: string | null;
  source_url: string;
  checked_at: string | null;
  bundle?: Rec;
}

export interface DualGasLeg {
  retailer_id: string;
  tariff_id: string;
  name: string | null;
  brand: string | null;
  pricing_type: string | null;
  toll_used: GasToll;
  permanence: boolean | null;
  permanence_months: number | null;
  effective_from: string | null;
  effective_until: string | null;
  total_annual_eur: number;
  breakdown: GasEstimateResult["breakdown"];
  url: string | null;
  source_url: string;
  checked_at: string | null;
  bundle?: Rec;
}

export interface BestSeparatePair {
  electricity: DualElectricityLeg;
  gas: DualGasLeg;
  total_annual_eur: number;
  same_retailer: boolean;
}

export interface SameRetailerPair {
  retailer_id: string;
  retailer_name: string | null;
  total_annual_eur: number;
  delta_vs_best_separate_eur: number | null;
  uses_dual_bundle: boolean;
  electricity: DualElectricityLeg;
  gas: DualGasLeg;
  warnings: string[];
}

export const DUAL_ESTIMATE_ASSUMPTIONS = [
  "Reuses the electricity (2.0TD) and natural gas (RL.1/RL.2/RL.3) estimators directly with the same pricing, exclusion and tax rules.",
  "best_separate picks the cheapest standalone comparable electricity tariff and cheapest standalone comparable gas tariff across all matching retailers, excluding tariffs with bundle.kind === 'electricity_gas'.",
  "same_retailer_rankings evaluates every retailer with at least one comparable electricity tariff and at least one comparable gas tariff, unlocking bundle.kind === 'electricity_gas' tariffs for that retailer.",
  "Conditional or promotional discounts not reflected in published prices remain excluded (matching the individual estimators), except when already captured as a bundle.kind === 'electricity_gas' variant with its own published prices.",
  "No missing value is invented.",
];

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function toElectricityLeg(r: EstimateResult): DualElectricityLeg {
  return {
    retailer_id: r.retailer_id,
    tariff_id: r.tariff_id,
    name: r.name,
    brand: r.brand,
    pricing_type: r.pricing_type,
    permanence: r.permanence,
    permanence_months: r.permanence_months,
    total_annual_eur: r.breakdown.total_annual_eur,
    breakdown: r.breakdown,
    url: r.url,
    source_url: r.source_url,
    checked_at: r.checked_at,
    ...(r.bundle !== null ? { bundle: r.bundle } : {}),
  };
}

function toGasLeg(r: GasEstimateResult): DualGasLeg {
  return {
    retailer_id: r.retailer_id,
    tariff_id: r.tariff_id,
    name: r.name,
    brand: r.brand,
    pricing_type: r.pricing_type,
    toll_used: r.toll_used,
    permanence: r.permanence,
    permanence_months: r.permanence_months,
    effective_from: r.effective_from,
    effective_until: r.effective_until,
    total_annual_eur: r.breakdown.total_annual_eur,
    breakdown: r.breakdown,
    url: r.url,
    source_url: r.source_url,
    checked_at: r.checked_at,
    ...(r.bundle !== null ? { bundle: r.bundle } : {}),
  };
}

function mergeWarnings(elec: EstimateResult, gas: GasEstimateResult): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const add = (w: string | null) => {
    if (w !== null && w !== "" && !seen.has(w)) {
      seen.add(w);
      out.push(w);
    }
  };
  for (const w of elec.warnings) add(w);
  for (const w of gas.warnings) add(w);
  add(bundlePriceNote(elec.bundle));
  add(bundlePriceNote(gas.bundle));
  return out;
}

export function estimateAnnualDualCost(
  args: EstimateAnnualDualCostArgs,
  ds: Dataset = getDataset(),
) {
  const ref = {
    data_commit: ds.data_commit,
    data_date: ds.data_date,
    data_commit_url: ds.data_commit_url,
  };
  const fail = (message: string) => ({
    error: true as const,
    message,
    ...ref,
  });

  if (!Number.isFinite(args.power_p1_kw) || args.power_p1_kw <= 0) {
    return fail("power_p1_kw must be a positive number.");
  }
  const powerP2 = args.power_p2_kw ?? args.power_p1_kw;
  if (!Number.isFinite(powerP2) || powerP2 <= 0) {
    return fail("power_p2_kw must be a positive number.");
  }
  if (!Number.isFinite(args.annual_electricity_kwh) || args.annual_electricity_kwh < 0) {
    return fail("annual_electricity_kwh must be a non-negative number.");
  }

  const split = args.p1_kwh !== undefined || args.p2_kwh !== undefined || args.p3_kwh !== undefined;
  if (split) {
    const splitSum = (args.p1_kwh ?? 0) + (args.p2_kwh ?? 0) + (args.p3_kwh ?? 0);
    if (splitSum <= 0) {
      return fail("The p1_kwh/p2_kwh/p3_kwh split must add up to more than 0 kWh.");
    }
    if (args.annual_electricity_kwh > 0 && Math.abs(splitSum - args.annual_electricity_kwh) > 1) {
      return fail(
        "p1_kwh + p2_kwh + p3_kwh must match annual_electricity_kwh (within 1 kWh) when a period split is provided.",
      );
    }
  }

  if (!Number.isFinite(args.annual_gas_kwh) || args.annual_gas_kwh <= 0) {
    return fail("annual_gas_kwh must be a positive number.");
  }
  const gasToll = args.gas_toll ?? selectGasToll(args.annual_gas_kwh);
  if (gasToll === null) {
    return fail(
      "annual_gas_kwh exceeds 50,000 kWh/yr, which is outside domestic toll bands RL.1-RL.3. Pass an explicit gas_toll ('rl1', 'rl2' or 'rl3') if you still want to evaluate a domestic band.",
    );
  }

  const territory: GasTerritory = args.territory ?? "peninsula_balears";
  const includeTaxes = args.include_taxes ?? false;
  const limit = args.limit ?? DUAL_DEFAULT_LIMIT;
  const retailerId = args.retailer_id?.trim().toLowerCase();
  const brandKey = args.brand === undefined ? undefined : normaliseText(args.brand);

  const matchesFilters = (t: (typeof ds.tariffs)[number]) => {
    if (retailerId !== undefined && t.retailer_id.toLowerCase() !== retailerId) return false;
    if (brandKey !== undefined && t.brandKey !== brandKey) return false;
    if (args.permanence !== undefined && permanenceOf(t.record).permanence !== args.permanence) {
      return false;
    }
    return true;
  };

  // Evaluate ALL matching comparable electricity tariffs (never truncated before pairing).
  const elecInput: EstimateInput = {
    power_p1_kw: args.power_p1_kw,
    power_p2_kw: powerP2,
    annual_kwh: split ? undefined : args.annual_electricity_kwh,
    energy_p1_kwh: split ? args.p1_kwh : undefined,
    energy_p2_kwh: split ? args.p2_kwh : undefined,
    energy_p3_kwh: split ? args.p3_kwh : undefined,
    surplus_kwh: 0,
    include_taxes: includeTaxes,
    territory,
  };
  const elecTaxes = territoryTaxes(territory, Math.max(args.power_p1_kw, powerP2));
  const electricityResults: EstimateResult[] = [];
  for (const t of ds.tariffs) {
    if (!matchesFilters(t)) continue;
    const outcome = evaluateTariff(t, ds.byId.get(t.retailer_id)?.record, elecInput, elecTaxes);
    if (outcome.ok) electricityResults.push(outcome.result);
  }
  electricityResults.sort(compareResults);

  // Evaluate ALL matching comparable gas tariffs (never truncated before pairing).
  const gasInput: GasEstimateInput = {
    annual_kwh: args.annual_gas_kwh,
    toll: gasToll,
    include_taxes: includeTaxes,
    territory,
  };
  const gasResults: GasEstimateResult[] = [];
  for (const t of ds.gasTariffs) {
    if (!matchesFilters(t)) continue;
    const outcome = evaluateGasTariff(t, gasInput);
    if (outcome.ok) gasResults.push(outcome.result);
  }
  gasResults.sort(compareGasResults);

  // Best separate combination: only standalone tariffs (exclude bundle.kind === "electricity_gas").
  const bestStandaloneElec = electricityResults.find((r) => !isDualBundle(r.bundle)) ?? null;
  const bestStandaloneGas = gasResults.find((r) => !isDualBundle(r.bundle)) ?? null;
  const bestSeparate: BestSeparatePair | null =
    bestStandaloneElec !== null && bestStandaloneGas !== null
      ? {
          electricity: toElectricityLeg(bestStandaloneElec),
          gas: toGasLeg(bestStandaloneGas),
          total_annual_eur: round2(
            bestStandaloneElec.breakdown.total_annual_eur +
              bestStandaloneGas.breakdown.total_annual_eur,
          ),
          same_retailer: bestStandaloneElec.retailer_id === bestStandaloneGas.retailer_id,
        }
      : null;

  // Same-retailer rankings: cheapest electricity + cheapest gas per retailer, unlocking dual bundles.
  const bestElecByRetailer = new Map<string, EstimateResult>();
  for (const r of electricityResults) {
    if (!bestElecByRetailer.has(r.retailer_id)) bestElecByRetailer.set(r.retailer_id, r);
  }
  const bestGasByRetailer = new Map<string, GasEstimateResult>();
  for (const r of gasResults) {
    if (!bestGasByRetailer.has(r.retailer_id)) bestGasByRetailer.set(r.retailer_id, r);
  }

  const allSameRetailer: SameRetailerPair[] = [];
  for (const [rid, elec] of bestElecByRetailer) {
    const gas = bestGasByRetailer.get(rid);
    if (!gas) continue;
    const total = round2(elec.breakdown.total_annual_eur + gas.breakdown.total_annual_eur);
    const retailerRecord = ds.byId.get(rid)?.record;
    const retailerName = typeof retailerRecord?.name === "string" ? retailerRecord.name : null;
    allSameRetailer.push({
      retailer_id: rid,
      retailer_name: retailerName,
      total_annual_eur: total,
      delta_vs_best_separate_eur:
        bestSeparate === null ? null : round2(total - bestSeparate.total_annual_eur),
      uses_dual_bundle: isDualBundle(elec.bundle) || isDualBundle(gas.bundle),
      electricity: toElectricityLeg(elec),
      gas: toGasLeg(gas),
      warnings: mergeWarnings(elec, gas),
    });
  }
  allSameRetailer.sort(
    (a, b) =>
      a.total_annual_eur - b.total_annual_eur || a.retailer_id.localeCompare(b.retailer_id, "en"),
  );

  return {
    error: false as const,
    inputs: {
      power_p1_kw: args.power_p1_kw,
      power_p2_kw: powerP2,
      power_p2_kw_defaulted: args.power_p2_kw === undefined,
      annual_electricity_kwh: args.annual_electricity_kwh,
      p1_kwh: split ? (args.p1_kwh ?? 0) : null,
      p2_kwh: split ? (args.p2_kwh ?? 0) : null,
      p3_kwh: split ? (args.p3_kwh ?? 0) : null,
      annual_gas_kwh: args.annual_gas_kwh,
      gas_toll: gasToll,
      gas_toll_auto_selected: args.gas_toll === undefined,
      territory,
      include_taxes: includeTaxes,
    },
    filters: {
      retailer_id: args.retailer_id ?? null,
      brand: args.brand ?? null,
      permanence: args.permanence ?? null,
    },
    best_separate: bestSeparate,
    same_retailer_rankings: allSameRetailer.slice(0, limit),
    comparable_same_retailer_count: allSameRetailer.length,
    electricity_comparable_count: electricityResults.length,
    gas_comparable_count: gasResults.length,
    limit,
    assumptions: DUAL_ESTIMATE_ASSUMPTIONS,
    ...ref,
    license: LICENSE,
    license_url: LICENSE_URL,
    disclaimer:
      "Estimates are indicative and exclude promotions and discounts not reflected in published prices. Always check the current prices with each retailer before signing a contract.",
  };
}
