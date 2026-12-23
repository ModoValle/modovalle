/**
 * Pure parser for the official Spanish CNMC electricity bill QR URL (QRE, 2.0TD),
 * specified in BOE-A-2022-16989.
 *
 * Privacy: runs 100% client-side; personal identifiers such as `cups` and raw
 * postal codes are immediately discarded and never returned.
 */
import type { UiTerritory } from "./comparator-state.js";
import type { Locale } from "./i18n.js";

export interface CnmcQrData {
  powerP1: number;
  powerP2: number;
  annualElecKwh: number;
  pctP1: number;
  pctP2: number;
  pctP3: number;
  consumptionSource: "annual" | "annualized";
  annualized: boolean;
  billingDays: number | null;
  territory: UiTerritory | null;
  territorySource: "cp" | null;
  hasSurplusEur: boolean;
  surplusEur: number | null;
}

export type CnmcQrErrorCode =
  | "empty"
  | "invalid_url"
  | "not_cnmc"
  | "gas_qr"
  | "not_qre"
  | "missing_power"
  | "missing_consumption"
  | "invalid_dates";

export type CnmcQrParseResult =
  { ok: true; data: CnmcQrData } | { ok: false; error: CnmcQrErrorCode };

const CNMC_HOST = "comparador.cnmc.gob.es";

function parseDecimal(raw: string | undefined): number | null {
  if (raw === undefined) return null;
  const trimmed = raw.trim().replace(",", ".");
  if (trimmed === "") return null;
  const n = Number(trimmed);
  return Number.isFinite(n) ? n : null;
}

function roundTo(n: number, decimals: number): number {
  const f = 10 ** decimals;
  return Math.round(n * f) / f;
}

/**
 * Parses YYYY-MM-DD, YYYY/MM/DD, or DD/MM/YYYY into a UTC midnight timestamp,
 * validating calendar existence (e.g. rejects 2026-02-31 or 0000-00-00).
 */
function parseDateUtcMs(raw: string | undefined): number | null {
  if (!raw) return null;
  const s = raw.trim();
  let y: number;
  let m: number;
  let d: number;

  const iso = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(s);
  const dmy = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/.exec(s);
  if (iso) {
    y = Number(iso[1]);
    m = Number(iso[2]);
    d = Number(iso[3]);
  } else if (dmy) {
    d = Number(dmy[1]);
    m = Number(dmy[2]);
    y = Number(dmy[3]);
  } else {
    return null;
  }

  if (y < 2000 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const ms = Date.UTC(y, m - 1, d);
  const check = new Date(ms);
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== m - 1 || check.getUTCDate() !== d) {
    return null;
  }
  return ms;
}

/**
 * Maps a 5-digit Spanish postal code (01000-52999) to the comparator fiscal territory.
 * Returns null for missing or invalid postal codes.
 */
export function territoryFromPostalCode(raw: string | undefined): UiTerritory | null {
  if (!raw) return null;
  const cp = raw.trim();
  if (!/^\d{5}$/.test(cp)) return null;
  const prefix = Number(cp.slice(0, 2));
  if (prefix < 1 || prefix > 52) return null;
  if (prefix === 35 || prefix === 38) return "canarias";
  if (prefix === 51 || prefix === 52) return "ceuta_melilla";
  return "peninsula";
}

function splitPercentages(p1: number, p2: number, p3: number): [number, number, number] {
  const total = p1 + p2 + p3;
  if (total <= 0) return [30, 25, 45];
  const r1 = Math.round((p1 / total) * 100);
  const r2 = Math.round((p2 / total) * 100);
  const r3 = 100 - r1 - r2;
  if (r3 >= 0) return [r1, r2, r3];
  // Guard against rare 50.5 + 50.5 -> 51 + 51 = 102 rounding overflow.
  if (r1 >= r2) return [r1 + r3, r2, 0];
  return [r1, r2 + r3, 0];
}

function normalizeUrlInput(rawInput: string): URL | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;
  const candidate = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    return new URL(candidate);
  } catch {
    return null;
  }
}

