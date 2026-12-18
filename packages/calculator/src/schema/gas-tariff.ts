import { z } from "zod";

import { DateTime, IsoDate, Slug } from "./common.js";
import {
  Bundle,
  Extra,
  FeeUnit,
  FlatFee,
  HttpUrl,
  JsonPointer,
  LockIn,
  Price,
  PriceNote,
  Segment,
  TariffEvidence,
  TariffStatus,
  TaxTerritory,
} from "./tariff.js";

// Gas tariff schema for tariffs/gas/<retailer_id>/<tariff_id>.json.
// Global rules mirror electricity tariffs:
// - unknown values are null, never 0 (though a published fixed or variable term of 0 is allowed if explicitly published);
// - prices are stored exactly as published, with explicit units and tax flags;
// - "not published" (looked for and not published by the retailer) is null, and its JSON pointer
//   is listed in not_published[];
// - domestic hydrocarbon tax (IEH) is volumetric: 0.00234 EUR/kWh on the variable term, not a percentage.

const NonNegativePrice = z.number().nonnegative().nullable();

export const GasPricingType = z
  .enum(["regulated_tur", "fixed", "indexed", "flat_fee"])
  .nullable()
  .describe(
    "regulated_tur: regulated Tarifa de Ultimo Recurso published quarterly in the BOE. fixed: fixed variable and fixed terms. indexed: follows a gas market index (e.g. MIBGAS) plus margin/fee. flat_fee: fixed monthly amount for a gas allowance. null: not published or unknown.",
  );

export const GasFixedTermUnit = z
  .enum(["eur_day", "eur_month", "eur_year", "unknown"])
  .nullable()
  .describe(
    "Unit of fixed_term exactly as published; null when not published; unknown when published with another unit (literal unit kept in price_notes).",
  );

export const GasTollExTax = z
  .strictObject({
    fixed_term: NonNegativePrice.describe("Ex-tax fixed term in fixed_term_unit, or null."),
    variable_term_eur_kwh: NonNegativePrice.describe("Ex-tax variable term in EUR/kWh, or null."),
  })
  .nullable()
  .describe(
    "Ex-tax fixed and variable terms for this toll band: copied when published without taxes, or derived from the versioned tax table.",
  );

export const GasTollBand = z
  .strictObject({
    fixed_term: NonNegativePrice.describe("Fixed term as published, in fixed_term_unit."),
    fixed_term_unit: GasFixedTermUnit,
    variable_term_eur_kwh: NonNegativePrice.describe(
      "Variable energy term as published, in EUR/kWh.",
    ),
    ex_tax: GasTollExTax,
  })
  .describe("Published and ex-tax prices for one gas access toll band (RL.1, RL.2 or RL.3).");

export const GasTolls = z
  .strictObject({
    rl1: GasTollBand.nullable().describe(
      "RL.1 toll band (<= 5,000 kWh/year), or null if not offered.",
    ),
    rl2: GasTollBand.nullable().describe(
      "RL.2 toll band (5,000-15,000 kWh/year), or null if not offered.",
    ),
    rl3: GasTollBand.nullable().describe(
      "RL.3 toll band (15,000-50,000 kWh/year), or null if not offered.",
    ),
  })
  .describe(
    "Prices by household gas access toll band; null for any band the tariff does not offer.",
  );

export const GasTaxes = z.strictObject({
  prices_include_taxes: z
    .union([
      z.literal(true),
      z.literal(false),
      z.literal("both"),
      z.literal("selectable"),
      z.null(),
    ])
    .describe(
      "As published: true = prices include taxes, false = exclude taxes, both = both figures shown (stored numbers are without taxes), selectable = toggle, null = not published or unknown.",
    ),
  includes_vat: z
    .boolean()
    .nullable()
    .describe("Published prices include VAT/IGIC/IPSI; null = not stated."),
  includes_hydrocarbon_tax: z
    .boolean()
    .nullable()
    .describe(
      "Published variable term includes the special hydrocarbon tax (IEH, Impuesto Especial sobre Hidrocarburos: 0.00234 EUR/kWh volumetric on household gas consumption, not a percentage); null = not stated.",
    ),
  vat_rate_percent: z
    .number()
    .positive()
    .nullable()
    .optional()
    .describe("VAT/IGIC/IPSI rate if stated."),
  hydrocarbon_tax_eur_kwh: z
    .number()
    .nonnegative()
    .nullable()
    .optional()
    .describe(
      "Published IEH rate in EUR/kWh if stated (standard domestic rate is 0.00234 EUR/kWh).",
    ),
  tax_territory: TaxTerritory.nullable()
    .optional()
    .describe("Territory whose taxes the prices use; null = not stated."),
  derived: z
    .boolean()
    .describe(
      "true when tolls.*.ex_tax values were derived from the tax table rather than published.",
    ),
  rates_version: z
    .string()
    .nullable()
    .describe("Version of the tax rates table used when derived is true; else null."),
  note: z.string().nullable().optional().describe("Optional tax note as published."),
});

export const GasFeeTaxRegime = z
  .enum(["vat_only", "ieh_and_vat", "unknown"])
  .nullable()
  .describe(
    "Tax regime of the fee when known: vat_only (subject to VAT/IGIC/IPSI only), ieh_and_vat (subject to IEH and VAT/IGIC/IPSI), unknown or null.",
  );

export const GasFee = z.strictObject({
  name: z.string(),
  kind: z.enum(["management_fee", "service_fee", "margin", "other"]),
  amount: Price.nullable(),
  unit: FeeUnit,
  includes_taxes: z.boolean().nullable(),
  optional: z.boolean().nullable().describe("true when the fee only applies under a condition."),
  condition: z.string().nullable(),
  tax_regime: GasFeeTaxRegime.optional(),
});

