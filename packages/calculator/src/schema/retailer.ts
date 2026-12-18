import { z } from "zod";

import { AcceptingNewCustomers, DateTime, IsoDate, MembershipRequired, Slug } from "./common.js";

/**
 * Legend of the CNMC census scope codes ("Ámbito actuación").
 * Codes are stored raw, exactly as the census writes them.
 */
export const SCOPE_CODES_DESCRIPTION = [
  "CNMC census scope codes ('Ámbito actuación'), kept raw exactly as the census writes them.",
  "N: Nacional (all of Spain).",
  "P: Peninsular.",
  "p: lowercase 'P' as written in the census (taken as Peninsular).",
  "INT FR: Intercambio con Francia.",
  "INTER AND: unknown (probably Intercambio con Andorra).",
  "SB: Baleares.",
  "GC: Gran Canaria.",
  "TG: Tenerife.",
  "FL: Fuerteventura-Lanzarote.",
  "PA: La Palma.",
  "HI: El Hierro.",
  "CE: Ceuta.",
  "ML: Melilla.",
  "V, AR, AL, AN, CAT, CG, ME, T: unknown regional or province codes (no legend found).",
  "Free text (e.g. 'CAMPRODON LLANARS (GE)': local area Camprodon / Llanars, Girona) is kept raw.",
  "Malformed values (e.g. 'GC: TG', 'SB: TG', 'PA: HI', 'SB: CE', colon instead of '; ') are kept raw.",
  "N, P and INT FR come from the census page legend; the island/system codes are our reading of the usual non-peninsular electricity systems.",
].join(" ");

const CensusStatus = z.enum(["active", "deregistered"]);

export const RetailerEvidence = z.looseObject({
  url: z.url().nullable().optional().describe("Source URL; null when the evidence has no URL."),
  checked_at: DateTime.optional(),
  note: z.string().optional(),
});

export const CensusEntry = z.looseObject({
  code: z.string().regex(/^R2-[0-9]+$/),
  status: CensusStatus,
  registered_at: IsoDate.nullable().optional(),
  deregistered_at: IsoDate.nullable().optional(),
});

export const SellsToHouseholds = z
  .enum(["yes", "no", "unclear", "no_public_prices"])
  .nullable()
  .describe("null only for deregistered retailers, which only carry census data.");
export const UnclearReason = z
  .enum(["website_down", "no_website", "launching", "not_stated"])
  .nullable()
  .describe("Only when sells_to_households is unclear; null otherwise.");

/** Fields that may be null only when the retailer status is "deregistered". */
export const DEREGISTERED_ONLY_NULLABLE_FIELDS = [
  "sells_to_households",
  "segments",
  "checked_at",
] as const;

/**
 * A commercial brand used by a retailer that sells under more than one name.
 * Retailers without separate brands omit `brands`.
 */
export const RetailerBrand = z.strictObject({
  name: z
    .string()
    .min(1)
    .describe("Published commercial brand name, e.g. a second brand of the same retailer."),
  website: z.url().nullable().describe("Brand website; null when not published or unknown."),
  prices_url: z
    .url()
    .nullable()
    .optional()
    .describe("Page where the brand publishes its prices; null when not published or unknown."),
});

/** Key used to detect duplicate brand names: trimmed and case-insensitive. */
export function brandNameKey(name: string): string {
  return name.trim().toLowerCase();
}

/** Retailer schema, based on the pass 1 draft. */
export const Retailer = z
  .looseObject({
    $schema: z.string().optional(),
    id: Slug.describe("Stable slug of the commercial name; never changes."),
    name: z.string(),
    tax_id: z.string().nullable().optional(),
    status: CensusStatus.optional(),
    scope: z.array(z.string()).optional().describe(SCOPE_CODES_DESCRIPTION),
    census_entries: z.array(CensusEntry).min(1),
    census_website: z
      .union([z.string(), z.array(z.string()), z.null()])
      .optional()
      .describe("Raw value from the census, even if not a URL."),
    website: z.url().nullable().optional().describe("Real website after redirects."),
    sells_to_households: SellsToHouseholds,
    unclear_reason: UnclearReason,
    prices_url: z.url().nullable().optional(),
    prices_format: z
      .string()
      .nullable()
      .optional()
      .describe("html, pdf, image, simulator, none..."),
    prices_include_taxes: z
      .union([
        z.literal(true),
        z.literal(false),
        z.literal("selectable"),
        z.literal("both"),
        z.literal("unknown"),
        z.null(),
      ])
      .optional(),
    evidence_url: z.url().nullable().optional(),
    evidence: z.array(RetailerEvidence).optional(),
    conditions: z.string().nullable().optional(),
    checked_at: DateTime.nullable().describe(
      "When the retailer data was last checked; null only for deregistered retailers.",
    ),
    requests: z.int().min(0).optional(),
    segments: z
      .array(z.enum(["households", "businesses", "communities"]))
      .nullable()
      .describe(
        "Customer types the retailer sells to according to its own website; [] if unknown. Items are unique.",
      ),
    membership_required: MembershipRequired,
    service_area: z
      .array(z.string())
      .nullable()
      .describe(
        "Real service area from the website: null if it sells across all of Spain or unknown; otherwise municipalities/provinces exactly as the website states. When null, consumers fall back to scope.",
      ),
    accepting_new_customers: AcceptingNewCustomers,
    brands: z
      .array(RetailerBrand)
      .optional()
      .describe(
        "Commercial brands of the retailer, when it sells under more than one name. Optional: omitted for retailers without separate brands. Brand names are unique within the retailer (compared trimmed and case-insensitively). Tariffs sold under a brand refer to it in their `brand` field.",
      ),
    sells_gas: z
      .boolean()
      .nullable()
      .optional()
      .describe(
        "Whether the retailer also sells gas: true, false, or null when unknown. Optional: omitted when not collected.",
      ),
  })
  .superRefine((r, ctx) => {
    if (r.sells_to_households === "unclear" && r.unclear_reason === null) {
      ctx.addIssue({
        code: "custom",
        path: ["unclear_reason"],
        message: "unclear_reason is required when sells_to_households is unclear",
      });
    }
    if (r.sells_to_households !== "unclear" && r.unclear_reason !== null) {
      ctx.addIssue({
        code: "custom",
        path: ["unclear_reason"],
        message: "unclear_reason must be null unless sells_to_households is unclear",
      });
    }
    if (r.brands !== undefined) {
      const seen = new Set<string>();
      r.brands.forEach((brand, i) => {
        const key = brandNameKey(brand.name);
        if (seen.has(key)) {
          ctx.addIssue({
            code: "custom",
            path: ["brands", i, "name"],
            message: "duplicate brand name within the retailer",
          });
        }
        seen.add(key);
      });
    }
    if (r.segments !== null && new Set(r.segments).size !== r.segments.length) {
      ctx.addIssue({ code: "custom", path: ["segments"], message: "segments must be unique" });
    }
    // Only deregistered retailers (census data only) may leave these fields null.
    if (r.status !== "deregistered") {
      for (const field of DEREGISTERED_ONLY_NULLABLE_FIELDS) {
        if (r[field] === null) {
          ctx.addIssue({
            code: "custom",
            path: [field],
            message: `${field} may be null only when status is deregistered`,
          });
        }
      }
    }
  });

export type Retailer = z.infer<typeof Retailer>;
