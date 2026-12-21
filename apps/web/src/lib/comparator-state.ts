/**
 * Pure URL-serializable comparator state, household presets, and calculation runner.
 * Zero DOM dependencies so it runs identically in Node (build-time SSR + tests) and browser.
 */
import {
  rankDualTariffs,
  rankElectricityTariffs,
  rankGasTariffs,
  selectGasToll,
  type CalculatorDataset,
  type GasToll,
  type Territory,
} from "@modovalle/calculator/engine";
import { isRegionalOrLocal } from "./retailer-scope.js";

export type ComparatorMode = "luz" | "gas" | "dual";
export type UiTerritory = "peninsula" | "baleares" | "canarias" | "ceuta_melilla";
export type PresetId = "flat" | "house" | "solar" | "solar_battery";

export interface ComparatorState {
  mode: ComparatorMode;
  powerP1: number;
  powerP2: number;
  annualElecKwh: number;
  useSplit: boolean;
  pctP1: number;
  pctP2: number;
  pctP3: number;
  surplusKwh: number;
  annualGasKwh: number;
  gasToll: "auto" | GasToll;
  territory: UiTerritory;
  includeTaxes: boolean;
  noPermanence: boolean;
  fixedOnly: boolean;
  /** Hide retailers with regional or local coverage only. */
  nationalOnly: boolean;
}

export const DEFAULT_STATE: ComparatorState = {
  mode: "luz",
  powerP1: 4.6,
  powerP2: 4.6,
  annualElecKwh: 3500,
  useSplit: true,
  pctP1: 30,
  pctP2: 25,
  pctP3: 45,
  surplusKwh: 0,
  annualGasKwh: 5000,
  gasToll: "auto",
  territory: "peninsula",
  includeTaxes: true,
  noPermanence: false,
  fixedOnly: false,
  nationalOnly: false,
};

export interface HouseholdPreset {
  id: PresetId;
  labelEs: string;
  labelEn: string;
  patch: Partial<ComparatorState>;
}

export const HOUSEHOLD_PRESETS: readonly HouseholdPreset[] = [
  {
    id: "flat",
    labelEs: "Piso",
    labelEn: "Flat",
    patch: {
      powerP1: 4.6,
      powerP2: 4.6,
      annualElecKwh: 3500,
      useSplit: true,
      pctP1: 30,
      pctP2: 25,
      pctP3: 45,
      surplusKwh: 0,
      annualGasKwh: 5000,
      gasToll: "auto",
    },
  },
  {
    id: "house",
    labelEs: "Vivienda",
    labelEn: "House",
    patch: {
      powerP1: 5.75,
      powerP2: 5.75,
      annualElecKwh: 5000,
      useSplit: true,
      pctP1: 30,
      pctP2: 25,
      pctP3: 45,
      surplusKwh: 0,
      annualGasKwh: 9000,
      gasToll: "auto",
    },
  },
  {
    id: "solar",
    labelEs: "Solar",
    labelEn: "Solar",
    patch: {
      powerP1: 4.6,
      powerP2: 4.6,
      annualElecKwh: 3500,
      useSplit: true,
      pctP1: 20,
      pctP2: 25,
      pctP3: 55,
      surplusKwh: 1500,
      annualGasKwh: 5000,
      gasToll: "auto",
    },
  },
  {
    id: "solar_battery",
    labelEs: "Solar + batería",
    labelEn: "Solar + battery",
    patch: {
      powerP1: 5.5,
      powerP2: 5.5,
      annualElecKwh: 4500,
      useSplit: true,
      pctP1: 5,
      pctP2: 15,
      pctP3: 80,
      surplusKwh: 600,
      annualGasKwh: 5000,
      gasToll: "auto",
    },
  },
];

export function detectActivePreset(state: ComparatorState): PresetId | null {
  for (const preset of HOUSEHOLD_PRESETS) {
    const p = preset.patch;
    if (
      state.powerP1 === p.powerP1 &&
      state.powerP2 === p.powerP2 &&
      state.annualElecKwh === p.annualElecKwh &&
      state.useSplit === p.useSplit &&
      state.pctP1 === p.pctP1 &&
      state.pctP2 === p.pctP2 &&
      state.pctP3 === p.pctP3 &&
      state.surplusKwh === p.surplusKwh &&
      (state.mode === "luz" || state.annualGasKwh === p.annualGasKwh)
    ) {
      return preset.id;
    }
  }
  return null;
}

export function toEngineTerritory(t: UiTerritory): Territory {
  if (t === "canarias") return "canarias";
  if (t === "ceuta_melilla") return "ceuta_melilla";
  return "peninsula_balears";
}

function parsePosNum(raw: string | null, fallback: number, min: number, max: number): number {
  if (raw === null || raw.trim() === "") return fallback;
  const n = Number(raw.replace(",", "."));
  if (!Number.isFinite(n) || n < min || n > max) return fallback;
  return n;
}

function parseBool(raw: string | null, fallback: boolean): boolean {
  if (raw === null) return fallback;
  if (raw === "1" || raw === "true") return true;
  if (raw === "0" || raw === "false") return false;
  return fallback;
}

