/**
 * Pure, deterministic ranking wrappers for household electricity (2.0TD),
 * natural gas (RL.1-RL.3), and dual electricity+gas supply.
 *
 * Shared by the MCP server and the client-side web comparator so both produce
 * identical penny-for-penny results from the same dataset. Zero Node or Zod imports.
 */
import { bundlePriceNote, isDualBundle } from "./bundle.js";
import {
  EXCLUSION_REASONS,
  TAX_RATES_VERSION,
  compareResults,
  evaluateTariff,
  territoryTaxes,
  type Breakdown,
  type EstimateInput,
  type EstimateResult,
  type ExclusionReason,
  type TariffLike,
  type Territory,
} from "./estimate.js";
import {
  GAS_ESTIMATE_PRICING_TYPES,
  GAS_EXCLUSION_REASONS,
  GAS_TAX_RATES_VERSION,
  compareGasResults,
  evaluateGasTariff,
  selectGasToll,
  type GasCostBreakdown,
  type GasEstimateInput,
  type GasEstimateResult,
  type GasExclusionReason,
  type GasTariffLike,
  type GasTerritory,
  type GasToll,
} from "./estimate-gas.js";
import { permanenceOf } from "./normalize.js";
import { getGasTaxRates } from "./schema/tax-rates.js";
import { normaliseText } from "./text.js";

export const RANKING_DEFAULT_LIMIT = 10;
export const RANKING_MAX_LIMIT = 50;
export const DUAL_DEFAULT_LIMIT = 10;
export const DUAL_MAX_LIMIT = 50;

export const ESTIMATE_PRICING_TYPES = ["fixed", "time_of_use"] as const;

export interface CalculatorTariffEntry extends TariffLike, GasTariffLike {
  brandKey: string | null;
}

export interface CalculatorRetailerEntry {
  record: Record<string, unknown>;
}

export interface CalculatorDataset {
  byId: ReadonlyMap<string, CalculatorRetailerEntry>;
  tariffs: readonly CalculatorTariffEntry[];
  gasTariffs: readonly CalculatorTariffEntry[];
}

export interface EstimateAnnualElectricityCostArgs {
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
}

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

export function rankElectricityTariffs(
  args: EstimateAnnualElectricityCostArgs,
  ds: CalculatorDataset,
) {
  const split =
    args.energy_p1_kwh !== undefined ||
    args.energy_p2_kwh !== undefined ||
    args.energy_p3_kwh !== undefined;
  const fail = (message: string) => ({
    error: true as const,
    message,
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
  const limit = args.limit ?? RANKING_DEFAULT_LIMIT;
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
  };
}

export const estimateAnnualElectricityCost = rankElectricityTariffs;

export interface EstimateAnnualGasCostArgs {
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
}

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

export function rankGasTariffs(args: EstimateAnnualGasCostArgs, ds: CalculatorDataset) {
  const fail = (message: string) => ({
    error: true as const,
    message,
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
  const limit = args.limit ?? RANKING_DEFAULT_LIMIT;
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
  };
}

export const estimateAnnualGasCostPure = rankGasTariffs;

export interface EstimateAnnualDualCostArgs {
  power_p1_kw: number;
  power_p2_kw?: number | undefined;
  annual_electricity_kwh: number;
  p1_kwh?: number | undefined;
  p2_kwh?: number | undefined;
  p3_kwh?: number | undefined;
  surplus_kwh?: number | undefined;
  annual_gas_kwh: number;
  gas_toll?: GasToll | undefined;
  territory?: GasTerritory | undefined;
  include_taxes?: boolean | undefined;
  retailer_id?: string | undefined;
  brand?: string | undefined;
  pricing_type?: (typeof ESTIMATE_PRICING_TYPES)[number] | undefined;
  permanence?: boolean | undefined;
  limit?: number | undefined;
}

export interface DualElectricityLeg {
  retailer_id: string;
  tariff_id: string;
  name: string | null;
  brand: string | null;
  pricing_type: string | null;
  permanence: boolean | null;
  permanence_months: number | null;
  total_annual_eur: number;
  breakdown: Breakdown;
  url: string | null;
  source_url: string;
  checked_at: string | null;
  bundle: Record<string, unknown> | null;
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
  breakdown: GasCostBreakdown;
  url: string | null;
  source_url: string;
  checked_at: string | null;
  bundle: Record<string, unknown> | null;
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
  "Evaluates all comparable household electricity (2.0TD) and natural gas (RL.1-RL.3) tariffs before pairing; no intermediate truncation is applied.",
  "best_separate picks the cheapest standalone electricity tariff and cheapest standalone gas tariff independently, excluding dual bundle tariffs (bundle.kind === 'electricity_gas').",
  "same_retailer_rankings pairs each retailer's cheapest comparable electricity tariff with its cheapest comparable gas tariff, unlocking bundle.kind === 'electricity_gas' variants within the same retailer.",
  "When p1_kwh/p2_kwh/p3_kwh are omitted, only fixed (single-price) electricity tariffs are evaluated; when a period split is provided, both fixed and time-of-use electricity tariffs are evaluated.",
  "Taxes, when include_taxes is true (Peninsula and Balearic Islands): electricity IEE (5.11269632 %) + 21 % VAT, and gas IEH (0.00234 EUR/kWh) + 21 % VAT.",
  "Excludes promotions, introductory offers (intro_offer), conditional discounts (extras), regulated meter rental, and social bonus financing.",
  "No missing value is invented.",
];

function round2(v: number): number {
  return Math.round(v * 100) / 100;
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
    bundle: r.bundle,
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
    bundle: r.bundle,
  };
}

function mergeWarnings(elec: EstimateResult, gas: GasEstimateResult): string[] {
  const out: string[] = [];
  const add = (w: string | null | undefined) => {
    if (w && !out.includes(w)) out.push(w);
  };
  for (const w of elec.warnings) add(w);
  for (const w of gas.warnings) add(w);
  add(bundlePriceNote(elec.bundle));
  add(bundlePriceNote(gas.bundle));
  return out;
}

export function rankDualTariffs(args: EstimateAnnualDualCostArgs, ds: CalculatorDataset) {
  const fail = (message: string) => ({
    error: true as const,
    message,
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

  const matchesFilters = (t: CalculatorTariffEntry, isElec: boolean) => {
    if (retailerId !== undefined && t.retailer_id.toLowerCase() !== retailerId) return false;
    if (brandKey !== undefined && t.brandKey !== brandKey) return false;
    if (isElec && args.pricing_type !== undefined && t.pricing_type !== args.pricing_type) {
      return false;
    }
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
    surplus_kwh: args.surplus_kwh ?? 0,
    include_taxes: includeTaxes,
    territory,
  };
  const elecTaxes = territoryTaxes(territory, Math.max(args.power_p1_kw, powerP2));
  const electricityResults: EstimateResult[] = [];
  for (const t of ds.tariffs) {
    if (!matchesFilters(t, true)) continue;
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
    if (!matchesFilters(t, false)) continue;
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
  };
}
