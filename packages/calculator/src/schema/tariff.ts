import { z } from "zod";

import { DateTime, IsoDate, Slug } from "./common.js";

// Electricity tariff schema for tariffs/electricity/<retailer_id>/<tariff_id>.json.
// Global rules:
// - unknown values are null, never 0; prices are strictly positive when known;
// - prices are stored exactly as published, with explicit units and tax flags;
// - "desde" prices and price ranges are not prices (they go to price_notes, value stays null);
// - indexed tariffs are stored but never calculated or ranked;
// - "not published" (looked for and not published by the retailer) is null, and the field's
//   JSON pointer is listed in not_published[] so it can be told apart from "unknown".

/** Strictly positive price; unknown is null, never 0. */
export const Price = z.number().positive();
const NullablePrice = Price.nullable();

export const HttpUrl = z
  .url()
  .regex(/^https?:\/\//, "must be an http(s) URL")
  .refine((u) => !/localhost|127\.0\.0\.1/.test(u), "must be a public URL");

/** JSON pointer (RFC 6901) to a field of the tariff document. */
export const JsonPointer = z.string().regex(/^(\/([^~/]|~[01])*)+$/);

export const TariffStatus = z
  .enum(["active", "discontinued", "unknown"])
  .describe("Whether the tariff is currently offered. unknown when the source does not say.");

export const Segment = z.enum(["households", "businesses", "communities"]);

export const PricingType = z
  .enum(["fixed", "time_of_use", "indexed", "flat_fee"])
  .nullable()
  .describe(
    "fixed: one energy price all day. time_of_use: different energy prices by period or retailer bands. indexed: follows a market index (OMIE, PVPC) plus margin/fee; stored, never ranked. flat_fee: fixed monthly amount for an energy allowance (see flat_fee). null: not published or unknown.",
  );

export const EnergyPeriods = z
  .enum(["single", "p1p2p3", "own_bands", "hourly"])
  .nullable()
  .describe(
    "single: one price (only p1). p1p2p3: regulated 2.0TD periods P1 punta, P2 llano, P3 valle. own_bands: retailer-defined hours (see price_notes). hourly: changes every hour. null: not published or unknown.",
  );

export const EnergyPrices = z
  .strictObject({ p1: NullablePrice, p2: NullablePrice, p3: NullablePrice })
  .describe(
    "Energy prices as published, in the unit given by energy_price_unit (EUR/kWh unless energy_price_unit is unknown). P1 punta, P2 llano, P3 valle (or band 1/2/3 for own_bands). With a single price, only p1 is used and p2/p3 are null.",
  );

export const EnergyPriceUnit = z
  .enum(["eur_kwh", "unknown"])
  .describe(
    "Unit of energy_price_eur_kwh exactly as published. eur_kwh: EUR/kWh (or cents of EUR/kWh, converted to EUR). unknown: the source prints the energy prices with a unit that is not EUR/kWh and that is not converted; the literal unit is kept in price_notes.",
  );

export const PowerUnit = z
  .enum(["eur_kw_day", "eur_kw_month", "eur_kw_year", "eur_kw_no_period", "unknown"])
  .describe(
    "Unit exactly as published. eur_kw_no_period: the source publishes EUR/kW without a time period (day, month or year); the period is never assumed. unknown: the source publishes a power unit that is none of these (e.g. EUR/kW/30 days or EUR/kWh); it is never converted, and the literal unit is kept in price_notes.",
  );

export const PowerPrices = z
  .strictObject({
    unit: PowerUnit.nullable().describe(
      "Unit exactly as published; null when not published; unknown when published with a unit outside the enum.",
    ),
    p1: NullablePrice,
    p2: NullablePrice,
  })
  .describe("Power price per kW for 2.0TD power periods P1 and P2, in the published unit.");

export const PriceBlock = z.strictObject({
  energy_price_eur_kwh: EnergyPrices,
  power_price: PowerPrices,
});

export const TaxTerritory = z.enum(["peninsula_balearics", "canary_islands", "ceuta", "melilla"]);

export const Taxes = z.strictObject({
  prices_include_taxes: z
    .union([
      z.literal(true),
      z.literal(false),
      z.literal("both"),
      z.literal("selectable"),
      z.null(),
    ])
    .describe(
      "As published: true = prices include taxes, false = exclude taxes, both = both figures shown (the stored numbers are without taxes), selectable = toggle, null = not published or unknown.",
    ),
  includes_vat: z
    .boolean()
    .nullable()
    .describe("Published prices include VAT/IGIC/IPSI; null = not stated."),
  includes_electricity_tax: z
    .boolean()
    .nullable()
    .describe("Published prices include the electricity tax (IEE); null = not stated."),
  vat_rate_percent: z.number().positive().nullable().describe("VAT/IGIC/IPSI rate if stated."),
  electricity_tax_rate_percent: z.number().positive().nullable().describe("IEE rate if stated."),
  tax_territory: TaxTerritory.nullable().describe(
    "Territory whose taxes the prices use; null = not stated (peninsula assumed for derivation).",
  ),
  ex_tax: PriceBlock.nullable().describe(
    "Ex-tax prices: copied when the published numbers are already without taxes, or derived by the converter from the versioned tax table.",
  ),
  derived: z
    .boolean()
    .describe("true when ex_tax was derived from the tax table rather than published."),
  rates_version: z
    .string()
    .nullable()
    .describe("Version of the VAT and electricity-tax rates table used when derived; else null."),
});

export const FeeUnit = z.enum(["eur_day", "eur_month", "eur_year", "eur_kwh", "unknown"]);

export const Fee = z.strictObject({
  name: z.string(),
  kind: z.enum(["management_fee", "service_fee", "margin", "other"]),
  amount: Price.nullable(),
  unit: FeeUnit,
  includes_taxes: z.boolean().nullable(),
  optional: z.boolean().nullable().describe("true when the fee only applies under a condition."),
  condition: z.string().nullable(),
});

export const FlatFee = z
  .strictObject({
    monthly_fee: Price.nullable().describe("Fixed amount per month, as published."),
    includes_taxes: z.boolean().nullable(),
    included: z
      .string()
      .nullable()
      .describe("What the flat fee includes, e.g. an energy allowance in kWh."),
  })
  .nullable()
  .describe("Only for pricing_type = flat_fee.");

export const Indexed = z
  .strictObject({
    index: z.enum(["OMIE", "PVPC", "other"]).nullable(),
    margin_eur_kwh: z.number().nonnegative().nullable(),
    formula_text: z.string().nullable(),
  })
  .nullable()
  .describe("Only for pricing_type = indexed. Indexed tariffs are never computed or ranked.");

export const PriceNote = z
  .strictObject({
    field: JsonPointer.describe("JSON pointer of the field the note refers to."),
    kind: z.enum(["from_price", "range", "formula", "bands", "other"]),
    text: z.string(),
    source_url: HttpUrl.nullable(),
  })
  .describe(
    "Published text about prices that is not itself a stored price: 'desde' prices, ranges, indexed formulas, own band hours.",
  );

export const IntroOffer = z
  .strictObject({
    months: z.int().positive().nullable().describe("Duration in months; null if not stated."),
    discount_percent: z.number().positive().max(100).nullable(),
    energy_price_eur_kwh: EnergyPrices.nullable().describe("Introductory energy prices, if given."),
    applies_to: z.enum(["energy", "power", "whole_bill"]).nullable(),
    conditions: z.string().nullable(),
  })
  .nullable()
  .describe("Introductory offer (e.g. first-year discount): price or discount and duration.");

export const ExitPenalty = z
  .strictObject({
    amount: Price.nullable(),
    formula: z.string().nullable(),
    source_url: HttpUrl.nullable(),
  })
  .nullable();

export const LockIn = z.strictObject({
  permanence: z
    .boolean()
    .nullable()
    .describe("true = lock-in (permanencia); false = explicitly none; null = not published."),
  duration_months: z.int().positive().nullable(),
  exit_penalty: ExitPenalty,
});

export const Availability = z
  .strictObject({
    mode: z.enum(["included", "addon", "only_certain_tariffs"]),
    cost_text: z.string().nullable().describe("Cost as published, for addon."),
    tariffs: z.array(z.string()).nullable().describe("Tariff names, for only_certain_tariffs."),
  })
  .nullable();

export const VirtualBattery = z.strictObject({
  offered: z.boolean().nullable(),
  name: z.string().nullable(),
  cost: z
    .strictObject({
      amount: z.number().nonnegative().nullable(),
      unit: z.enum(["eur_month", "eur_year", "eur_once", "unknown"]),
      text: z.string().nullable().describe("Cost as published."),
    })
    .nullable(),
  expiry: z.string().nullable().describe("Balance expiry as stated, e.g. '12 months', 'never'."),
  conditions: z.string().nullable(),
  availability: Availability,
});

export const SurplusCompensation = z.strictObject({
  offered: z
    .boolean()
    .nullable()
    .describe("true = offered; false = the page says no; null = not published."),
  type: z
    .enum(["fixed", "indexed", "none", "not_published"])
    .describe(
      "fixed: a published EUR/kWh. indexed: follows an index. none: no compensation offered. not_published: offered or unknown, price not published.",
    ),
  price: z
    .strictObject({
      value: NullablePrice.describe(
        "EUR/kWh as published; null when indexed, unpublished or unknown.",
      ),
      includes_taxes: z.boolean().nullable(),
    })
    .nullable(),
  cap: z
    .enum(["energy_term", "bill", "other"])
    .nullable()
    .describe(
      "energy_term: limited to the energy term of the billing period. bill: whole bill. null = not published.",
    ),
  cap_text: z.string().nullable(),
  availability: Availability,
  virtual_battery: VirtualBattery,
  conditions: z.string().nullable(),
  evidence_url: HttpUrl.nullable(),
});

export const ExtraEvidence = z.strictObject({
  url: HttpUrl.nullable(),
  quote: z.string().nullable(),
});

export const Extra = z.strictObject({
  name: z.string(),
  kind: z.enum(["discount", "service", "ev", "bundle", "other"]).nullable(),
  mode: z
    .enum(["included", "optional_addon", "restricted_to_tariffs", "conditional"])
    .describe(
      "included; optional_addon; restricted_to_tariffs: only with certain tariffs; conditional: depends on a condition such as direct debit or e-billing (see condition).",
    ),
  cost: z
    .strictObject({
      amount: z.number().nonnegative().nullable(),
      unit: z.enum(["eur_day", "eur_month", "eur_year", "eur_once", "unknown"]),
      includes_taxes: z.boolean().nullable(),
      text: z.string().nullable().describe("Cost as published ('free', 'not_published', ...)."),
    })
    .nullable(),
  restricted_to_tariffs: z
    .array(z.string())
    .nullable()
    .describe("Tariff names or ids the extra is limited to; only for restricted_to_tariffs."),
  condition: z
    .string()
    .nullable()
    .describe(
      "Condition as published, verbatim. Required (non-empty) when mode is conditional; null otherwise.",
    ),
  evidence: ExtraEvidence.nullable(),
});

export const Bundle = z
  .strictObject({
    kind: z.enum(["electricity_gas", "electricity_service", "electricity_ev", "other"]),
    base_tariff_name: z
      .string()
      .nullable()
      .describe("Name of the standalone tariff this bundle modifies."),
    price_note: z.string().nullable().describe("Bundle price or discount as published, if any."),
  })
  .nullable()
  .describe("Set when the row is a bundle variant (e.g. electricity + gas); null for standalone.");

export const TariffEvidence = z.strictObject({
  url: HttpUrl.nullable().describe("Source URL; null when the evidence has no URL."),
  checked_at: DateTime.nullable(),
  quote: z.string().nullable(),
  fields: z
    .array(JsonPointer)
    .describe("JSON pointers of the fields this evidence backs; [] when not specified."),
});

export const Tariff = z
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
    access_tariff: z.literal("2.0TD"),
    status: TariffStatus,
    pricing_type: PricingType,
    energy_periods: EnergyPeriods,
    energy_price_eur_kwh: EnergyPrices,
    energy_price_unit: EnergyPriceUnit.nullable()
      .optional()
      .describe(
        "Unit of energy_price_eur_kwh as published: eur_kwh, or unknown when printed with another unit (never converted; literal unit in price_notes). null or absent: unit not published. Optional so files written before this field stay valid.",
      ),
    power_price: PowerPrices,
    power_pass_through: z
      .boolean()
      .nullable()
      .describe("Power passed through at cost (e.g. BOE price): power prices are null, never 0."),
    taxes: Taxes,
    fees: z.array(Fee),
    flat_fee: FlatFee,
    indexed: Indexed,
    price_notes: z.array(PriceNote),
    intro_offer: IntroOffer,
    lock_in: LockIn,
    surplus_compensation: SurplusCompensation,
    extras: z.array(Extra),
    bundle: Bundle,
    conditions: z.string().nullable().describe("Other tariff conditions, as published."),
    unusual: z.boolean().nullable(),
    unusual_reason: z.string().nullable(),
    valid_from: IsoDate.nullable(),
    valid_to: IsoDate.nullable(),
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
    if (t.pricing_type === "fixed" && t.energy_periods !== null && t.energy_periods !== "single") {
      issue(["energy_periods"], "pricing_type fixed means a single energy price");
    }
    if (t.pricing_type === "time_of_use" && t.energy_periods === "single") {
      issue(["energy_periods"], "pricing_type time_of_use cannot have a single energy price");
    }
    if (t.energy_periods === "single") {
      if (t.energy_price_eur_kwh.p2 !== null || t.energy_price_eur_kwh.p3 !== null) {
        issue(["energy_price_eur_kwh"], "with a single energy price, p2 and p3 must be null");
      }
      const ex = t.taxes.ex_tax?.energy_price_eur_kwh;
      if (ex && (ex.p2 !== null || ex.p3 !== null)) {
        issue(
          ["taxes", "ex_tax", "energy_price_eur_kwh"],
          "with a single energy price, p2 and p3 must be null",
        );
      }
    }
    if (t.taxes.derived && (t.taxes.ex_tax === null || t.taxes.rates_version === null)) {
      issue(["taxes", "derived"], "derived requires ex_tax and rates_version");
    }
    if (!t.taxes.derived && t.taxes.rates_version !== null) {
      issue(["taxes", "rates_version"], "rates_version only when derived is true");
    }
    if (t.power_pass_through === true && (t.power_price.p1 !== null || t.power_price.p2 !== null)) {
      issue(["power_price"], "power prices must be null when power_pass_through is true");
    }
    if (t.lock_in.permanence !== true && t.lock_in.duration_months !== null) {
      issue(["lock_in", "duration_months"], "duration_months only when permanence is true");
    }
    const s = t.surplus_compensation;
    if (
      (s.type === "none" || s.type === "not_published") &&
      s.price !== null &&
      s.price.value !== null
    ) {
      issue(
        ["surplus_compensation", "price"],
        "no surplus price when type is none or not_published",
      );
    }
    if (s.type === "indexed" && s.price !== null && s.price.value !== null) {
      issue(["surplus_compensation", "price"], "indexed surplus has no fixed price");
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
    if (
      t.power_price.unit === "eur_kw_no_period" &&
      (t.unusual !== true || t.unusual_reason === null)
    ) {
      issue(
        ["unusual"],
        "eur_kw_no_period power prices must be flagged unusual with an unusual_reason",
      );
    }
    if (t.unusual !== true && t.unusual_reason !== null) {
      issue(["unusual_reason"], "unusual_reason only when unusual is true");
    }
    if (new Set(t.not_published).size !== t.not_published.length) {
      issue(["not_published"], "not_published entries must be unique");
    }
    if (t.valid_from && t.valid_to && t.valid_from > t.valid_to) {
      issue(["valid_to"], "valid_to must not be before valid_from");
    }
  });

export type Tariff = z.infer<typeof Tariff>;
export type EnergyPrices = z.infer<typeof EnergyPrices>;
export type PowerPrices = z.infer<typeof PowerPrices>;