export function parseCnmcQrUrl(rawInput: string): CnmcQrParseResult {
  if (!rawInput.trim()) return { ok: false, error: "empty" };
  const url = normalizeUrlInput(rawInput);
  if (!url) return { ok: false, error: "invalid_url" };

  if (url.hostname.toLowerCase() !== CNMC_HOST) {
    return { ok: false, error: "not_cnmc" };
  }

  const pathLower = url.pathname.toLowerCase();
  if (/\/qrg(?:\/|$)/.test(pathLower)) {
    return { ok: false, error: "gas_qr" };
  }
  if (!/\/qre(?:\/|$)/.test(pathLower)) {
    return { ok: false, error: "not_qre" };
  }

  // BOE-A-2022-16989: parameter keys are case-insensitive.
  // Intentionally ignore `cups` and other personal/billing identifiers.
  const params = new Map<string, string>();
  for (const [k, v] of url.searchParams.entries()) {
    const key = k.toLowerCase();
    if (key === "cups") continue;
    if (!params.has(key)) params.set(key, v);
  }

  // 1. Contracted power (pP1, pP2 in kW).
  const rawP1 = parseDecimal(params.get("pp1"));
  const rawP2 = parseDecimal(params.get("pp2"));
  const validP1 = rawP1 !== null && rawP1 > 0 && rawP1 <= 15 ? roundTo(rawP1, 3) : null;
  const validP2 = rawP2 !== null && rawP2 > 0 && rawP2 <= 15 ? roundTo(rawP2, 3) : null;
  if (validP1 === null && validP2 === null) {
    return { ok: false, error: "missing_power" };
  }
  const powerP1 = validP1 ?? validP2 ?? 4.6;
  const powerP2 = validP2 ?? validP1 ?? powerP1;

  // 2. Consumption: prefer annual (caP1/caP2/caP3); fall back to billing period (cfP1..3 + iniF/finF).
  const ca1 = parseDecimal(params.get("cap1"));
  const ca2 = parseDecimal(params.get("cap2"));
  const ca3 = parseDecimal(params.get("cap3"));
  const hasAnyCa = ca1 !== null || ca2 !== null || ca3 !== null;
  const caSum =
    (ca1 !== null && ca1 >= 0 ? ca1 : 0) +
    (ca2 !== null && ca2 >= 0 ? ca2 : 0) +
    (ca3 !== null && ca3 >= 0 ? ca3 : 0);

  let annualElecKwh: number;
  let pctP1: number;
  let pctP2: number;
  let pctP3: number;
  let consumptionSource: "annual" | "annualized";
  let billingDays: number | null = null;

  if (
    hasAnyCa &&
    caSum > 0 &&
    (ca1 === null || ca1 >= 0) &&
    (ca2 === null || ca2 >= 0) &&
    (ca3 === null || ca3 >= 0)
  ) {
    const v1 = ca1 ?? 0;
    const v2 = ca2 ?? 0;
    const v3 = ca3 ?? 0;
    [pctP1, pctP2, pctP3] = splitPercentages(v1, v2, v3);
    // BOE-A-2022-16989: for customers with less than a year of history, caPx holds
    // consumption accumulated since iniA only, so annualize short spans.
    const iniAMs = parseDateUtcMs(params.get("inia"));
    const finAMs = parseDateUtcMs(params.get("finf"));
    const spanDays =
      iniAMs !== null && finAMs !== null && finAMs >= iniAMs
        ? Math.round((finAMs - iniAMs) / 86_400_000) + 1
        : null;
    if (spanDays !== null && spanDays > 0 && spanDays < 350) {
      annualElecKwh = Math.min(50000, Math.max(1, Math.round((caSum * 365) / spanDays)));
      consumptionSource = "annualized";
      billingDays = spanDays;
    } else {
      annualElecKwh = Math.min(50000, Math.max(1, Math.round(caSum)));
      consumptionSource = "annual";
    }
  } else {
    const cf1 = parseDecimal(params.get("cfp1"));
    const cf2 = parseDecimal(params.get("cfp2"));
    const cf3 = parseDecimal(params.get("cfp3"));
    const hasAnyCf = cf1 !== null || cf2 !== null || cf3 !== null;
    const cfSum =
      (cf1 !== null && cf1 >= 0 ? cf1 : 0) +
      (cf2 !== null && cf2 >= 0 ? cf2 : 0) +
      (cf3 !== null && cf3 >= 0 ? cf3 : 0);

    if (
      !hasAnyCf ||
      cfSum <= 0 ||
      (cf1 !== null && cf1 < 0) ||
      (cf2 !== null && cf2 < 0) ||
      (cf3 !== null && cf3 < 0)
    ) {
      return { ok: false, error: "missing_consumption" };
    }

    const iniMs = parseDateUtcMs(params.get("inif"));
    const finMs = parseDateUtcMs(params.get("finf"));
    if (iniMs === null || finMs === null || finMs < iniMs) {
      return { ok: false, error: "invalid_dates" };
    }
    // BOE-A-2022-16989: iniF is exclusive and finF is inclusive.
    const diffDays = Math.round((finMs - iniMs) / 86_400_000);
    const days = diffDays === 0 ? 1 : diffDays;
    if (days <= 0 || days > 400) {
      return { ok: false, error: "invalid_dates" };
    }

    const v1 = cf1 ?? 0;
    const v2 = cf2 ?? 0;
    const v3 = cf3 ?? 0;
    annualElecKwh = Math.min(50000, Math.max(1, Math.round((cfSum * 365) / days)));
    [pctP1, pctP2, pctP3] = splitPercentages(v1, v2, v3);
    consumptionSource = "annualized";
    billingDays = days;
  }

  // 3. Territory from postal code (raw cp is never retained).
  const territory = territoryFromPostalCode(params.get("cp"));

  // 4. Surplus compensation: BOE-A-2022-16989 `exc` is in EUR (ex-tax), never kWh.
  const rawExc = parseDecimal(params.get("exc"));
  const hasSurplusEur = rawExc !== null && rawExc > 0;
  const surplusEur = hasSurplusEur ? roundTo(rawExc, 2) : null;

  return {
    ok: true,
    data: {
      powerP1,
      powerP2,
      annualElecKwh,
      pctP1,
      pctP2,
      pctP3,
      consumptionSource,
      annualized: consumptionSource === "annualized",
      billingDays,
      territory,
      territorySource: territory ? "cp" : null,
      hasSurplusEur,
      surplusEur,
    },
  };
}