export function parseComparatorQuery(search: string): ComparatorState {
  const q = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const rawMode = q.get("mode");
  const mode: ComparatorMode =
    rawMode === "gas" || rawMode === "dual" || rawMode === "luz" ? rawMode : DEFAULT_STATE.mode;

  const powerP1 = parsePosNum(q.get("p1"), DEFAULT_STATE.powerP1, 0.1, 15);
  const powerP2 = parsePosNum(q.get("p2"), powerP1, 0.1, 15);
  const annualElecKwh = parsePosNum(q.get("kwh"), DEFAULT_STATE.annualElecKwh, 1, 50000);
  const useSplit = parseBool(q.get("split"), DEFAULT_STATE.useSplit);

  let pctP1 = parsePosNum(q.get("ep1"), DEFAULT_STATE.pctP1, 0, 100);
  let pctP2 = parsePosNum(q.get("ep2"), DEFAULT_STATE.pctP2, 0, 100);
  let pctP3 = parsePosNum(q.get("ep3"), DEFAULT_STATE.pctP3, 0, 100);
  const sum = pctP1 + pctP2 + pctP3;
  if (sum <= 0 || Math.abs(sum - 100) > 1) {
    pctP1 = DEFAULT_STATE.pctP1;
    pctP2 = DEFAULT_STATE.pctP2;
    pctP3 = DEFAULT_STATE.pctP3;
  }

  const surplusKwh = parsePosNum(q.get("solar"), DEFAULT_STATE.surplusKwh, 0, 30000);
  const annualGasKwh = parsePosNum(q.get("gas"), DEFAULT_STATE.annualGasKwh, 1, 100000);

  const rawToll = q.get("toll");
  const gasToll: "auto" | GasToll =
    rawToll === "rl1" || rawToll === "rl2" || rawToll === "rl3" ? rawToll : "auto";

  const rawTerr = q.get("ter");
  const territory: UiTerritory =
    rawTerr === "peninsula" ||
    rawTerr === "baleares" ||
    rawTerr === "canarias" ||
    rawTerr === "ceuta_melilla"
      ? rawTerr
      : DEFAULT_STATE.territory;

  const includeTaxes = parseBool(q.get("tax"), DEFAULT_STATE.includeTaxes);
  const noPermanence = parseBool(q.get("noperm"), DEFAULT_STATE.noPermanence);
  const fixedOnly = parseBool(q.get("fixed"), DEFAULT_STATE.fixedOnly);
  const nationalOnly = parseBool(q.get("nat"), DEFAULT_STATE.nationalOnly);

  return {
    mode,
    powerP1,
    powerP2,
    annualElecKwh,
    useSplit,
    pctP1,
    pctP2,
    pctP3,
    surplusKwh,
    annualGasKwh,
    gasToll,
    territory,
    includeTaxes,
    noPermanence,
    fixedOnly,
    nationalOnly,
  };
}

export function serializeComparatorQuery(state: ComparatorState): string {
  const q = new URLSearchParams();
  if (state.mode !== DEFAULT_STATE.mode) q.set("mode", state.mode);
  if (state.powerP1 !== DEFAULT_STATE.powerP1) q.set("p1", String(state.powerP1));
  if (state.powerP2 !== state.powerP1) q.set("p2", String(state.powerP2));
  if (state.annualElecKwh !== DEFAULT_STATE.annualElecKwh)
    q.set("kwh", String(state.annualElecKwh));
  if (state.useSplit !== DEFAULT_STATE.useSplit) q.set("split", state.useSplit ? "1" : "0");
  if (
    state.useSplit &&
    (state.pctP1 !== DEFAULT_STATE.pctP1 ||
      state.pctP2 !== DEFAULT_STATE.pctP2 ||
      state.pctP3 !== DEFAULT_STATE.pctP3)
  ) {
    q.set("ep1", String(state.pctP1));
    q.set("ep2", String(state.pctP2));
    q.set("ep3", String(state.pctP3));
  }
  if (state.surplusKwh !== DEFAULT_STATE.surplusKwh) q.set("solar", String(state.surplusKwh));
  if (state.annualGasKwh !== DEFAULT_STATE.annualGasKwh) q.set("gas", String(state.annualGasKwh));
  if (state.gasToll !== DEFAULT_STATE.gasToll) q.set("toll", state.gasToll);
  if (state.territory !== DEFAULT_STATE.territory) q.set("ter", state.territory);
  if (state.includeTaxes !== DEFAULT_STATE.includeTaxes)
    q.set("tax", state.includeTaxes ? "1" : "0");
  if (state.noPermanence !== DEFAULT_STATE.noPermanence) q.set("noperm", "1");
  if (state.fixedOnly !== DEFAULT_STATE.fixedOnly) q.set("fixed", "1");
  if (state.nationalOnly !== DEFAULT_STATE.nationalOnly) q.set("nat", "1");
  const str = q.toString();
  return str ? "?" + str : "";
}

