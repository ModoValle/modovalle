export const VERSION = "0.0.0";

export * from "./schema/index.js";
export * from "./text.js";
export * from "./bundle.js";
export {
  DAYS_PER_YEAR,
  DAYS_PER_MONTH,
  round6,
  type EnergyPrices as NormalizedEnergyPrices,
  type PowerPricesKwDay,
  exTaxBlock,
  hasExTaxPrices,
  energyPricesExTax,
  powerToEurKwDay,
  powerPricesEurKwDayExTax,
  feeToEurMonth,
  type MandatoryFees,
  mandatoryFees,
  type Permanence,
  permanenceOf,
  SURPLUS_TYPES,
  type SurplusType,
  type SurplusSummary,
  surplusSummary,
  hasSurplusCompensation,
  type ServiceArea,
  electricityScopeOf,
  serviceAreaOf,
} from "./normalize.js";
export * from "./estimate.js";
export * from "./estimate-gas.js";
export * from "./ranking.js";
