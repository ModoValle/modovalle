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

export const CensusStatus = z.enum(["active", "deregistered"]);

export const RetailerEvidence = z.looseObject({
  url: z.url().nullable().optional().describe("Source URL; null when the evidence has no URL."),
  checked_at: DateTime.optional(),
  note: z.string().optional(),
});

export const ElectricityCensusEntry = z.looseObject({
  code: z.string().regex(/^R2-[0-9]+$/),
  status: CensusStatus,
  registered_at: IsoDate.nullable().optional(),
  deregistered_at: IsoDate.nullable().optional(),
});

/** Alias kept for electricity census entries. */
export const CensusEntry = ElectricityCensusEntry;

export const GasCensusEntry = z.looseObject({
  sifco_code: z
    .string()
    .min(1)
    .nullable()
    .describe(
      "CNMC SIFCO code from the gas census (censo/4), e.g. '617'; null when absent. Not globally unique across deregistered entries.",
    ),
  status: CensusStatus,
  registered_at: IsoDate.nullable()
    .optional()
    .describe("Activity start date in YYYY-MM-DD; future dates are allowed."),
  deregistered_at: IsoDate.nullable().optional(),
  scope_text: z
    .string()
    .nullable()
    .optional()
    .describe("Raw CNMC gas census scope text, e.g. 'Mayorista', or null when blank."),
  customer_service_phone: z
    .string()
    .nullable()
    .optional()
    .describe("Customer service phone published in the CNMC gas census, or null when blank."),
});

export const SellsToHouseholds = z
  .enum(["yes", "no", "unclear", "no_public_prices"])
  .nullable()
  .describe("null only for deregistered entries, which only carry census data.");

export const UnclearReason = z
  .enum(["website_down", "no_website", "launching", "not_stated"])
  .nullable()
  .describe("Only when sells_to_households is unclear; null otherwise.");

export const RetailerSegments = z
  .array(z.enum(["households", "businesses", "communities"]))
  .nullable()
  .describe(
    "Customer types the retailer sells to according to its own website; [] if unknown; null only when status is deregistered. Items are unique.",
  );

export const RetailerPricesIncludeTaxes = z.union([
  z.literal(true),
  z.literal(false),
  z.literal("selectable"),
  z.literal("both"),
  z.literal("unknown"),
  z.null(),
]);

/** Fields inside an energy block that may be null only when that block's status is "deregistered". */
export const BLOCK_DEREGISTERED_ONLY_NULLABLE_FIELDS = ["sells_to_households", "segments"] as const;

/** Public contact details (retailer top level and brands[]). */
export const RetailerContact = z
  .strictObject({
    email: z
      .email()
      .nullable()
      .optional()
      .describe(
        "Official public customer-service email address published on the retailer's website (generic or corporate address only, never personal employee emails); null if none is published.",
      ),
  })
  .nullable()
  .optional()
  .describe(
    "Public contact details published by the retailer. Optional; null or absent if unknown.",
  );

/** Official social media accounts (retailer top level and brands[]). */
export const RetailerSocial = z
  .strictObject({
    x: z
      .string()
      .regex(/^@[A-Za-z0-9_]{1,15}$/)
      .nullable()
      .optional()
      .describe(
        "Official X (Twitter) handle for Spain, including the leading @ (e.g. @OctopusEnergyES); null if none is published.",
      ),
  })
  .nullable()
  .optional()
  .describe(
    "Official social media accounts published by the retailer. Optional; null or absent if unknown.",
  );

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
  electricity_prices_url: z
    .url()
    .nullable()
    .optional()
    .describe(
      "Page where the brand publishes its electricity prices; null when not published or unknown.",
    ),
  gas_prices_url: z
    .url()
    .nullable()
    .optional()
    .describe("Page where the brand publishes its gas prices; null when not published or unknown."),
  prices_url: z
    .url()
    .nullable()
    .optional()
    .describe("Legacy single prices page URL; prefer electricity_prices_url and gas_prices_url."),
  contact: RetailerContact,
  social: RetailerSocial,
});

/** Key used to detect duplicate brand names: trimmed and case-insensitive. */
export function brandNameKey(name: string): string {
  return name.trim().toLowerCase();
}

export const ElectricityRetailerBlock = z.looseObject({
  status: CensusStatus,
  scope: z.array(z.string()).optional().describe(SCOPE_CODES_DESCRIPTION),
  census_entries: z.array(ElectricityCensusEntry).min(1),
  census_website: z
    .union([z.string(), z.array(z.string()), z.null()])
    .optional()
    .describe("Raw value from the CNMC electricity census, even if not a URL."),
  sells_to_households: SellsToHouseholds,
  unclear_reason: UnclearReason,
  segments: RetailerSegments,
  prices_url: z.url().nullable().optional(),
  prices_format: z.string().nullable().optional().describe("html, pdf, image, simulator, none..."),
  prices_include_taxes: RetailerPricesIncludeTaxes.optional(),
  evidence_url: z.url().nullable().optional(),
});

