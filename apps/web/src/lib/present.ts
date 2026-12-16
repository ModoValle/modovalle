/**
 * Turns normalised retailer records into the English labels shown on the site.
 * Rule: a missing or null value is shown as "Unknown", never as "no".
 */
import type { Retailer } from "./retailers.js";

export const UNKNOWN = "Unknown";

/**
 * CNMC census scope codes ("Ámbito actuación"), kept exactly as written.
 * N, P and INT FR come from the census legend; the island and city codes are
 * our reading of the usual non-peninsular systems. Unknown codes are shown raw.
 */
export const SCOPE_MEANINGS: Readonly<Record<string, string>> = {
  N: "National",
  P: "Peninsular",
  "INT FR": "Interconnection with France",
  SB: "Balearic Islands",
  GC: "Gran Canaria",
  TG: "Tenerife",
  FL: "Fuerteventura–Lanzarote",
  PA: "La Palma",
  HI: "El Hierro",
  CE: "Ceuta",
  ML: "Melilla",
  p: "Peninsular (lowercase “p” as written in the census)",
};

export const UNCLEAR_REASONS: Readonly<Record<string, string>> = {
  website_down: "website down",
  no_website: "no website found",
  launching: "still launching",
  not_stated: "not stated on its website",
};

export interface Label {
  text: string;
  /** Value used by the client-side filters. */
  filter: string;
}

export function sellsLabel(retailer: Retailer): Label {
  switch (retailer.sellsToHouseholds) {
    case "yes":
    case "no_public_prices":
      return { text: "Yes", filter: "yes" };
    case "no":
      return { text: "No", filter: "no" };
    case "unclear": {
      const reason =
        retailer.unclearReason !== null ? UNCLEAR_REASONS[retailer.unclearReason] : undefined;
      return { text: reason ? `Unclear (${reason})` : "Unclear", filter: "unclear" };
    }
    default:
      return { text: UNKNOWN, filter: "unknown" };
  }
}

export function pricesLabel(retailer: Retailer): Label {
  switch (retailer.sellsToHouseholds) {
    case "yes":
      return { text: "Yes", filter: "yes" };
    case "no_public_prices":
      return { text: "No public prices", filter: "no" };
    case "unclear":
      return { text: "Unclear", filter: "unclear" };
    default:
      // "no" means it does not sell to households, which says nothing about prices.
      return { text: UNKNOWN, filter: "unknown" };
  }
}

export function membershipLabel(retailer: Retailer): Label {
  const membership = retailer.membershipRequired;
  if (membership === null || membership.required === null) {
    return { text: UNKNOWN, filter: "unknown" };
  }
  if (!membership.required) return { text: "No", filter: "no" };
  const fee =
    membership.fee !== null
      ? ` (${membership.fee.toLocaleString("en", { maximumFractionDigits: 2 })} € fee)`
      : "";
  return { text: `Yes${fee}`, filter: "yes" };
}

export function scopeLabel(code: string): string {
  const meaning = SCOPE_MEANINGS[code];
  return meaning ? `${code} (${meaning})` : code;
}

export interface AreaLabel {
  text: string;
  /** True when the area comes from the raw CNMC census scope codes. */
  fromScope: boolean;
}

export function areaLabel(retailer: Retailer): AreaLabel {
  if (retailer.serviceArea !== null) {
    return { text: retailer.serviceArea.join(", "), fromScope: false };
  }
  if (retailer.scope.length > 0) {
    return { text: retailer.scope.map(scopeLabel).join(", "), fromScope: true };
  }
  return { text: UNKNOWN, fromScope: false };
}

export const SOURCE_LABELS: Readonly<Record<NonNullable<Retailer["sourceKind"]>, string>> = {
  prices: "Prices",
  evidence: "Source",
  website: "Website",
};
