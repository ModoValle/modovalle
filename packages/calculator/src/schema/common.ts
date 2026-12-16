import { z } from "zod";

/** Stable slug: lowercase letters and digits separated by single hyphens. */
export const Slug = z
  .string()
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)
  .describe("Stable slug; never changes.");

/** ISO 8601 date-time with offset (Europe/Madrid when written by the data pipeline). */
export const DateTime = z.iso.datetime({ offset: true });

/** ISO 8601 calendar date (YYYY-MM-DD). */
export const IsoDate = z.iso.date();

/** How a retailer or tariff publishes its prices with respect to taxes. */
export const PricesIncludeTaxes = z
  .union([z.literal(true), z.literal(false), z.literal("both"), z.literal("selectable")])
  .describe(
    "true: published prices include taxes. false: they exclude taxes. both: both figures are shown at the same time. selectable: there is a real with/without-tax toggle.",
  );

export const MembershipRequired = z
  .strictObject({
    required: z.boolean().nullable(),
    fee: z.number().nullable().describe("Membership fee in EUR, if stated."),
    notes: z.string().nullable(),
  })
  .nullable()
  .describe("For cooperatives that only sell to members. null if unknown or not applicable.");

export const AcceptingNewCustomers = z.boolean().nullable();
