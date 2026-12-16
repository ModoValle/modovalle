/**
 * Turns normalised retailer records into the labels shown on the site.
 * Rule: a missing or null value is shown as "Unknown" / "Sin datos", never as "no".
 */
import { STRINGS, type Locale } from "./i18n.js";
import type { Retailer } from "./retailers.js";

export interface Label {
  text: string;
  /** Value used by the client-side filters. */
  filter: string;
}

export function sellsLabel(retailer: Retailer, locale: Locale): Label {
  const t = STRINGS[locale];
  switch (retailer.sellsToHouseholds) {
    case "yes":
    case "no_public_prices":
      return { text: t.yes, filter: "yes" };
    case "no":
      return { text: t.no, filter: "no" };
    case "unclear": {
      const reason =
        retailer.unclearReason !== null ? t.unclearReasons[retailer.unclearReason] : undefined;
      return { text: reason ? `${t.unclear} (${reason})` : t.unclear, filter: "unclear" };
    }
    default:
      return { text: t.unknown, filter: "unknown" };
  }
}

export function pricesLabel(retailer: Retailer, locale: Locale): Label {
  const t = STRINGS[locale];
  switch (retailer.sellsToHouseholds) {
    case "yes":
      return { text: t.yes, filter: "yes" };
    case "no_public_prices":
      return { text: t.noPublicPrices, filter: "no" };
    case "unclear":
      return { text: t.unclear, filter: "unclear" };
    case "no":
      // Does not sell to households, so publishing household prices does not apply.
      return { text: t.notApplicable, filter: "na" };
    default:
      return { text: t.unknown, filter: "unknown" };
  }
}

export function membershipLabel(retailer: Retailer, locale: Locale): Label {
  const t = STRINGS[locale];
  const membership = retailer.membershipRequired;
  if (membership === null || membership.required === null) {
    return { text: t.unknown, filter: "unknown" };
  }
  if (!membership.required) return { text: t.no, filter: "no" };
  const fee =
    membership.fee !== null
      ? ` (${membership.fee.toLocaleString(locale, { maximumFractionDigits: 2 })}${t.feeSuffix})`
      : "";
  return { text: `${t.yes}${fee}`, filter: "yes" };
}

/** Region name for a census scope code, or the raw code when it is not on the official legend. */
export function scopeLabel(code: string, locale: Locale): string {
  return STRINGS[locale].scopeNames[code] ?? code;
}

export interface AreaLabel {
  text: string;
  /** True when the area comes from the CNMC census scope codes. */
  fromCensus: boolean;
}

export function areaLabel(retailer: Retailer, locale: Locale): AreaLabel {
  if (retailer.serviceArea !== null) {
    return { text: retailer.serviceArea.join(", "), fromCensus: false };
  }
  if (retailer.scope.length > 0) {
    return {
      text: retailer.scope.map((code) => scopeLabel(code, locale)).join(", "),
      fromCensus: true,
    };
  }
  return { text: STRINGS[locale].unknown, fromCensus: false };
}

export interface Stats {
  /** Number of retailer records loaded from the data repository. */
  reviewed: number;
  /** Retailers that sell to households and publish their prices. */
  withPublishedPrices: number;
  hasData: boolean;
}

/** Stats are always derived from the loaded data, never hardcoded. */
export function computeStats(retailers: readonly Retailer[]): Stats {
  return {
    reviewed: retailers.length,
    withPublishedPrices: retailers.filter((r) => r.sellsToHouseholds === "yes").length,
    hasData: retailers.length > 0,
  };
}

export function formatNumber(value: number, locale: Locale): string {
  return value.toLocaleString(locale);
}
