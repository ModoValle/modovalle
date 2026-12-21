/**
 * MCP wrapper for dual household electricity (2.0TD) + natural gas (RL.1-RL.3) annual cost estimation.
 * Pure calculation and ranking live in @modovalle/calculator/engine.
 */
import { z } from "zod";
import {
  DUAL_DEFAULT_LIMIT,
  DUAL_ESTIMATE_ASSUMPTIONS,
  DUAL_MAX_LIMIT,
  GAS_TERRITORIES,
  GAS_TOLLS,
  rankDualTariffs,
  type BestSeparatePair,
  type DualElectricityLeg,
  type DualGasLeg,
  type EstimateAnnualDualCostArgs,
  type SameRetailerPair,
} from "@modovalle/calculator/engine";
import { LICENSE, LICENSE_URL, getDataset, type Dataset } from "./dataset.js";

export {
  DUAL_DEFAULT_LIMIT,
  DUAL_ESTIMATE_ASSUMPTIONS,
  DUAL_MAX_LIMIT,
  type BestSeparatePair,
  type DualElectricityLeg,
  type DualGasLeg,
  type EstimateAnnualDualCostArgs,
  type SameRetailerPair,
};

const kwh = (description: string) => z.number().nonnegative().optional().describe(description);

export const estimateAnnualDualCostInput = {
  power_p1_kw: z
    .number()
    .positive()
    .describe("Contracted electricity power in period P1 (punta), in kW, e.g. 4.6."),
  power_p2_kw: z
    .number()
    .positive()
    .optional()
    .describe(
      "Contracted electricity power in period P2 (valle), in kW. Defaults to power_p1_kw when omitted.",
    ),
  annual_electricity_kwh: z
    .number()
    .nonnegative()
    .describe(
      "Total annual electricity consumption in kWh. When p1_kwh/p2_kwh/p3_kwh are omitted, only fixed (single-price) electricity tariffs are compared; when a period split is given, time-of-use electricity tariffs are also evaluated using the split.",
    ),
  p1_kwh: kwh(
    "Optional annual electricity consumption in period P1 (punta), in kWh. Omitted periods count as 0 when any period is given.",
  ),
  p2_kwh: kwh(
    "Optional annual electricity consumption in period P2 (llano), in kWh. Omitted periods count as 0 when any period is given.",
  ),
  p3_kwh: kwh(
    "Optional annual electricity consumption in period P3 (valle), in kWh. Omitted periods count as 0 when any period is given.",
  ),
  annual_gas_kwh: z
    .number()
    .positive()
    .describe("Total annual natural gas consumption in kWh (positive number)."),
  gas_toll: z
    .enum(GAS_TOLLS)
    .optional()
    .describe(
      "Optional domestic gas toll band: 'rl1' (<= 5,000 kWh/yr), 'rl2' (5,001-15,000 kWh/yr) or 'rl3' (15,001-50,000 kWh/yr). Auto-selected from annual_gas_kwh when omitted.",
    ),
  territory: z
    .enum(GAS_TERRITORIES)
    .optional()
    .describe(
      "Tax territory for dual electricity+gas supply: 'peninsula_balears' (default and only piped natural gas territory).",
    ),
  include_taxes: z
    .boolean()
    .optional()
    .describe(
      "true to include electricity taxes (IEE + 21 % VAT) and gas taxes (IEH 0.00234 EUR/kWh + 21 % VAT); false for ex-tax totals. Default false.",
    ),
  retailer_id: z
    .string()
    .trim()
    .min(1)
    .optional()
    .describe("Only consider tariffs of this retailer id (slug)."),
  brand: z
    .string()
    .trim()
    .min(1)
    .optional()
    .describe(
      "Only consider tariffs sold under this commercial brand, case- and accent-insensitive.",
    ),
  permanence: z
    .boolean()
    .optional()
    .describe(
      "true for tariffs with permanence, false for tariffs explicitly without permanence. Unknown permanence matches neither.",
    ),
  limit: z
    .int()
    .min(1)
    .max(DUAL_MAX_LIMIT)
    .optional()
    .describe(
      `Maximum number of same-retailer pairs to return (1-${DUAL_MAX_LIMIT}). Default ${DUAL_DEFAULT_LIMIT}.`,
    ),
};

export function estimateAnnualDualCost(
  args: EstimateAnnualDualCostArgs,
  ds: Dataset = getDataset(),
) {
  const ref = {
    data_commit: ds.data_commit,
    data_date: ds.data_date,
    data_commit_url: ds.data_commit_url,
  };
  const ranked = rankDualTariffs(args, ds);
  if (ranked.error) {
    return { ...ranked, ...ref };
  }
  return {
    ...ranked,
    ...ref,
    license: LICENSE,
    license_url: LICENSE_URL,
    disclaimer:
      "Estimates are indicative and exclude promotions and discounts not reflected in published prices. Always check the current prices with each retailer before signing a contract.",
  };
}