export const GasIndexed = z
  .strictObject({
    index: z.enum(["MIBGAS", "TTF", "other"]).nullable(),
    margin_eur_kwh: z.number().nonnegative().nullable(),
    formula_text: z.string().nullable(),
  })
  .nullable()
  .describe("Only for pricing_type = indexed.");

export const GasIntroOffer = z
  .strictObject({
    months: z.int().positive().nullable().describe("Duration in months; null if not stated."),
    discount_percent: z.number().positive().max(100).nullable(),
    applies_to: z.enum(["variable", "fixed", "whole_bill"]).nullable(),
    conditions: z.string().nullable(),
  })
  .nullable()
  .describe("Introductory offer (e.g. first-year discount): discount and duration.");

export const GasTariff = z
  .strictObject({
    $schema: z.string().optional(),
    retailer_id: Slug,
    tariff_id: Slug.describe("Stable slug, unique within the retailer."),
    brand: z
      .string()
      .min(1)
      .nullable()
      .optional()
      .describe(
        "Commercial brand name the tariff is sold under, exactly as listed in the retailer's `brands[].name`. null or omitted when the tariff is sold under the retailer's own name.",
      ),
    name: z
      .string()
      .nullable()
      .describe("Tariff name as published; null when the retailer publishes no tariff name."),
    url: HttpUrl.nullable().describe("Tariff page."),
    segment: Segment.nullable(),
    status: TariffStatus,
    pricing_type: GasPricingType,
    effective_from: IsoDate.nullable()
      .optional()
      .describe("Start date of the published tariff period (YYYY-MM-DD), e.g. quarterly BOE TUR."),
    effective_until: IsoDate.nullable()
      .optional()
      .describe("End date of the published tariff period (YYYY-MM-DD), e.g. quarterly BOE TUR."),
    tolls: GasTolls,
    taxes: GasTaxes,
    fees: z.array(GasFee),
    indexed: GasIndexed,
    flat_fee: FlatFee,
    price_notes: z.array(PriceNote),
    intro_offer: GasIntroOffer,
    lock_in: LockIn,
    extras: z
      .array(Extra)
      .describe(
        "Optional extras, add-ons and conditional discounts (including dual electricity+gas discounts; never baked into base prices).",
      ),
    bundle: Bundle,
    conditions: z.string().nullable().describe("Other tariff conditions, as published."),
    unusual: z.boolean(),
    unusual_reason: z.string().nullable(),
    valid_from: IsoDate.nullable().optional(),
    valid_to: IsoDate.nullable().optional(),
    checked_at: DateTime,
    not_published: z
      .array(JsonPointer)
      .describe(
        "JSON pointers of fields that were looked for and are not published by the retailer. Their value is null. Fields not listed and null are unknown or not applicable.",
      ),
    evidence: z.array(TariffEvidence),
  })
  .superRefine((t, ctx) => {
    const issue = (path: (string | number)[], message: string) =>
      ctx.addIssue({ code: "custom", path, message });

    if ((t.pricing_type === "indexed") !== (t.indexed !== null)) {
      issue(["indexed"], "indexed must be set if and only if pricing_type is indexed");
    }
    if ((t.pricing_type === "flat_fee") !== (t.flat_fee !== null)) {
      issue(["flat_fee"], "flat_fee must be set if and only if pricing_type is flat_fee");
    }
    if (t.taxes.derived && t.taxes.rates_version === null) {
      issue(["taxes", "derived"], "derived requires rates_version");
    }
    if (!t.taxes.derived && t.taxes.rates_version !== null) {
      issue(["taxes", "rates_version"], "rates_version only when derived is true");
    }
    if (t.lock_in.permanence !== true && t.lock_in.duration_months !== null) {
      issue(["lock_in", "duration_months"], "duration_months only when permanence is true");
    }
    t.extras.forEach((x, i) => {
      if (x.mode === "restricted_to_tariffs" && (x.restricted_to_tariffs ?? []).length === 0) {
        issue(
          ["extras", i, "restricted_to_tariffs"],
          "restricted_to_tariffs needs at least one tariff",
        );
      }
      if (x.mode !== "restricted_to_tariffs" && x.restricted_to_tariffs !== null) {
        issue(["extras", i, "restricted_to_tariffs"], "restricted_to_tariffs only for that mode");
      }
      if (x.mode === "conditional" && (x.condition === null || x.condition.trim() === "")) {
        issue(["extras", i, "condition"], "conditional extras need the condition text");
      }
      if (x.mode !== "conditional" && x.condition !== null) {
        issue(["extras", i, "condition"], "condition only for conditional extras");
      }
    });
    if (t.unusual && (t.unusual_reason === null || t.unusual_reason.trim() === "")) {
      issue(["unusual_reason"], "unusual_reason is required when unusual is true");
    }
    if (!t.unusual && t.unusual_reason !== null) {
      issue(["unusual_reason"], "unusual_reason only when unusual is true");
    }
    if (new Set(t.not_published).size !== t.not_published.length) {
      issue(["not_published"], "not_published entries must be unique");
    }
    if (t.effective_from && t.effective_until && t.effective_from > t.effective_until) {
      issue(["effective_until"], "effective_until must not be before effective_from");
    }
    if (t.valid_from && t.valid_to && t.valid_from > t.valid_to) {
      issue(["valid_to"], "valid_to must not be before valid_from");
    }
  });

export type GasTariff = z.infer<typeof GasTariff>;
export type GasTollBand = z.infer<typeof GasTollBand>;
export type GasTolls = z.infer<typeof GasTolls>;
