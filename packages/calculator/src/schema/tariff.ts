import { z } from "zod";

import {
  AcceptingNewCustomers,
  DateTime,
  IsoDate,
  MembershipRequired,
  PricesIncludeTaxes,
  Slug,
} from "./common.js";

// Global rule: unknown values are null, never 0. Prices are strictly positive when known.
const Price = z.number().positive();
const NullablePrice = Price.nullable();

export const EnergyPrices = z
  .strictObject({
    p1: NullablePrice,
    p2: NullablePrice,
    p3: NullablePrice,
  })
  .describe(
    "EUR/kWh for 2.0TD periods P1 (punta), P2 (llano), P3 (valle). With energy_periods = 1 only p1 is used and p2/p3 are null.",
  );

export const PowerPrices = z
  .strictObject({
    p1: NullablePrice,
    p2: NullablePrice,
  })
  .describe(
    "EUR/kW/day for 2.0TD power periods P1 and P2. null when unknown or passed through at cost.",
  );

export const PriceBlock = z.strictObject({
  energy_price_eur_kwh: EnergyPrices,
  power_price_eur_kw_day: PowerPrices,
});

export const TariffEvidence = z.strictObject({
  url: z.url().nullable().describe("Source URL; null when the evidence has no URL."),
  checked_at: DateTime,
  note: z.string().optional(),
  relation: z
    .string()
    .nullable()
    .describe(
      "How a linked domain relates to the retailer's official site; null for the official site.",
    ),
  prices_format: z.enum(["html", "pdf", "image"]),
});

export const Indexed = z
  .strictObject({
    index: z.enum(["OMIE", "PVPC", "other"]),
    margin_eur_kwh: z.number().nullable(),
    management_fee: z
      .strictObject({
        amount: z.number().nullable(),
        unit: z.enum(["eur_day", "eur_month", "eur_year", "eur_kwh", "unknown"]),
      })
      .nullable(),
    formula_text: z.string().nullable(),
  })
  .nullable()
  .describe(
    "Only for pricing_type = indexed. Indexed tariffs are flagged, never computed or ranked.",
  );

export const FixedFee = z.strictObject({
  name: z.string(),
  amount: Price.nullable(),
  unit: z.enum(["eur_day", "eur_month", "eur_year", "unknown"]),
  optional: z.boolean(),
});

const AppliesTo = z.enum(["energy", "power", "whole_bill"]);

export const IntroOffer = z
  .strictObject({
    months: z.int().positive(),
    energy_price_eur_kwh: EnergyPrices.optional(),
    power_price_eur_kw_day: PowerPrices.optional(),
    discount_percent: z.number().positive().max(100).optional(),
    applies_to: AppliesTo.nullable(),
  })
  .nullable()
  .describe(
    "First-year (or first N months) offer; prices follow prices_include_taxes like the main prices.",
  );

export const DiscountCondition = z.enum([
  "direct_debit",
  "e_invoice",
  "bundle",
  "membership",
  "other",
]);

export const Discount = z
  .strictObject({
    applies_to: AppliesTo,
    percent: z.number().positive().max(100).nullable(),
    eur_amount: z
      .number()
      .positive()
      .nullable()
      .describe("EUR per month before taxes, prorated by billing days."),
    months: z
      .int()
      .positive()
      .nullable()
      .describe("Applies during the first N contract months; null = always."),
    condition: DiscountCondition.nullable().describe("null = unconditional discount."),
    note: z.string().nullable(),
  })
  .refine((d) => (d.percent === null) !== (d.eur_amount === null), {
    message: "exactly one of percent or eur_amount must be set",
  });

export const PriceRef = z.strictObject({
  type: z.enum(["fixed", "indexed"]),
  value: z
    .number()
    .positive()
    .nullable()
    .describe("EUR/kWh before taxes when fixed; null when indexed or unknown."),
});

export const Surplus = z.strictObject({
  mode: z.enum(["none", "simplified", "virtual_battery"]),
  price: PriceRef.nullable(),
  cap: z
    .enum(["energy_term", "none"])
    .nullable()
    .describe(
      "energy_term: compensation cannot exceed the energy term of the billing period (simplified self-consumption rule). null = unknown (the legal energy_term cap is assumed).",
    ),
});

