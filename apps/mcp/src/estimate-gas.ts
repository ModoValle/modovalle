/**
 * Pure, deterministic annual cost estimate and normalization helpers for
 * Spanish domestic natural gas tariffs (tolls RL.1, RL.2, RL.3).
 *
 * Uses only stored values. Missing values are never invented: a tariff that
 * cannot be costed deterministically is excluded with an explicit reason.
 * Promotions, introductory offers and conditional discounts are not applied.
 */
import {
  CURRENT_GAS_TAX_RATES_VERSION,
  getGasTaxRates,
} from "../../../packages/calculator/src/schema/tax-rates.js";
import { DAYS_PER_YEAR, permanenceOf } from "./normalize.js";
import { DUAL_BUNDLE_WARNING, bundleOf, isDualBundle } from "./bundle.js";

type Rec = Record<string, unknown>;

export const GAS_TOLLS = ["rl1", "rl2", "rl3"] as const;
export type GasToll = (typeof GAS_TOLLS)[number];

export const GAS_PRICING_TYPES = ["regulated_tur", "fixed", "indexed", "flat_fee"] as const;
export const GAS_ESTIMATE_PRICING_TYPES = ["regulated_tur", "fixed"] as const;

export const GAS_TERRITORIES = ["peninsula_balears"] as const;
export type GasTerritory = (typeof GAS_TERRITORIES)[number];

export const GAS_TAX_RATES_VERSION = CURRENT_GAS_TAX_RATES_VERSION;

export const GAS_EXCLUSION_REASONS = [
  "discontinued",
  "indexed",
  "flat_fee",
  "unsupported_pricing_type",
  "unusual",
  "missing_toll_band",
  "unknown_fixed_term_unit",
  "missing_ex_tax_prices",
  "unknown_tax_treatment",
  "not_published_required_field",
  "unknown_mandatory_fees",
  "unknown_mandatory_fees_tax_regime",
] as const;

export type GasExclusionReason = (typeof GAS_EXCLUSION_REASONS)[number];

export interface GasTariffLike {
  retailer_id: string;
  tariff_id: string;
  record: Rec;
  source_url: string;
  brand: string | null;
  pricing_type: string | null;
  status: string | null;
  unusual: boolean | null;
}

export interface GasEstimateInput {
  annual_kwh: number;
  toll: GasToll;
  include_taxes: boolean;
  territory: GasTerritory;
}

export interface GasCostBreakdown {
  fixed_annual_eur: number;
  variable_annual_eur: number;
  mandatory_fees_annual_eur: number;
  subtotal_ex_tax_eur: number;
  ieh_eur: number | null;
  vat_eur: number | null;
  total_annual_eur: number;
  effective_eur_kwh: number;
}

export interface GasEstimateResult {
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
  breakdown: GasCostBreakdown;
  warnings: string[];
  url: string | null;
  source_url: string;
  checked_at: string | null;
  /** Stored bundle object (bundle.kind), or null. */
  bundle: Rec | null;
}

export interface NormalizedGasTollBand {
  fixed_term: number | null;
  fixed_term_unit: string | null;
  variable_term_eur_kwh: number | null;
  ex_tax: {
    fixed_term: number | null;
    fixed_annual_eur: number | null;
    variable_term_eur_kwh: number | null;
  } | null;
}

export interface GasFeesSummary {
  mandatory_count: number;
  optional_count: number;
  unknown_mandatory: boolean;
}

function obj(v: unknown): Rec | null {
  return typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Rec) : null;
}

