/**
 * Pure, deterministic normalisation helpers for tariff prices.
 *
 * They only use values stored in the tariff record (ModoValle/data). They never
 * back-calculate taxes: ex-tax prices come from the stored `taxes.ex_tax` block,
 * which is copied when the published numbers are already without taxes, or
 * derived upstream from the versioned tax table. When a value or its tax basis
 * is unknown, the helpers return null instead of guessing.
 *
 * Shared by the MCP tools; the annual cost estimate reuses the same rules.
 */

type Rec = Record<string, unknown>;

/** Days per year used for every time conversion. */
export const DAYS_PER_YEAR = 365;
/** Days per month: 365 / 12. */
export const DAYS_PER_MONTH = DAYS_PER_YEAR / 12;

/** Rounds to 6 decimal places, the precision used for stored prices. */
export function round6(value: number): number {
  return Math.round(value * 1e6) / 1e6;
}

function obj(value: unknown): Rec | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Rec)
    : null;
}

function num(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function bool(value: unknown): boolean | null {
  return typeof value === "boolean" ? value : null;
}

export interface EnergyPrices {
  p1: number | null;
  p2: number | null;
  p3: number | null;
}

export interface PowerPricesKwDay {
  p1: number | null;
  p2: number | null;
}

/** The stored ex-tax price block (taxes.ex_tax), or null when it is not stored. */
export function exTaxBlock(tariff: Rec): Rec | null {
  const taxes = obj(tariff.taxes);
  return taxes === null ? null : obj(taxes.ex_tax);
}

/** true when ex-tax energy and power prices are stored in taxes.ex_tax. */
export function hasExTaxPrices(tariff: Rec): boolean {
  return exTaxBlock(tariff) !== null;
}

/**
 * Ex-tax energy prices in EUR/kWh from taxes.ex_tax, or null when no ex-tax
 * block is stored or the energy unit is not EUR/kWh (energy_price_unit "unknown").
 */
export function energyPricesExTax(tariff: Rec): EnergyPrices | null {
  const ex = exTaxBlock(tariff);
  if (ex === null || tariff.energy_price_unit === "unknown") return null;
  const e = obj(ex.energy_price_eur_kwh);
  if (e === null) return null;
  return { p1: num(e.p1), p2: num(e.p2), p3: num(e.p3) };
}

/**
 * Converts a power price to EUR/kW/day. Factors: 365 days per year and
 * 365 / 12 days per month. Returns null for units that cannot be converted
 * deterministically (eur_kw_no_period, unknown, null or anything else).
 */
export function powerToEurKwDay(value: number | null, unit: unknown): number | null {
  if (value === null) return null;
  switch (unit) {
    case "eur_kw_day":
      return round6(value);
    case "eur_kw_year":
      return round6(value / DAYS_PER_YEAR);
    case "eur_kw_month":
      return round6((value * 12) / DAYS_PER_YEAR);
    default:
      return null;
  }
}

/**
 * Ex-tax power prices in EUR/kW/day from taxes.ex_tax.power_price, or null when
 * no ex-tax block is stored, power is passed through at cost, or the unit cannot
 * be converted (eur_kw_no_period, unknown, null).
 */
export function powerPricesEurKwDayExTax(tariff: Rec): PowerPricesKwDay | null {
  const ex = exTaxBlock(tariff);
  if (ex === null || tariff.power_pass_through === true) return null;
  const p = obj(ex.power_price);
  if (p === null) return null;
  const unit = p.unit;
  if (unit !== "eur_kw_day" && unit !== "eur_kw_year" && unit !== "eur_kw_month") return null;
  return {
    p1: powerToEurKwDay(num(p.p1), unit),
    p2: powerToEurKwDay(num(p.p2), unit),
  };
}

/**
 * Converts a periodic fee to EUR/month without changing its tax basis. Factors:
 * 365 days per year and 365 / 12 days per month. Null for eur_kwh, unknown or
 * missing units, or a null amount.
 */
export function feeToEurMonth(amount: number | null, unit: unknown): number | null {
  if (amount === null) return null;
  switch (unit) {
    case "eur_month":
      return amount;
    case "eur_day":
      return (amount * DAYS_PER_YEAR) / 12;
    case "eur_year":
      return amount / 12;
    default:
      return null;
  }
}

export interface MandatoryFees {
  /**
   * Sum of mandatory fees in EUR/month ex-tax. 0 when the tariff lists no
   * mandatory fees. null when fees are not published, or when a mandatory (or
   * possibly mandatory) fee has an unknown amount, unit or tax basis, or
   * includes taxes.
   */
  eur_month_ex_tax: number | null;
  /** Number of fees that are mandatory or not stated as optional. null when fees are not published. */
  count: number | null;
  /** Number of fees explicitly marked optional (never included in the sum). */
  optional_count: number;
}

/**
 * Mandatory fees summary.
 *
 * - fees: [] and "/fees" listed in not_published: fees not published, so null.
 * - fees: [] otherwise: no fees recorded, so 0.
 * - A fee with optional === true is optional and ignored.
 * - A fee with optional === false is mandatory. A fee with optional === null is
 *   not stated as optional, so it is treated as mandatory (conservative: it is
 *   never dropped from the sum).
 * - A mandatory fee counts only when its amount is known, its unit is eur_day,
 *   eur_month or eur_year, and includes_taxes === false. Otherwise the sum is null.
 */
export function mandatoryFees(tariff: Rec): MandatoryFees {
  const fees = Array.isArray(tariff.fees) ? tariff.fees : null;
  const notPublished =
    Array.isArray(tariff.not_published) && tariff.not_published.includes("/fees");
  if (fees === null || (fees.length === 0 && notPublished)) {
    return { eur_month_ex_tax: null, count: null, optional_count: 0 };
  }
  let sum = 0;
  let count = 0;
  let optionalCount = 0;
  let unknown = false;
  for (const raw of fees) {
    const fee = obj(raw);
    if (fee === null) {
      unknown = true;
      continue;
    }
    if (fee.optional === true) {
      optionalCount += 1;
      continue;
    }
    count += 1;
    if (fee.includes_taxes !== false) {
      unknown = true;
      continue;
    }
    const monthly = feeToEurMonth(num(fee.amount), fee.unit);
    if (monthly === null) {
      unknown = true;
      continue;
    }
    sum += monthly;
  }
  return {
    eur_month_ex_tax: unknown ? null : round6(sum),
    count,
    optional_count: optionalCount,
  };
}

export interface Permanence {
  /** true = lock-in; false = explicitly none; null = not published. */
  permanence: boolean | null;
  /** Lock-in duration in months, only when permanence is true. */
  permanence_months: number | null;
}

export function permanenceOf(tariff: Rec): Permanence {
  const lock = obj(tariff.lock_in);
  const permanence = lock === null ? null : bool(lock.permanence);
  const months = lock === null ? null : num(lock.duration_months);
  return {
    permanence,
    permanence_months: permanence === true ? months : null,
  };
}

export const SURPLUS_TYPES = ["fixed", "indexed", "none", "not_published"] as const;
export type SurplusType = (typeof SURPLUS_TYPES)[number];

export interface SurplusSummary {
  /** true = offered; false = the retailer says it is not offered; null = not published. */
  offered: boolean | null;
  /** fixed, indexed, none or not_published. */
  type: string | null;
  /** EUR/kWh as published, only when type is fixed. */
  price_eur_kwh: number | null;
  /** Whether price_eur_kwh includes taxes; null when not stated or no price. */
  price_includes_taxes: boolean | null;
}

export function surplusSummary(tariff: Rec): SurplusSummary | null {
  const s = obj(tariff.surplus_compensation);
  if (s === null) return null;
  const type = typeof s.type === "string" ? s.type : null;
  const price = obj(s.price);
  const fixed = type === "fixed" && price !== null;
  return {
    offered: bool(s.offered),
    type,
    price_eur_kwh: fixed ? num(price.value) : null,
    price_includes_taxes: fixed ? bool(price.includes_taxes) : null,
  };
}

/**
 * Whether the tariff offers surplus compensation: offered when stored, otherwise
 * derived from type (none = false, fixed or indexed = true). null when unknown.
 */
export function hasSurplusCompensation(tariff: Rec): boolean | null {
  const s = surplusSummary(tariff);
  if (s === null) return null;
  if (s.offered !== null) return s.offered;
  if (s.type === "none") return false;
  if (s.type === "fixed" || s.type === "indexed") return true;
  return null;
}

export interface ServiceArea {
  /** Retailer service area as stated on its website; null = all of Spain or unknown. */
  service_area: string[] | null;
  /** CNMC census scope codes of the retailer, kept raw; used when service_area is null. */
  scope: string[] | null;
}

function strArray(value: unknown): string[] | null {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : null;
}

/**
 * CNMC electricity census scope codes of a retailer record. They live in the
 * retailer's electricity block; records without that block fall back to a
 * root-level scope.
 */
export function electricityScopeOf(retailer: Rec): unknown {
  const block = retailer.electricity;
  if (typeof block === "object" && block !== null && !Array.isArray(block)) {
    return (block as Rec).scope;
  }
  if ("electricity" in retailer) return undefined;
  return retailer.scope;
}

/** Service area of the tariff's retailer. Tariffs have no service area of their own. */
export function serviceAreaOf(retailer: Rec | null | undefined): ServiceArea {
  if (!retailer) return { service_area: null, scope: null };
  return {
    service_area: strArray(retailer.service_area),
    scope: strArray(electricityScopeOf(retailer)),
  };
}