export const VirtualBattery = z
  .strictObject({
    offered: z.boolean().nullable(),
    included_or_addon: z.enum(["included", "addon"]).nullable(),
    monthly_fee: z.number().nonnegative().nullable().describe("EUR/month before taxes."),
    signup_fee: z.number().nonnegative().nullable(),
    surplus_price: PriceRef.nullable(),
    stores: z.enum(["eur", "kwh"]).nullable(),
    kwh_return_value: z
      .number()
      .positive()
      .nullable()
      .describe("EUR per stored kWh when used (stores = kwh)."),
    offsets: z.enum(["energy", "energy_and_power", "full_bill"]).nullable(),
    balance_expiry: z.string().nullable(),
    balance_cap: z.number().positive().nullable(),
    other_supply_points: z.boolean().nullable(),
    on_switch: z
      .string()
      .nullable()
      .describe("What happens to the balance when leaving the retailer."),
    requirements: z.string().nullable(),
  })
  .nullable();

export const ExitPenalty = z
  .strictObject({
    amount: z.number().positive().nullable(),
    formula: z.string().nullable(),
    source: z.string().nullable(),
  })
  .nullable()
  .refine((p) => p === null || p.amount !== null || p.formula !== null, {
    message: "exit_penalty needs an amount or a formula",
  });

export const TariffConditions = z
  .strictObject({
    membership_required: MembershipRequired,
    accepting_new_customers: AcceptingNewCustomers,
    service_area: z.array(z.string()).nullable(),
  })
  .describe("Tariff-level overrides, only when they differ from the retailer.");

export const Tariff = z
  .strictObject({
    $schema: z.string().optional(),
    id: Slug,
    retailer_id: Slug,
    name: z.string(),
    url: z.url(),
    access_tariff: z.literal("2.0TD"),
    checked_at: DateTime,
    evidence: z.array(TariffEvidence),
    pricing_type: z.enum(["fixed", "indexed", "flat_fee"]),
    indexed: Indexed,
    prices_include_taxes: PricesIncludeTaxes,
    prices_tax_territory: z
      .enum(["peninsula_balearics", "canary_islands", "ceuta", "melilla"])
      .nullable()
      .describe(
        "Territory whose taxes the published tax-inclusive prices use. null = not stated (peninsula is assumed).",
      ),
    energy_periods: z.union([z.literal(1), z.literal(3)]),
    energy_price_eur_kwh: EnergyPrices,
    power_price_eur_kw_day: PowerPrices,
    prices_ex_tax: PriceBlock.nullable().describe(
      "Only when the website gives ex-tax figures; else null.",
    ),
    power_pass_through: z
      .boolean()
      .describe("Power is passed through at cost: power prices are null, never 0."),
    fixed_fees: z.array(FixedFee),
    intro_offer: IntroOffer,
    discounts: z.array(Discount),
    permanence_months: z.int().nonnegative().nullable(),
    exit_penalty: ExitPenalty,
    surplus: Surplus,
    virtual_battery: VirtualBattery,
    conditions: TariffConditions,
    valid_from: IsoDate.nullable(),
    valid_to: IsoDate.nullable(),
  })
  .superRefine((t, ctx) => {
    if ((t.pricing_type === "indexed") !== (t.indexed !== null)) {
      ctx.addIssue({
        code: "custom",
        path: ["indexed"],
        message: "indexed must be set if and only if pricing_type is indexed",
      });
    }
    const blocks: [string, z.infer<typeof EnergyPrices>][] = [
      ["energy_price_eur_kwh", t.energy_price_eur_kwh],
    ];
    if (t.prices_ex_tax) blocks.push(["prices_ex_tax", t.prices_ex_tax.energy_price_eur_kwh]);
    if (t.energy_periods === 1) {
      for (const [path, e] of blocks) {
        if (e.p2 !== null || e.p3 !== null) {
          ctx.addIssue({
            code: "custom",
            path: [path],
            message: "with energy_periods = 1, p2 and p3 must be null",
          });
        }
      }
    }
    if (
      t.power_pass_through &&
      (t.power_price_eur_kw_day.p1 !== null || t.power_price_eur_kw_day.p2 !== null)
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["power_price_eur_kw_day"],
        message: "power prices must be null when power_pass_through is true",
      });
    }
    if (t.surplus.mode === "virtual_battery" && t.virtual_battery === null) {
      ctx.addIssue({
        code: "custom",
        path: ["virtual_battery"],
        message: "virtual_battery is required when surplus.mode is virtual_battery",
      });
    }
  });

export type Tariff = z.infer<typeof Tariff>;
export type EnergyPrices = z.infer<typeof EnergyPrices>;
export type PowerPrices = z.infer<typeof PowerPrices>;
export type Discount = z.infer<typeof Discount>;
