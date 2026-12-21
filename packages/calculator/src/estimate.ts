/**
 * Pure, deterministic annual cost estimate over bundled tariff records.
 *
 * Uses only stored values and the normalisation helpers in normalize.ts. Missing
 * values are never invented: a tariff that cannot be costed deterministically is
 * excluded with a reason. Promotions, introductory offers and conditional
 * discounts are not applied.
 */
import {
  DAYS_PER_YEAR,
  energyPricesExTax,
  hasExTaxPrices,
  mandatoryFees,
  permanenceOf,
  electricityScopeOf,
  powerPricesEurKwDayExTax,
} from "./normalize.js";
import { DUAL_BUNDLE_WARNING, bundleOf, isDualBundle } from "./bundle.js";
import { normaliseText } from "./text.js";

type Rec = Record<string, unknown>;

export const TERRITORIES = ["peninsula_balears", "canarias", "ceuta_melilla"] as const;
export type Territory = (typeof TERRITORIES)[number];

export const EXCLUSION_REASONS = [
  "discontinued",
  "indexed",
  "flat_fee",
  "unsupported_pricing_type",
  "unusual",
  "unsupported_energy_periods",
  "requires_period_consumption",
  "missing_ex_tax_prices",
  "not_published_required_field",
  "unknown_mandatory_fees",
  "unknown_mandatory_fees_tax_regime",
  "outside_territory",
] as const;
export type ExclusionReason = (typeof EXCLUSION_REASONS)[number];

/**
 * Tax rates from the versioned table in packages/calculator/src/schema/tax-rates.ts
 * (version 2026-06). A test checks that these values match that table.
 *
 * - peninsula_balears: VAT 21 %, IEE 5.11269632 %.
 * - canarias: IGIC 0 % for household supplies with contracted power <= 10 kW, IEE 5.11269632 %.
 *   Above 10 kW the IGIC rate is not in the table, so taxes are not applied.
 * - ceuta_melilla: Melilla IPSI 1 %, IEE 5.11269632 %. The Ceuta rate is not confirmed in
 *   the table, so results carry a note.
 */
export const TAX_RATES_VERSION = "2026-06";

export interface TerritoryTaxes {
  electricity_tax_rate: number;
  indirect_tax_name: "IVA" | "IGIC" | "IPSI";
  indirect_tax_rate: number | null;
  note: string | null;
}

export function territoryTaxes(territory: Territory, maxPowerKw: number): TerritoryTaxes {
  switch (territory) {
    case "peninsula_balears":
      return {
        electricity_tax_rate: 0.0511269632,
        indirect_tax_name: "IVA",
        indirect_tax_rate: 0.21,
        note: null,
      };
    case "canarias":
      return maxPowerKw <= 10
        ? {
            electricity_tax_rate: 0.0511269632,
            indirect_tax_name: "IGIC",
            indirect_tax_rate: 0,
            note: "IGIC 0 % applies to household supply points of natural persons with contracted power <= 10 kW.",
          }
        : {
            electricity_tax_rate: 0.0511269632,
            indirect_tax_name: "IGIC",
            indirect_tax_rate: null,
            note: "Contracted power above 10 kW: the IGIC rate is not in the tax table, so taxes are not applied and totals are ex-tax.",
          };
    case "ceuta_melilla":
      return {
        electricity_tax_rate: 0.0511269632,
        indirect_tax_name: "IPSI",
        indirect_tax_rate: 0.01,
        note: "IPSI 1 % is the Melilla rate. The Ceuta rate is not confirmed in the tax table.",
      };
  }
}

export interface EstimateInput {
  power_p1_kw: number;
  power_p2_kw: number;
  annual_kwh?: number | undefined;
  energy_p1_kwh?: number | undefined;
  energy_p2_kwh?: number | undefined;
  energy_p3_kwh?: number | undefined;
  surplus_kwh: number;
  include_taxes: boolean;
  territory: Territory;
}

export interface TariffLike {
  retailer_id: string;
  tariff_id: string;
  record: Rec;
  source_url: string;
  brand: string | null;
  pricing_type: string | null;
  status: string | null;
  unusual: boolean | null;
}

export interface Breakdown {
  energy_eur: number;
  power_eur: number;
  mandatory_fees_eur: number;
  surplus_credit_eur: number;
  subtotal_ex_tax_eur: number;
  iee_eur: number | null;
  indirect_tax_eur: number | null;
  total_annual_eur: number;
}