export function formatCnmcQrError(code: CnmcQrErrorCode, locale: Locale): string {
  const es = locale === "es";
  switch (code) {
    case "empty":
      return es ? "Pega el enlace del QR de tu factura." : "Paste the CNMC QR link from your bill.";
    case "invalid_url":
      return es ? "El texto no parece un enlace válido." : "That does not look like a valid URL.";
    case "not_cnmc":
      return es
        ? "Este QR no es del comparador de la CNMC (comparador.cnmc.gob.es)."
        : "This QR is not from the CNMC comparator (comparador.cnmc.gob.es).";
    case "gas_qr":
      return es
        ? "Este QR es de una factura de gas (QRG). El lector solo admite facturas de luz 2.0TD (QRE)."
        : "This is a gas bill QR (QRG). The reader only supports 2.0TD electricity bills (QRE).";
    case "not_qre":
      return es
        ? "El enlace de la CNMC no corresponde a un QR de factura eléctrica (QRE)."
        : "This CNMC link is not an electricity bill QR (QRE).";
    case "missing_power":
      return es
        ? "El QR no incluye una potencia contratada doméstica válida (hasta 15 kW)."
        : "The QR does not include a valid domestic contracted power (up to 15 kW).";
    case "missing_consumption":
      return es
        ? "El QR no incluye datos de consumo anual ni de periodo facturado."
        : "The QR does not include annual or billing-period consumption.";
    case "invalid_dates":
      return es
        ? "El QR solo tiene consumo del periodo facturado, pero las fechas no son válidas para anualizarlo."
        : "The QR only includes billing-period usage, but the dates are invalid to annualize it.";
  }
}