function finite(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

function notPublished(record: Rec): string[] {
  return Array.isArray(record.not_published)
    ? record.not_published.filter((p): p is string => typeof p === "string")
    : [];
}

/**
 * Selects the domestic Spanish natural gas toll band from annual consumption:
 *   - RL.1: <= 5,000 kWh/yr
 *   - RL.2: 5,001 to 15,000 kWh/yr
 *   - RL.3: 15,001 to 50,000 kWh/yr
 * Returns null above 50,000 kWh/yr (outside residential RL.1-RL.3).
 */
export function selectGasToll(annualKwh: number): GasToll | null {
  if (!Number.isFinite(annualKwh) || annualKwh <= 0) return null;
  if (annualKwh <= 5000) return "rl1";
  if (annualKwh <= 15000) return "rl2";
  if (annualKwh <= 50000) return "rl3";
  return null;
}

/** Converts a fixed term amount into EUR/year using its published unit, or null if unknown. */
export function annualizeFixedTerm(amount: number, unit: unknown): number | null {
  if (!finite(amount)) return null;
  if (unit === "eur_day") return amount * DAYS_PER_YEAR;
  if (unit === "eur_month") return amount * 12;
  if (unit === "eur_year") return amount;
  return null;
}

/** Returns true when the gas tariff publishes a non-null band for the given toll. */
export function hasGasToll(record: Rec, toll: GasToll): boolean {
  const tolls = obj(record.tolls);
  return tolls !== null && obj(tolls[toll]) !== null;
}

/** Returns a compact normalized view of rl1, rl2, and rl3 for search_gas_tariffs. */
export function normalizedGasTolls(record: Rec): Record<GasToll, NormalizedGasTollBand | null> {
  const tolls = obj(record.tolls);
  const out: Record<GasToll, NormalizedGasTollBand | null> = { rl1: null, rl2: null, rl3: null };
  if (tolls === null) return out;
  for (const band of GAS_TOLLS) {
    const raw = obj(tolls[band]);
    if (raw === null) continue;
    const unit = typeof raw.fixed_term_unit === "string" ? raw.fixed_term_unit : null;
    const ex = obj(raw.ex_tax);
    const exFixed = ex !== null && finite(ex.fixed_term) ? ex.fixed_term : null;
    const exVar = ex !== null && finite(ex.variable_term_eur_kwh) ? ex.variable_term_eur_kwh : null;
    const exAnnual = exFixed !== null ? annualizeFixedTerm(exFixed, unit) : null;
    out[band] = {
      fixed_term: finite(raw.fixed_term) ? raw.fixed_term : null,
      fixed_term_unit: unit,
      variable_term_eur_kwh: finite(raw.variable_term_eur_kwh) ? raw.variable_term_eur_kwh : null,
      ex_tax:
        ex === null
          ? null
          : {
              fixed_term: exFixed,
              fixed_annual_eur: exAnnual === null ? null : round2(exAnnual),
              variable_term_eur_kwh: exVar,
            },
    };
  }
  return out;
}

/** Summary of fees[] on a gas tariff for search_gas_tariffs. */
export function gasFeesSummary(record: Rec): GasFeesSummary {
  const np = notPublished(record);
  const fees = Array.isArray(record.fees) ? record.fees : [];
  let mandatory = 0;
  let optional = 0;
  let unknown = np.includes("/fees");
  for (const item of fees) {
    const f = obj(item);
    if (f === null) continue;
    if (f.optional === true) {
      optional += 1;
      continue;
    }
    mandatory += 1;
    if (f.optional !== false || !finite(f.amount) || f.includes_taxes !== false) {
      unknown = true;
    }
  }
  return { mandatory_count: mandatory, optional_count: optional, unknown_mandatory: unknown };
}

type MandatoryFeesResult =
  | { ok: true; annual_eur: number; unknown_tax_regime: boolean; fees_not_published: boolean }
  | { ok: false };

function evaluateGasMandatoryFees(record: Rec, annualKwh: number): MandatoryFeesResult {
  const np = notPublished(record);
  const fees = Array.isArray(record.fees) ? record.fees : [];
  if (fees.length === 0 && np.includes("/fees")) {
    return { ok: true, annual_eur: 0, unknown_tax_regime: false, fees_not_published: true };
  }
  let total = 0;
  let unknownTaxRegime = false;
  for (const item of fees) {
    const f = obj(item);
    if (f === null) continue;
    if (f.optional === true) continue;
    if (f.optional !== false) return { ok: false };
    if (!finite(f.amount) || f.includes_taxes !== false) return { ok: false };
    let annual: number;
    if (f.unit === "eur_month") annual = f.amount * 12;
    else if (f.unit === "eur_day") annual = f.amount * DAYS_PER_YEAR;
    else if (f.unit === "eur_year") annual = f.amount;
    else if (f.unit === "eur_kwh") annual = f.amount * annualKwh;
    else return { ok: false };
    total += annual;
    if (annual > 0 && f.tax_regime !== "vat_only" && f.tax_regime !== "ieh_and_vat") {
      unknownTaxRegime = true;
    }
  }
  return {
    ok: true,
    annual_eur: total,
    unknown_tax_regime: unknownTaxRegime,
    fees_not_published: false,
  };
}

/**
 * Whether the stored tolls.<band>.ex_tax block can be trusted as ex-tax.
 *
 * The stored ex_tax block is a copy of the published prices when those are
 * without taxes, or a value derived from the tax table (taxes.derived === true).
 * When the tax treatment of the published prices is not known, the stored ex_tax
 * values cannot be assumed to be ex-tax, so the tariff is excluded with
 * unknown_tax_treatment in both include_taxes modes.
 *
 * Unknown tax treatment:
 *   - taxes is missing, or taxes.prices_include_taxes is null or missing; or
 *   - taxes.includes_vat is null or missing and taxes.derived !== true; or
 *   - taxes.includes_hydrocarbon_tax is null or missing and taxes.derived !== true.
 */
export function hasKnownGasTaxTreatment(record: Rec): boolean {
  const taxes = obj(record.taxes);
  if (taxes === null) return false;
  const pit = taxes.prices_include_taxes;
  if (pit === null || pit === undefined) return false;
  const derived = taxes.derived === true;
  const vat = taxes.includes_vat;
  if ((vat === null || vat === undefined) && !derived) return false;
  const ieh = taxes.includes_hydrocarbon_tax;
  if ((ieh === null || ieh === undefined) && !derived) return false;
  return true;
}

export type GasEvaluation =
  { ok: true; result: GasEstimateResult } | { ok: false; reason: GasExclusionReason };

export function evaluateGasTariff(t: GasTariffLike, input: GasEstimateInput): GasEvaluation {
  const r = t.record;
  const no = (reason: GasExclusionReason): GasEvaluation => ({ ok: false, reason });

  if (t.status === "discontinued") return no("discontinued");
  if (t.pricing_type === "indexed") return no("indexed");
  if (t.pricing_type === "flat_fee") return no("flat_fee");
  if (t.pricing_type !== "fixed" && t.pricing_type !== "regulated_tur") {
    return no("unsupported_pricing_type");
  }
  if (t.unusual === true) return no("unusual");

  const tolls = obj(r.tolls);
  const band = tolls !== null ? obj(tolls[input.toll]) : null;
  if (band === null) return no("missing_toll_band");

  const np = notPublished(r);
  const prefix = "/tolls/" + input.toll;
  const requiredPointers = [
    prefix,
    prefix + "/fixed_term",
    prefix + "/fixed_term_unit",
    prefix + "/variable_term_eur_kwh",
  ];
  if (requiredPointers.some((p) => np.includes(p))) return no("not_published_required_field");

  const unit = band.fixed_term_unit;
  if (unit !== "eur_day" && unit !== "eur_month" && unit !== "eur_year") {
    return no("unknown_fixed_term_unit");
  }

  const ex = obj(band.ex_tax);
  if (ex === null || !finite(ex.fixed_term) || !finite(ex.variable_term_eur_kwh)) {
    return no("missing_ex_tax_prices");
  }

  if (!hasKnownGasTaxTreatment(r)) return no("unknown_tax_treatment");

  const fixedAnnual = annualizeFixedTerm(ex.fixed_term, unit);
  if (fixedAnnual === null) return no("unknown_fixed_term_unit");

  const fees = evaluateGasMandatoryFees(r, input.annual_kwh);
  if (!fees.ok) return no("unknown_mandatory_fees");
  if (input.include_taxes && fees.unknown_tax_regime) {
    return no("unknown_mandatory_fees_tax_regime");
  }

  const variableAnnual = ex.variable_term_eur_kwh * input.annual_kwh;
  const subtotal = fixedAnnual + variableAnnual + fees.annual_eur;

  const rates = getGasTaxRates("peninsula_balearics");
  if (input.include_taxes && rates === null) {
    throw new Error("Gas tax rates missing for peninsula_balearics");
  }
  // Domestic natural gas IEH is volumetric (EUR/kWh on gas consumed) and forms
  // part of the IVA taxable base in Spain.
  const ieh =
    input.include_taxes && rates !== null ? input.annual_kwh * rates.hydrocarbon_tax_eur_kwh : null;
  const vat =
    input.include_taxes && rates !== null && ieh !== null ? (subtotal + ieh) * rates.vat : null;
  const total = ieh !== null && vat !== null ? subtotal + ieh + vat : subtotal;

  const lock = permanenceOf(r);
  const warnings: string[] = [];
  if (lock.permanence === null) warnings.push("Permanence not published.");
  const bundle = bundleOf(r);
  if (isDualBundle(bundle)) warnings.push(DUAL_BUNDLE_WARNING);
  if (fees.fees_not_published) {
    warnings.push("Extra fees not published on source page; assumed 0 EUR/yr.");
  }

  return {
    ok: true,
    result: {
      retailer_id: t.retailer_id,
      tariff_id: t.tariff_id,
      name: typeof r.name === "string" ? r.name : null,
      brand: t.brand,
      pricing_type: t.pricing_type,
      toll_used: input.toll,
      permanence: lock.permanence,
      permanence_months: lock.permanence_months,
      effective_from: typeof r.effective_from === "string" ? r.effective_from : null,
      effective_until: typeof r.effective_until === "string" ? r.effective_until : null,
      breakdown: {
        fixed_annual_eur: round2(fixedAnnual),
        variable_annual_eur: round2(variableAnnual),
        mandatory_fees_annual_eur: round2(fees.annual_eur),
        subtotal_ex_tax_eur: round2(subtotal),
        ieh_eur: ieh === null ? null : round2(ieh),
        vat_eur: vat === null ? null : round2(vat),
        total_annual_eur: round2(total),
        effective_eur_kwh: round4(total / input.annual_kwh),
      },
      warnings,
      url: typeof r.url === "string" ? r.url : null,
      source_url: t.source_url,
      checked_at: typeof r.checked_at === "string" ? r.checked_at : null,
      bundle,
    },
  };
}

export function compareGasResults(a: GasEstimateResult, b: GasEstimateResult): number {
  return (
    a.breakdown.total_annual_eur - b.breakdown.total_annual_eur ||
    a.retailer_id.localeCompare(b.retailer_id, "en") ||
    a.tariff_id.localeCompare(b.tariff_id, "en")
  );
}