export const GasRetailerBlock = z.looseObject({
  status: CensusStatus,
  census_entries: z.array(GasCensusEntry).min(1),
  census_website: z
    .union([z.string(), z.array(z.string()), z.null()])
    .optional()
    .describe("Raw value from the CNMC gas census, if present."),
  sells_to_households: SellsToHouseholds,
  unclear_reason: UnclearReason,
  segments: RetailerSegments,
  prices_url: z.url().nullable().optional(),
  prices_format: z.string().nullable().optional().describe("html, pdf, image, simulator, none..."),
  prices_include_taxes: RetailerPricesIncludeTaxes.optional(),
  evidence_url: z.url().nullable().optional(),
});

function validateEnergyBlock(
  block: z.infer<typeof ElectricityRetailerBlock> | z.infer<typeof GasRetailerBlock>,
  key: "electricity" | "gas",
  ctx: z.RefinementCtx,
): void {
  if (block.sells_to_households === "unclear" && block.unclear_reason === null) {
    ctx.addIssue({
      code: "custom",
      path: [key, "unclear_reason"],
      message: "unclear_reason is required when sells_to_households is unclear",
    });
  }
  if (block.sells_to_households !== "unclear" && block.unclear_reason !== null) {
    ctx.addIssue({
      code: "custom",
      path: [key, "unclear_reason"],
      message: "unclear_reason must be null unless sells_to_households is unclear",
    });
  }
  if (block.segments !== null && new Set(block.segments).size !== block.segments.length) {
    ctx.addIssue({
      code: "custom",
      path: [key, "segments"],
      message: "segments must be unique",
    });
  }
  if (block.status !== "deregistered") {
    for (const field of BLOCK_DEREGISTERED_ONLY_NULLABLE_FIELDS) {
      if (block[field] === null) {
        ctx.addIssue({
          code: "custom",
          path: [key, field],
          message: `${field} may be null only when status is deregistered`,
        });
      }
    }
  }
}

/** Symmetric electricity + gas retailer schema. */
export const Retailer = z
  .looseObject({
    $schema: z.string().optional(),
    id: Slug.describe("Stable slug of the commercial name; never changes."),
    name: z.string(),
    commercial_name: z
      .string()
      .min(1)
      .nullable()
      .optional()
      .describe(
        "Primary consumer-facing commercial brand name when it differs from the CNMC legal name (`name`), e.g. 'bonÀrea Energía', 'niba', 'Iberdrola', 'Naturgy', 'TotalEnergies', 'Endesa', 'Barcelona Energia'.",
      ),
    tax_id: z.string().nullable().optional(),
    website: z.url().nullable().optional().describe("Real website after redirects."),
    brands: z
      .array(RetailerBrand)
      .optional()
      .describe(
        "Commercial brands of the retailer, when it sells under more than one name. Optional: omitted for retailers without separate brands. Brand names are unique within the retailer (compared trimmed and case-insensitively). Tariffs sold under a brand refer to it in their `brand` field.",
      ),
    electricity: ElectricityRetailerBlock.nullable().describe(
      "CNMC electricity retailer census and retail information, or null if the retailer is gas-only.",
    ),
    gas: GasRetailerBlock.nullable().describe(
      "CNMC gas retailer census and retail information, or null if the retailer is electricity-only.",
    ),
    service_area: z
      .array(z.string())
      .nullable()
      .describe(
        "Real service area from the website: null if it sells across all of Spain or unknown; otherwise municipalities/provinces exactly as the website states. When null, consumers fall back to electricity.scope.",
      ),
    membership_required: MembershipRequired,
    contact: RetailerContact,
    social: RetailerSocial,
    accepting_new_customers: AcceptingNewCustomers,
    conditions: z.string().nullable().optional(),
    evidence: z.array(RetailerEvidence).optional(),
    checked_at: DateTime.nullable().describe(
      "When the retailer data was last checked; null only when every non-null energy block has status deregistered.",
    ),
    requests: z.int().min(0).optional(),
    sells_gas: z
      .boolean()
      .nullable()
      .optional()
      .describe(
        "Legacy flag indicating whether the retailer also sells gas; superseded by the gas block.",
      ),
  })
  .superRefine((r, ctx) => {
    if (r.electricity === null && r.gas === null) {
      ctx.addIssue({
        code: "custom",
        path: [],
        message: "at least one of electricity or gas must be non-null",
      });
    }
    if (r.electricity !== null) validateEnergyBlock(r.electricity, "electricity", ctx);
    if (r.gas !== null) validateEnergyBlock(r.gas, "gas", ctx);

    const hasActiveBlock = r.electricity?.status === "active" || r.gas?.status === "active";
    if (hasActiveBlock && r.checked_at === null) {
      ctx.addIssue({
        code: "custom",
        path: ["checked_at"],
        message: "checked_at may be null only when every non-null energy block is deregistered",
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
  });

export type Retailer = z.infer<typeof Retailer>;
export type ElectricityRetailerBlock = z.infer<typeof ElectricityRetailerBlock>;
export type GasRetailerBlock = z.infer<typeof GasRetailerBlock>;