export interface EstimateResult {
  retailer_id: string;
  tariff_id: string;
  name: string | null;
  brand: string | null;
  pricing_type: string | null;
  permanence: boolean | null;
  permanence_months: number | null;
  breakdown: Breakdown;
  surplus_note: string | null;
  warnings: string[];
  url: string | null;
  source_url: string;
  checked_at: string | null;
  /** Stored bundle object (bundle.kind), or null. */
  bundle: Rec | null;
}

function obj(v: unknown): Rec | null {
  return typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Rec) : null;
}

function finite(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

function notPublished(record: Rec): string[] {
  return Array.isArray(record.not_published)
    ? record.not_published.filter((p): p is string => typeof p === "string")
    : [];
}

export function hasPeriodSplit(input: EstimateInput): boolean {
  return (
    input.energy_p1_kwh !== undefined ||
    input.energy_p2_kwh !== undefined ||
    input.energy_p3_kwh !== undefined
  );
}

/** Territory coverage of a retailer: "yes", "no" (clearly excluded) or "unclear". */
export type Coverage = "yes" | "no" | "unclear";

const CANARY_CODES = ["GC", "TG", "FL", "PA", "HI"];

function scopeCoverage(scope: unknown, territory: Territory): Coverage {
  if (!Array.isArray(scope) || scope.length === 0) return "unclear";
  const codes = scope.filter((c): c is string => typeof c === "string");
  if (codes.includes("N")) return "yes";
  const known = codes.filter(
    (c) => c === "P" || c === "SB" || c === "CE" || c === "ML" || CANARY_CODES.includes(c),
  );
  if (known.length === 0) return "unclear";
  const covers =
    territory === "peninsula_balears"
      ? known.some((c) => c === "P" || c === "SB")
      : territory === "canarias"
        ? known.some((c) => CANARY_CODES.includes(c))
        : known.some((c) => c === "CE" || c === "ML");
  return covers ? "yes" : "no";
}

/**
 * Service area text, when it clearly names territories. Returns the coverage, or
 * null when the text cannot be interpreted clearly.
 */
function serviceAreaCoverage(area: unknown, territory: Territory): Coverage | null {
  if (!Array.isArray(area) || area.length === 0) return null;
  const text = normaliseText(area.filter((a) => typeof a === "string").join(" ; "));
  const mentionsCanarias = /canari/.test(text);
  const mentionsCeuta = /ceuta/.test(text);
  const mentionsMelilla = /melilla/.test(text);
  const excludes = /excepto|menos|salvo/.test(text);
  if (excludes) {
    const excluded = new Set<Territory>();
    if (mentionsCanarias) excluded.add("canarias");
    if (mentionsCeuta || mentionsMelilla) excluded.add("ceuta_melilla");
    if (excluded.size === 0) return null;
    return excluded.has(territory) ? "no" : "yes";
  }
  if (mentionsCanarias && !/peninsul/.test(text)) {
    return territory === "canarias" ? "yes" : "no";
  }
  if (/peninsul|balear|comunidad valenciana|municipal|onati|sudanell/.test(text)) {
    return territory === "peninsula_balears" ? "yes" : "no";
  }
  return null;
}

export function territoryCoverage(retailer: Rec | undefined, territory: Territory): Coverage {
  if (!retailer) return "unclear";
  const fromArea = serviceAreaCoverage(retailer.service_area, territory);
  if (fromArea !== null) return fromArea;
  if (Array.isArray(retailer.service_area) && retailer.service_area.length > 0) return "unclear";
  return scopeCoverage(electricityScopeOf(retailer), territory);
}

interface SurplusOutcome {
  credit: number;
  note: string | null;
}

/** Matches the name of an extra that is the retailer's solar surplus add-on. */
export const SOLAR_ADDON_NAME_RE = /solar|surplus|excedent|autoconsumo/i;

const FREE_TEXT_RE = /^\s*(?:free|gratis|gratuit[oa]|sin coste)\b/i;

/**
 * Cost of the optional solar surplus add-on, read strictly from "extras":
 * "free" only when every matching extra is explicitly free (amount 0, or no amount
 * and a cost text that starts with "free"/"gratis"); "paid" when any has a positive
 * amount; otherwise "unknown".
 */
export function solarAddonCost(record: Rec): "free" | "paid" | "unknown" {
  const extras = Array.isArray(record.extras) ? record.extras : [];
  const matching = extras
    .map((e) => obj(e))
    .filter(
      (e): e is Rec => e !== null && typeof e.name === "string" && SOLAR_ADDON_NAME_RE.test(e.name),
    );
  if (matching.length === 0) return "unknown";
  let allFree = true;
  for (const e of matching) {
    const cost = obj(e.cost);
    const amount = cost?.amount;
    if (finite(amount) && amount > 0) return "paid";
    const text = typeof cost?.text === "string" ? cost.text : "";
    const free = (finite(amount) && amount === 0) || (amount == null && FREE_TEXT_RE.test(text));
    if (!free) allFree = false;
  }
  return allFree ? "free" : "unknown";
}

function surplusCredit(record: Rec, surplusKwh: number, energyEur: number): SurplusOutcome {
  if (surplusKwh <= 0) return { credit: 0, note: null };
  const s = obj(record.surplus_compensation);
  if (s === null) {
    return { credit: 0, note: "Surplus compensation not published; no credit applied." };
  }
  const availability = obj(s.availability);
  const isAddon = availability !== null && availability.mode === "addon";
  if (isAddon) {
    const addonCost = solarAddonCost(record);
    if (addonCost === "paid") {
      return {
        credit: 0,
        note: "Surplus compensation needs a paid optional add-on; no credit applied.",
      };
    }
    if (addonCost === "unknown") {
      return {
        credit: 0,
        note: "Surplus compensation is an optional add-on with unpublished cost; no credit applied.",
      };
    }
  }
  if (s.offered === false || s.type === "none") {
    return { credit: 0, note: "No surplus compensation; no credit applied." };
  }
  if (s.type === "indexed") {
    return { credit: 0, note: "Indexed surplus compensation not estimated; no credit applied." };
  }
  const price = obj(s.price);
  if (s.offered !== true || s.type !== "fixed" || price === null || !finite(price.value)) {
    return { credit: 0, note: "Surplus compensation price not published; no credit applied." };
  }
  // RD 244/2019: simplified compensation is applied to the energy term before taxes,
  // so a price whose tax wording is not stated (null) is applied as an ex-tax price.
  const taxUnstated = price.includes_taxes === null;
  if (price.includes_taxes !== false && !taxUnstated) {
    return { credit: 0, note: "Surplus price tax basis not stated as ex-tax; no credit applied." };
  }
  const raw = surplusKwh * price.value;
  const credit = Math.min(energyEur, raw);
  const cap = typeof s.cap === "string" ? s.cap : null;
  const notes: string[] = [];
  if (isAddon) notes.push("Includes optional free solar add-on.");
  if (taxUnstated) {
    notes.push("Surplus price applied before taxes (tax wording not stated by retailer).");
  }
  if (credit < raw) notes.push("Surplus credit capped at the energy term.");
  if (cap !== null && cap !== "energy_term") {
    notes.push("Published compensation cap is '" + cap + "'; credit capped at the energy term.");
  }
  return { credit, note: notes.length > 0 ? notes.join(" ") : null };
}

export type Evaluation =
  { ok: true; result: EstimateResult } | { ok: false; reason: ExclusionReason };

export function evaluateTariff(
  t: TariffLike,
  retailer: Rec | undefined,
  input: EstimateInput,
  taxes: TerritoryTaxes,
): Evaluation {
  const r = t.record;
  const no = (reason: ExclusionReason): Evaluation => ({ ok: false, reason });

  if (t.status === "discontinued") return no("discontinued");
  if (t.pricing_type === "indexed") return no("indexed");
  if (t.pricing_type === "flat_fee") return no("flat_fee");
  if (t.pricing_type !== "fixed" && t.pricing_type !== "time_of_use") {
    return no("unsupported_pricing_type");
  }
  if (t.unusual === true) return no("unusual");

  const periods = r.energy_periods;
  const single = periods === "single";
  const tou = periods === "p1p2p3";
  if (!single && !tou) return no("unsupported_energy_periods");
  if (t.pricing_type === "fixed" && !single) return no("unsupported_energy_periods");
  if (t.pricing_type === "time_of_use" && !tou) return no("unsupported_energy_periods");

  const split = hasPeriodSplit(input);
  if (tou && !split) return no("requires_period_consumption");

  const coverage = territoryCoverage(retailer, input.territory);
  if (coverage === "no") return no("outside_territory");

  if (!hasExTaxPrices(r)) return no("missing_ex_tax_prices");
  const energy = energyPricesExTax(r);
  const power = powerPricesEurKwDayExTax(r);
  if (energy === null || power === null) return no("missing_ex_tax_prices");
  const energyOk = single
    ? finite(energy.p1)
    : finite(energy.p1) && finite(energy.p2) && finite(energy.p3);
  if (!energyOk || !finite(power.p1) || !finite(power.p2)) return no("missing_ex_tax_prices");

  const np = notPublished(r);
  const required = single
    ? ["/energy_price_eur_kwh/p1"]
    : ["/energy_price_eur_kwh/p1", "/energy_price_eur_kwh/p2", "/energy_price_eur_kwh/p3"];
  required.push("/power_price/p1", "/power_price/p2", "/power_price/unit");
  if (required.some((p) => np.includes(p))) return no("not_published_required_field");

  const fees = mandatoryFees(r);
  if (fees.eur_month_ex_tax === null) return no("unknown_mandatory_fees");

  let energyEur: number;
  if (single) {
    const total = split
      ? (input.energy_p1_kwh ?? 0) + (input.energy_p2_kwh ?? 0) + (input.energy_p3_kwh ?? 0)
      : (input.annual_kwh ?? 0);
    energyEur = total * (energy.p1 as number);
  } else {
    energyEur =
      (input.energy_p1_kwh ?? 0) * (energy.p1 as number) +
      (input.energy_p2_kwh ?? 0) * (energy.p2 as number) +
      (input.energy_p3_kwh ?? 0) * (energy.p3 as number);
  }
  const powerEur = (input.power_p1_kw * power.p1 + input.power_p2_kw * power.p2) * DAYS_PER_YEAR;
  const feesEur = fees.eur_month_ex_tax * 12;
  const surplus = surplusCredit(r, input.surplus_kwh, energyEur);
  // Electricity base: always subject to IEE and the indirect tax.
  const electricityBase = energyEur - surplus.credit + powerEur;
  const subtotal = electricityBase + feesEur;

  const applyTaxes = input.include_taxes && taxes.indirect_tax_rate !== null;
  // fees[] has no structured field saying whether a mandatory fee is subject to
  // IEE or only to the indirect tax, so a tariff with mandatory fees cannot be
  // taxed deterministically. It is excluded only when taxes are applied.
  if (applyTaxes && feesEur > 0) return no("unknown_mandatory_fees_tax_regime");
  // When taxes are applied, feesEur is 0 here, so IEE applies to the electricity base only.
  const iee = applyTaxes ? electricityBase * taxes.electricity_tax_rate : null;
  const indirect =
    applyTaxes && iee !== null
      ? (electricityBase + iee) * (taxes.indirect_tax_rate as number)
      : null;
  const total = iee !== null && indirect !== null ? subtotal + iee + indirect : subtotal;

  const lock = permanenceOf(r);
  const warnings: string[] = [];
  if (coverage === "unclear") {
    warnings.push(
      "Availability in the requested territory could not be determined from the retailer service area or census scope.",
    );
  }
  if (lock.permanence === null) warnings.push("Permanence not published.");
  const bundle = bundleOf(r);
  if (isDualBundle(bundle)) warnings.push(DUAL_BUNDLE_WARNING);

  return {
    ok: true,
    result: {
      retailer_id: t.retailer_id,
      tariff_id: t.tariff_id,
      name: typeof r.name === "string" ? r.name : null,
      brand: t.brand,
      pricing_type: t.pricing_type,
      permanence: lock.permanence,
      permanence_months: lock.permanence_months,
      breakdown: {
        energy_eur: round2(energyEur),
        power_eur: round2(powerEur),
        mandatory_fees_eur: round2(feesEur),
        surplus_credit_eur: round2(surplus.credit),
        subtotal_ex_tax_eur: round2(subtotal),
        iee_eur: iee === null ? null : round2(iee),
        indirect_tax_eur: indirect === null ? null : round2(indirect),
        total_annual_eur: round2(total),
      },
      surplus_note: surplus.note,
      warnings,
      url: typeof r.url === "string" ? r.url : null,
      source_url: t.source_url,
      checked_at: typeof r.checked_at === "string" ? r.checked_at : null,
      bundle,
    },
  };
}

export function compareResults(a: EstimateResult, b: EstimateResult): number {
  return (
    a.breakdown.total_annual_eur - b.breakdown.total_annual_eur ||
    a.retailer_id.localeCompare(b.retailer_id, "en") ||
    a.tariff_id.localeCompare(b.tariff_id, "en")
  );
}
