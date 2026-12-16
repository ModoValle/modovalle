/**
 * Turns normalised retailer records into the English labels shown on the site.
 * Rule: a missing or null value is shown as "Unknown", never as "no".
 */
import type { Retailer } from "./retailers.js";

export const UNKNOWN = "Unknown";

/**
 * Official CNMC census legend for the scope codes ("Ámbito actuación"), in English.
 * Any code not on this list is shown exactly as written in the census.
 */
export const SCOPE_MEANINGS: Readonly<Record<string, string>> = {
  N: "National",
  P: "Peninsular",
  // Lowercase "p" as written in the census, a casing variant of "P".
  p: "Peninsular",
  AL: "Alicante",
  AN: "Andorra",
  AR: "Aragón",
  B: "Barcelona",
  CAT: "Catalonia",
  GE: "Girona",
  MU: "Murcia",
  RI: "La Rioja",
  T: "Tarragona",
  V: "Valencian Community",
  "INT FR": "Exchange with France",
  SB: "Balearic system",
  GC: "Gran Canaria",
  TG: "Tenerife–La Gomera",
  FL: "Fuerteventura–Lanzarote",
  PA: "La Palma",
  HI: "El Hierro",
  CE: "Ceuta",
  ML: "Melilla",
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
    case "no":
      // Does not sell to households, so publishing household prices does not apply.
      return { text: "Not applicable", filter: "na" };
    default:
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

/** Region name for a census scope code, or the raw code when its meaning is unknown. */
export function scopeLabel(code: string): string {
  return SCOPE_MEANINGS[code] ?? code;
}

export interface AreaLabel {
  text: string;
  /** True when the area comes from the CNMC census scope codes. */
  fromCensus: boolean;
}

export function areaLabel(retailer: Retailer): AreaLabel {
  if (retailer.serviceArea !== null) {
    return { text: retailer.serviceArea.join(", "), fromCensus: false };
  }
  if (retailer.scope.length > 0) {
    return { text: retailer.scope.map(scopeLabel).join(", "), fromCensus: true };
  }
  return { text: UNKNOWN, fromCensus: false };
}

export const SOURCE_LABELS: Readonly<Record<NonNullable<Retailer["sourceKind"]>, string>> = {
  prices: "Prices",
  evidence: "Source",
  website: "Website",
};