export function splitEnergyKwh(state: ComparatorState): { p1: number; p2: number; p3: number } {
  const sum = state.pctP1 + state.pctP2 + state.pctP3;
  const f1 = sum > 0 ? state.pctP1 / sum : 0.3;
  const f2 = sum > 0 ? state.pctP2 / sum : 0.25;
  const p1 = Math.round(state.annualElecKwh * f1 * 100) / 100;
  const p2 = Math.round(state.annualElecKwh * f2 * 100) / 100;
  const p3 = Math.max(0, Math.round((state.annualElecKwh - p1 - p2) * 100) / 100);
  return { p1, p2, p3 };
}

export function computeMedian(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid] ?? null;
  const a = sorted[mid - 1] ?? 0;
  const b = sorted[mid] ?? 0;
  return Math.round(((a + b) / 2) * 100) / 100;
}

export function effectiveGasToll(state: ComparatorState): GasToll | null {
  return state.gasToll === "auto" ? selectGasToll(state.annualGasKwh) : state.gasToll;
}

function rankForState(state: ComparatorState, ds: CalculatorDataset) {
  const permanence = state.noPermanence ? false : undefined;
  if (state.mode === "luz") {
    const split = state.useSplit ? splitEnergyKwh(state) : null;
    const out = rankElectricityTariffs(
      {
        power_p1_kw: state.powerP1,
        power_p2_kw: state.powerP2,
        annual_kwh: split ? undefined : state.annualElecKwh,
        energy_p1_kwh: split ? split.p1 : undefined,
        energy_p2_kwh: split ? split.p2 : undefined,
        energy_p3_kwh: split ? split.p3 : undefined,
        surplus_kwh: state.surplusKwh,
        include_taxes: state.includeTaxes,
        territory: toEngineTerritory(state.territory),
        pricing_type: state.fixedOnly ? "fixed" : undefined,
        permanence,
        limit: 500,
      },
      ds,
    );
    const median = out.error
      ? null
      : computeMedian(out.results.map((r) => r.breakdown.total_annual_eur));
    return { mode: "luz" as const, data: out, median };
  }

  if (state.mode === "gas") {
    const out = rankGasTariffs(
      {
        annual_kwh: state.annualGasKwh,
        toll: state.gasToll === "auto" ? undefined : state.gasToll,
        include_taxes: state.includeTaxes,
        territory: "peninsula_balears",
        pricing_type: state.fixedOnly ? "fixed" : undefined,
        permanence,
        limit: 500,
      },
      ds,
    );
    const median = out.error
      ? null
      : computeMedian(out.results.map((r) => r.breakdown.total_annual_eur));
    return { mode: "gas" as const, data: out, median };
  }

  const split = state.useSplit ? splitEnergyKwh(state) : null;
  const out = rankDualTariffs(
    {
      power_p1_kw: state.powerP1,
      power_p2_kw: state.powerP2,
      annual_electricity_kwh: state.annualElecKwh,
      p1_kwh: split ? split.p1 : undefined,
      p2_kwh: split ? split.p2 : undefined,
      p3_kwh: split ? split.p3 : undefined,
      surplus_kwh: state.surplusKwh,
      annual_gas_kwh: state.annualGasKwh,
      gas_toll: state.gasToll === "auto" ? undefined : state.gasToll,
      include_taxes: state.includeTaxes,
      territory: "peninsula_balears",
      pricing_type: state.fixedOnly ? "fixed" : undefined,
      permanence,
      limit: 50,
    },
    ds,
  );
  return { mode: "dual" as const, data: out, median: null };
}

/** Splits a dataset into national-coverage retailers and regional/local ones. */
export function splitDatasetByScope(ds: CalculatorDataset): {
  national: CalculatorDataset;
  regional: CalculatorDataset;
} {
  const regionalIds = new Set<string>();
  for (const [id, entry] of ds.byId) if (isRegionalOrLocal(entry.record)) regionalIds.add(id);
  const pick = (wantRegional: boolean): CalculatorDataset => ({
    byId: ds.byId,
    tariffs: ds.tariffs.filter((t) => regionalIds.has(t.retailer_id) === wantRegional),
    gasTariffs: ds.gasTariffs.filter((t) => regionalIds.has(t.retailer_id) === wantRegional),
  });
  return { national: pick(false), regional: pick(true) };
}

export type RankedResults = ReturnType<typeof rankForState>;

export interface ComparatorResults {
  /** Main ranking, national-coverage retailers only. */
  main: RankedResults;
  /** Regional/local retailers ranked on their own; null when nationalOnly is set. */
  regional: RankedResults | null;
  /** Dual mode only: ranking over every retailer, to surface cheaper regional splits. */
  dualAll: RankedResults | null;
}

/**
 * National-first ranking: national-coverage tariffs form the main list (and its
 * best option and deltas); regional/local tariffs are ranked separately below.
 */
export function computeComparatorResults(
  state: ComparatorState,
  ds: CalculatorDataset,
): ComparatorResults {
  const { national, regional } = splitDatasetByScope(ds);
  const main = rankForState(state, national);
  if (state.nationalOnly) return { main, regional: null, dualAll: null };
  return {
    main,
    regional: rankForState(state, regional),
    dualAll: state.mode === "dual" ? rankForState(state, ds) : null,
  };
}
