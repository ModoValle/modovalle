// Versioned table of VAT (IVA/IGIC/IPSI), electricity tax (IEE), and natural gas
// hydrocarbon tax (IEH) rates used to derive ex-tax prices and compute tax-inclusive
// annual estimates. Add a new version instead of editing an old one, so derived
// values stay traceable.

export interface TaxRates {
  /** VAT / IGIC / IPSI as a fraction, e.g. 0.21. */
  vat: number;
  /** Electricity tax (IEE) as a fraction, e.g. 0.0511269632. */
  electricity_tax: number;
}

export interface TaxRatesVersion {
  version: string;
  valid_from: string;
  note: string;
  territories: Record<
    "peninsula_balearics" | "canary_islands" | "ceuta" | "melilla",
    TaxRates | null
  >;
}

export const TAX_RATES: TaxRatesVersion[] = [
  {
    version: "2026-06",
    valid_from: "2026-06-01",
    note: "Peninsula and Balearics: VAT 21 %, IEE 5.11269632 %. Canary Islands: IGIC 0 % for household supply points of natural persons with contracted power <= 10 kW. Melilla: IPSI 1 %. Ceuta: not confirmed, no derivation.",
    territories: {
      peninsula_balearics: { vat: 0.21, electricity_tax: 0.0511269632 },
      canary_islands: { vat: 0, electricity_tax: 0.0511269632 },
      ceuta: null,
      melilla: { vat: 0.01, electricity_tax: 0.0511269632 },
    },
  },
];

export const CURRENT_TAX_RATES_VERSION = "2026-06";

export function getTaxRates(
  territory: keyof TaxRatesVersion["territories"] | null,
  version: string = CURRENT_TAX_RATES_VERSION,
): TaxRates | null {
  const v = TAX_RATES.find((x) => x.version === version);
  if (!v) return null;
  // null territory = not stated: peninsula is assumed.
  return v.territories[territory ?? "peninsula_balearics"];
}

export interface GasTaxRates {
  /** VAT as a fraction, e.g. 0.21 (Peninsula and Balearic Islands). */
  vat: number;
  /** Domestic natural gas hydrocarbon tax (IEH) in EUR/kWh, volumetric on consumption. */
  hydrocarbon_tax_eur_kwh: number;
}

export interface GasTaxRatesVersion {
  version: string;
  valid_from: string;
  note: string;
  territories: Record<"peninsula_balearics", GasTaxRates>;
}

export const GAS_TAX_RATES: GasTaxRatesVersion[] = [
  {
    version: "2026-06",
    valid_from: "2026-06-01",
    note: "Peninsula and Balearics (piped natural gas): domestic hydrocarbon tax (IEH) 0.00234 EUR/kWh volumetric on consumption, VAT 21 % applied to (fixed + variable + mandatory fees + IEH).",
    territories: {
      peninsula_balearics: { vat: 0.21, hydrocarbon_tax_eur_kwh: 0.00234 },
    },
  },
];

export const CURRENT_GAS_TAX_RATES_VERSION = "2026-06";

export function getGasTaxRates(
  territory: keyof GasTaxRatesVersion["territories"] = "peninsula_balearics",
  version: string = CURRENT_GAS_TAX_RATES_VERSION,
): GasTaxRates | null {
  const v = GAS_TAX_RATES.find((x) => x.version === version);
  if (!v) return null;
  return v.territories[territory];
}
