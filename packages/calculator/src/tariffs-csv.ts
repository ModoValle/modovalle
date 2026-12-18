// Converts the research CSV into tariffs/<retailer_id>/<tariff_id>.json,
// validated against the tariff schema. retailer-level columns (sells_gas) are reported, not stored.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { cleanNote, dedupeReasons, isNoPeriodReason } from "./notes-clean.js";
import { Tariff } from "./schema/tariff.js";
import { CURRENT_TAX_RATES_VERSION, getTaxRates } from "./schema/tax-rates.js";

export type Row = Record<string, string>;

/** The stable column set of research/tariffs-raw.csv (see tariffs-raw.columns.md). */
export const EXPECTED_COLUMNS = [
  "retailer_id",
  "retailer_name",
  "sells_gas",
  "sells_gas_evidence_url",
  "tariff_name",
  "tariff_url",
  "tariff_type",
  "pack",
  "pack_base_tariff",
  "energy_periods",
  "energy_price_single",
  "energy_price_p1",
  "energy_price_p2",
  "energy_price_p3",
  "energy_price_unit",
  "energy_price_notes",
  "power_price_p1",
  "power_price_p2",
  "power_price_unit",
  "taxes_included",
  "fixed_fee",
  "fixed_fee_unit",
  "margin",
  "lock_in",
  "lock_in_penalty",
  "surplus_offered",
  "surplus_price",
  "surplus_price_type",
  "surplus_cap",
  "surplus_availability",
  "virtual_battery",
  "virtual_battery_name",
  "virtual_battery_cost",
  "virtual_battery_expiry",
  "virtual_battery_conditions",
  "virtual_battery_availability",
  "extras",
  "valid_from",
  "valid_until",
  "validity_text",
  "evidence_url",
  "field_evidence",
  "checked_at",
  "tls_note",
  "unusual",
  "unusual_reason",
  "notes",
] as const;

/** Optional columns: accepted when present, not required. */
export const OPTIONAL_COLUMNS = ["status", "power_price_period"] as const;

/** Columns that belong to the retailer file, not the tariff. */
export const RETAILER_LEVEL_COLUMNS = ["retailer_name", "sells_gas", "sells_gas_evidence_url"];

/** Minimal RFC 4180 CSV parser (quotes, escaped quotes, CRLF, commas or semicolons). */
export function parseCsv(text: string): { header: string[]; rows: Row[] } {
  const src = text.replace(/^\uFEFF/, "");
  const nl = src.indexOf("\n");
  const firstLine = nl === -1 ? src : src.slice(0, nl);
  const delim =
    (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ";" : ",";
  const records: string[][] = [];
  let field = "";
  let record: string[] = [];
  let inQuotes = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (inQuotes) {
      if (c === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else inQuotes = false;
      } else field += c;
    } else if (c === '"') inQuotes = true;
    else if (c === delim) {
      record.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      record.push(field);
      field = "";
      if (record.some((f) => f.trim() !== "")) records.push(record);
      record = [];
    } else field += c;
  }
  record.push(field);
  if (record.some((f) => f.trim() !== "")) records.push(record);
  const header = (records.shift() ?? []).map((h) => h.trim());
  const rows = records.map((r) =>
    Object.fromEntries(header.map((h, i) => [h, (r[i] ?? "").trim()])),
  );
  return { header, rows };
}

export function slugify(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

const isNotPublished = (v: string) => v.toLowerCase() === "not_published";

/** Value or null; empty and not_published become null. */
function val(row: Row, col: string): string | null {
  const v = (row[col] ?? "").trim();
  if (v === "" || isNotPublished(v)) return null;
  return v;
}

function urlOrNull(v: string | null): string | null {
  return v && /^https?:\/\//.test(v) ? v : null;
}

function parseBool(v: string | null): boolean | null {
  if (v === null) return null;
  const t = v.toLowerCase();
  if (["true", "yes", "si", "sí"].includes(t)) return true;
  if (["false", "no"].includes(t)) return false;
  return null;
}

interface NumParse {
  value: number | null;
  note: "from_price" | "range" | "other" | null;
  zero: boolean;
}

/** Parses a published number. "desde"/ranges are not prices; 0 is treated as unknown. */
export function parseNumber(text: string | null): NumParse {
  if (text === null) return { value: null, note: null, zero: false };
  const t = text.trim();
  if (/\b(desde|a partir de|from)\b/i.test(t))
    return { value: null, note: "from_price", zero: false };
  if (/\d\s*[-–—]\s*\d/.test(t) || /\bentre\b.*\by\b/i.test(t)) {
    return { value: null, note: "range", zero: false };
  }
  const m = t.replace(/\s/g, "").match(/-?\d+(?:[.,]\d+)?/);
  if (!m) return { value: null, note: "other", zero: false };
  let num = m[0];
  if (num.includes(",") && num.includes(".")) num = num.replace(/\./g, "").replace(",", ".");
  else num = num.replace(",", ".");
  const value = Number(num);
  if (!Number.isFinite(value) || value < 0) return { value: null, note: "other", zero: false };
  if (value === 0) return { value: null, note: null, zero: true };
  return { value, note: null, zero: false };
}

function round(n: number): number {
  return Math.round(n * 1e6) / 1e6;
}

function feeUnit(u: string | null): "eur_day" | "eur_month" | "eur_year" | "unknown" {
  const t = (u ?? "").toLowerCase();
  if (/day|d[ií]a/.test(t)) return "eur_day";
  if (/month|mes/.test(t)) return "eur_month";
  if (/year|a[ñn]o/.test(t)) return "eur_year";
  return "unknown";
}

/** True when the tariff name already says it is the pack, e.g. "Plan Ahora (Luz + Gas)". */
export function nameMentionsPack(name: string, pack: string): boolean {
  const n = slugify(name);
  const has = (...words: string[]) => words.some((w) => new RegExp(`(^|-)${w}(-|$)`).test(n));
  if (pack === "electricity_gas") return has("gas");
  if (pack === "electricity_ev") return has("ev", "coche", "vehiculo", "electric");
  if (pack === "electricity_service")
    return has("servicio", "servicios", "service", "mantenimiento");
  return has(slugify(pack));
}

type PowerUnitValue =
  "eur_kw_day" | "eur_kw_month" | "eur_kw_year" | "eur_kw_no_period" | "unknown" | null;

/** Published in cents, e.g. "c.EUR/kWh", "c€/kWh", "c.EUR/kW". */
export function isCentsUnit(u: string | null): boolean {
  return /^\s*(c\.?\s*(eur|€)|c[eé]nt(imos?)?\b|cents?\b)/i.test(u ?? "");
}

/** Removes a leading cents marker so the rest of the unit can be recognised. */
function stripCents(u: string): string {
  return isCentsUnit(u)
    ? u.replace(/^\s*(c\.?\s*(?=eur|€)|c[eé]nt(imos?)?\s*(de\s*)?|cents?\s*)/i, "")
    : u;
}

/**
 * Power unit as published. A period word preceded by a number other than 1 (e.g. "30 days")
 * is not a per-day unit. A published unit outside the known ones is "unknown".
 */
function powerUnit(u: string | null): PowerUnitValue {
  const raw = (u ?? "").trim();
  if (!raw) return null;
  const t = stripCents(raw).toLowerCase();
  if (/(^|[^0-9])(?!1\s*(days?|d[ií]as?)\b)\d+\s*(days|d[ií]as)\b/.test(t)) return "unknown";
  if (/day|d[ií]a/.test(t)) return "eur_kw_day";
  if (/month|\bmes\b/.test(t)) return "eur_kw_month";
  if (/year|a[ñn]o/.test(t)) return "eur_kw_year";
  // "EUR/kW (no time unit published)": never assume the period.
  if (/no time unit/.test(t) || /^\s*(eur|€)\s*\/\s*kw\s*$/i.test(t)) return "eur_kw_no_period";
  return "unknown";
}

type EnergyUnitValue = "eur_kwh" | "unknown" | null;

/** Energy unit as published; "unknown" for a published unit that is not EUR/kWh (never converted). */
function energyUnit(u: string | null): EnergyUnitValue {
  const raw = (u ?? "").trim();
  if (!raw) return null;
  const t = stripCents(raw).toLowerCase().replace(/\s/g, "");
  if (/^(eur|€|euros?)\/(kwh|mwh)$/.test(t)) return "eur_kwh";
  return "unknown";
}

function parseAvailability(v: string | null): {
  mode: "included" | "addon" | "only_certain_tariffs";
  cost_text: string | null;
  tariffs: string[] | null;
} | null {
  if (v === null) return null;
  const t = v.trim();
  if (t === "included") return { mode: "included", cost_text: null, tariffs: null };
  if (t.startsWith("addon")) {
    const cost = t.slice("addon".length).replace(/^:/, "").trim();
    return { mode: "addon", cost_text: cost || null, tariffs: null };
  }
  if (t.startsWith("only_certain_tariffs")) {
    const names = t
      .slice("only_certain_tariffs".length)
      .replace(/^:/, "")
      .split(/[,|]/)
      .map((s) => s.trim())
      .filter(Boolean);
    return { mode: "only_certain_tariffs", cost_text: null, tariffs: names };
  }
  return null;
}

export interface ParsedExtra {
  name: string;
  kind: "discount" | "service" | "ev" | "bundle" | "other" | null;
  mode: "included" | "optional_addon" | "restricted_to_tariffs" | "conditional";
  cost: {
    amount: number | null;
    unit: "eur_day" | "eur_month" | "eur_year" | "eur_once" | "unknown";
    includes_taxes: boolean | null;
    text: string | null;
  } | null;
  restricted_to_tariffs: string[] | null;
  condition: string | null;
  evidence: null;
}

/** extras: ';'-separated items 'kind:name|availability|cost'. */
export function parseExtras(text: string | null, warnings: string[]): ParsedExtra[] {
  if (text === null || text.toLowerCase() === "none") return [];
  const out: ParsedExtra[] = [];
  for (const item of text
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean)) {
    const parts = item.split("|").map((s) => s.trim());
    const head = parts[0] ?? "";
    const ci = head.indexOf(":");
    const kindRaw = ci === -1 ? "" : head.slice(0, ci).trim().toLowerCase();
    const name = ci === -1 ? head : head.slice(ci + 1).trim();
    const kind = ["discount", "service", "ev", "bundle", "other"].includes(kindRaw)
      ? (kindRaw as ParsedExtra["kind"])
      : "other";
    if (kind === "other" && kindRaw !== "other") warnings.push(`extras: unknown kind "${kindRaw}"`);
    const avail = parts[1] ?? "";
    const costText = parts[2] ?? "";
    let mode: ParsedExtra["mode"];
    let restricted: string[] | null = null;
    let condition: string | null = null;
    if (avail === "included" || avail === "") mode = "included";
    else if (avail === "addon" || avail.startsWith("addon:")) mode = "optional_addon";
    else if (avail.startsWith("only_certain_tariffs")) {
      mode = "restricted_to_tariffs";
      restricted = avail
        .slice("only_certain_tariffs".length)
        .replace(/^:/, "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      if (restricted.length === 0) restricted = null;
    } else if (avail.startsWith("conditional")) {
      mode = "conditional";
      // Verbatim condition text as written after "conditional:".
      condition = avail.slice("conditional".length).replace(/^:/, "").trim() || avail;
    } else {
      mode = "conditional";
      condition = avail;
      warnings.push(`extras: unknown availability "${avail}"`);
    }
    let cost: ParsedExtra["cost"] = null;
    if (costText && !/^free$/i.test(costText)) {
      const n = parseNumber(isNotPublished(costText) ? null : costText);
      cost = { amount: n.value, unit: feeUnit(costText), includes_taxes: null, text: costText };
    }
    if (avail.startsWith("addon:") && !cost) {
      const c = avail.slice("addon:".length).trim();
      if (c) {
        const n = parseNumber(isNotPublished(c) ? null : c);
        cost = { amount: n.value, unit: feeUnit(c), includes_taxes: null, text: c };
      }
    }
    out.push({
      name,
      kind,
      mode,
      cost,
      restricted_to_tariffs: restricted,
      condition,
      evidence: null,
    });
  }
  return out;
}

function parseVbCost(text: string | null): {
  amount: number | null;
  unit: "eur_month" | "eur_year" | "eur_once" | "unknown";
  text: string | null;
} | null {
  if (text === null) return null;
  if (/^free$/i.test(text)) return { amount: null, unit: "unknown", text };
  const n = parseNumber(text);
  const u = feeUnit(text);
  return {
    amount: n.value,
    unit:
      u === "eur_month" || u === "eur_year"
        ? u
        : /once|alta|signup/.test(text)
          ? "eur_once"
          : "unknown",
    text,
  };
}

export interface RowResult {
  line: number;
  retailer_id: string | null;
  tariff_id: string | null;
  ok: boolean;
  /** true when the row is intentionally not a tariff (no tariff published). */
  skipped?: boolean;
  errors: string[];
  warnings: string[];
  output?: unknown;
}

export function convertRow(row: Row, line: number): RowResult {
  const warnings: string[] = [];
  const notPublished = new Set<string>();
  const priceNotes: {
    field: string;
    kind: "from_price" | "range" | "formula" | "bands" | "other";
    text: string;
    source_url: string | null;
  }[] = [];
  const np = (col: string, pointer: string) => {
    if (isNotPublished((row[col] ?? "").trim())) notPublished.add(pointer);
  };
  const zeroNotes: { field: string; text: string }[] = [];

  const evidenceUrl = urlOrNull(val(row, "evidence_url"));
  const checkedAt = val(row, "checked_at");

  const num = (col: string, pointer: string): number | null => {
    np(col, pointer);
    const rawText = val(row, col);
    const p = parseNumber(rawText);
    if (p.note && rawText) {
      priceNotes.push({ field: pointer, kind: p.note, text: rawText, source_url: evidenceUrl });
      warnings.push(`${pointer}: "${rawText}" is not a price (${p.note})`);
    }
    if (p.zero) {
      warnings.push(`${pointer}: published 0 treated as unknown (null)`);
      zeroNotes.push({ field: pointer, text: "published as 0" });
    }
    return p.value;
  };

  const retailerId = val(row, "retailer_id");
  const name = val(row, "tariff_name");
  const pack = (row["pack"] ?? "").trim().toLowerCase();
  const isPack = pack !== "" && pack !== "none";
  const unnamed = name === null && isNotPublished((row["tariff_name"] ?? "").trim());
  np("tariff_name", "/name");
  const tariffDataColumns = [
    "tariff_type",
    "energy_periods",
    "energy_price_single",
    "energy_price_p1",
    "energy_price_p2",
    "energy_price_p3",
    "energy_price_unit",
    "energy_price_notes",
    "power_price_p1",
    "power_price_p2",
    "power_price_unit",
    "taxes_included",
    "fixed_fee",
    "margin",
    "lock_in",
    "surplus_offered",
    "surplus_price",
    "virtual_battery",
    "extras",
  ];
  const hasTariffData = tariffDataColumns.some((c) => {
    const v = (row[c] ?? "").trim().toLowerCase();
    return v !== "" && v !== "not_published" && v !== "none";
  });
  // An unnamed row with no published tariff data records that the retailer publishes no
  // household tariff; an unnamed row with published data becomes a tariff with name null.
  if (unnamed && !hasTariffData) {
    return {
      line,
      retailer_id: retailerId,
      tariff_id: null,
      ok: false,
      skipped: true,
      errors: [],
      warnings: [
        "tariff_name is not_published: the row records that the retailer publishes no household tariff; no tariff file",
      ],
    };
  }
  // Unnamed tariffs with data get the deterministic id "unnamed"; a numeric suffix is added
  // on collision within the retailer (see convertCsv).
  let tariffId = name ? slugify(name) : unnamed ? "unnamed" : null;
  if (tariffId && isPack && !nameMentionsPack(name ?? "", pack)) {
    tariffId = `${tariffId}-${slugify(pack)}`;
  }

  // Pricing type
  const typeRaw = (row["tariff_type"] ?? "").trim().toLowerCase();
  np("tariff_type", "/pricing_type");
  let pricingType = ["fixed", "time_of_use", "indexed", "flat_fee"].includes(typeRaw)
    ? typeRaw
    : null;
  if (typeRaw && pricingType === null && !isNotPublished(typeRaw)) {
    warnings.push(`tariff_type not recognised: "${typeRaw}"`);
  }

  // Energy periods
  const periodsRaw = (row["energy_periods"] ?? "").trim();
  np("energy_periods", "/energy_periods");
  const periodsMap: Record<string, "single" | "p1p2p3" | "own_bands" | "hourly"> = {
    single: "single",
    P1P2P3: "p1p2p3",
    own_bands: "own_bands",
    hourly: "hourly",
  };
  const energyPeriods = periodsMap[periodsRaw] ?? null;
  if (periodsRaw && !energyPeriods && !isNotPublished(periodsRaw)) {
    warnings.push(`energy_periods not recognised: "${periodsRaw}"`);
  }

  np("energy_price_unit", "/energy_price_unit");
  const unitRaw = val(row, "energy_price_unit");
  const energyPriceUnit = energyUnit(unitRaw);
  const energyCents = unitRaw !== null && isCentsUnit(unitRaw);
  let factor = 1;
  if (unitRaw && /mwh/i.test(unitRaw)) factor = 0.001;
  else if (energyCents && energyPriceUnit === "eur_kwh") factor = 0.01;
  if (energyPriceUnit === "unknown") {
    warnings.push(
      `energy_price_unit "${unitRaw}" is not EUR/kWh; stored as unknown, values not converted`,
    );
  }
  if (factor === 0.01) warnings.push("energy prices converted from cents to EUR");
  const scale = (v: number | null) => (v === null ? null : factor === 1 ? v : round(v * factor));
  if (factor === 0.001) warnings.push("energy prices converted from EUR/MWh to EUR/kWh");

  let p1: number | null;
  let p2: number | null;
  let p3: number | null;
  if (energyPeriods === "single") {
    p1 = scale(num("energy_price_single", "/energy_price_eur_kwh/p1"));
    p2 = null;
    p3 = null;
  } else {
    p1 = scale(num("energy_price_p1", "/energy_price_eur_kwh/p1"));
    p2 = scale(num("energy_price_p2", "/energy_price_eur_kwh/p2"));
    p3 = scale(num("energy_price_p3", "/energy_price_eur_kwh/p3"));
    if (p1 === null && energyPeriods === null) {
      p1 = scale(num("energy_price_single", "/energy_price_eur_kwh/p1"));
    }
  }

  if (factor === 0.01) {
    priceNotes.push({
      field: "/energy_price_eur_kwh",
      kind: "other",
      text:
        'Energy prices published in cents ("' +
        unitRaw +
        '"); divided by 100 and stored in EUR/kWh.',
      source_url: evidenceUrl,
    });
  }
  if (energyPriceUnit === "unknown") {
    priceNotes.push({
      field: "/energy_price_unit",
      kind: "other",
      text:
        'Energy price unit as published: "' +
        unitRaw +
        '"; stored as unknown, values not converted.',
      source_url: evidenceUrl,
    });
  }

  const notesText = val(row, "energy_price_notes");
  if (notesText) {
    const kind =
      energyPeriods === "own_bands" ? "bands" : pricingType === "indexed" ? "formula" : "other";
    priceNotes.push({
      field: "/energy_price_eur_kwh",
      kind,
      text: notesText,
      source_url: evidenceUrl,
    });
  }

  // Power
  const passThrough = ["power_price_p1", "power_price_p2"].some(
    (c) => (row[c] ?? "").trim().toLowerCase() === "regulated_passthrough",
  );
  let pw1: number | null;
  let pw2: number | null;
  if (passThrough) {
    // Power billed at the regulated price: passed through at cost, prices are null.
    pw1 = null;
    pw2 = null;
  } else {
    pw1 = num("power_price_p1", "/power_price/p1");
    pw2 = num("power_price_p2", "/power_price/p2");
  }
  np("power_price_unit", "/power_price/unit");
  const pwUnitRaw = val(row, "power_price_unit");
  const powerCents = pwUnitRaw !== null && isCentsUnit(pwUnitRaw);
  let pwUnit: PowerUnitValue = powerUnit(pwUnitRaw);
  if (powerCents) {
    const d = (v: number | null) => (v === null ? null : round(v / 100));
    pw1 = d(pw1);
    pw2 = d(pw2);
    warnings.push("power prices converted from cents to EUR");
    priceNotes.push({
      field: "/power_price",
      kind: "other",
      text:
        'Power prices published in cents ("' + pwUnitRaw + '"); divided by 100 and stored in EUR.',
      source_url: evidenceUrl,
    });
  }
  // Optional power_price_period column (day/month/year/not_published), never assumed.
  const periodRaw = (row["power_price_period"] ?? "").trim().toLowerCase();
  const periodUnit = { day: "eur_kw_day", month: "eur_kw_month", year: "eur_kw_year" }[
    periodRaw
  ] as "eur_kw_day" | "eur_kw_month" | "eur_kw_year" | undefined;
  if (periodUnit) {
    if (pwUnit && pwUnit !== "eur_kw_no_period" && pwUnit !== periodUnit) {
      warnings.push(
        "power_price_unit " +
          (row["power_price_unit"] ?? "") +
          " disagrees with power_price_period " +
          periodRaw,
      );
    }
    pwUnit = periodUnit;
  } else if (isNotPublished(periodRaw) && (pwUnit === null || pwUnit === "eur_kw_no_period")) {
    const unitRaw = (val(row, "power_price_unit") ?? "").toLowerCase().replace(/\s/g, "");
    const bareKw = /^(eur|€)\/kw$/.test(unitRaw);
    if (bareKw || pwUnit === "eur_kw_no_period") pwUnit = "eur_kw_no_period";
  } else if (periodRaw && !isNotPublished(periodRaw)) {
    warnings.push('power_price_period not recognised: "' + periodRaw + '"');
  }
  if (pwUnit === "unknown") {
    warnings.push(
      'power_price_unit "' + pwUnitRaw + '" is not a known power unit; stored as unknown',
    );
    priceNotes.push({
      field: "/power_price/unit",
      kind: "other",
      text:
        'Power price unit as published: "' +
        pwUnitRaw +
        '"; stored as unknown, values not converted.',
      source_url: evidenceUrl,
    });
  }

  // Taxes
  const taxRaw = (row["taxes_included"] ?? "").trim().toLowerCase();
  np("taxes_included", "/taxes/prices_include_taxes");
  let pricesIncludeTaxes: boolean | "both" | "selectable" | null = null;
  if (taxRaw === "true") pricesIncludeTaxes = true;
  else if (taxRaw === "false") pricesIncludeTaxes = false;
  else if (taxRaw === "both") pricesIncludeTaxes = "both";
  else if (taxRaw === "selectable") pricesIncludeTaxes = "selectable";
  else if (taxRaw && !isNotPublished(taxRaw))
    warnings.push(`taxes_included not recognised: "${taxRaw}"`);
  const publishedExTax = pricesIncludeTaxes === false || pricesIncludeTaxes === "both";

  const energyBlock = { p1, p2, p3 };
  const hasPowerPrice = pw1 !== null || pw2 !== null;
  // Without a published power price there is no power price to flag, and the schema requires
  // eur_kw_no_period to be flagged unusual; the unit is stored as null instead.
  if (pwUnit === "eur_kw_no_period" && !hasPowerPrice) pwUnit = null;
  const powerBlock = { unit: pwUnit, p1: pw1, p2: pw2 };
  let exTax: unknown = null;
  let derived = false;
  let ratesVersion: string | null = null;
  if (publishedExTax) {
    exTax = { energy_price_eur_kwh: energyBlock, power_price: powerBlock };
  } else if (pricesIncludeTaxes === true) {
    const rates = getTaxRates(null);
    if (rates) {
      const div = (1 + rates.electricity_tax) * (1 + rates.vat);
      const d = (v: number | null) => (v === null ? null : round(v / div));
      exTax = {
        energy_price_eur_kwh: { p1: d(p1), p2: d(p2), p3: d(p3) },
        power_price: { unit: pwUnit, p1: d(pw1), p2: d(pw2) },
      };
      derived = true;
      ratesVersion = CURRENT_TAX_RATES_VERSION;
    } else warnings.push("no tax rates for derivation");
  }

  // Fees
  const fees: unknown[] = [];
  const feeRaw = (row["fixed_fee"] ?? "").trim();
  np("fixed_fee", "/fees");
  let flatFee: unknown = null;
  if (pricingType === "flat_fee") {
    const feeText = val(row, "fixed_fee");
    flatFee = {
      monthly_fee: parseNumber(feeText).value,
      includes_taxes: publishedExTax ? false : pricesIncludeTaxes === true ? true : null,
      included: feeText && parseNumber(feeText).value === null ? `fixed_fee: ${feeText}` : null,
    };
  } else if (feeRaw && feeRaw.toLowerCase() !== "none" && !isNotPublished(feeRaw)) {
    fees.push({
      name: "fixed fee",
      kind: pricingType === "indexed" ? "management_fee" : "service_fee",
      amount: parseNumber(feeRaw).value,
      // A fee unit that is not published, empty or not recognised is "unknown".
      unit: feeUnit(val(row, "fixed_fee_unit")),
      includes_taxes: publishedExTax ? false : pricesIncludeTaxes === true ? true : null,
      optional: null,
      condition: null,
    });
  }

  // Indexed
  const marginRaw = val(row, "margin");
  np("margin", "/indexed/margin_eur_kwh");
  let indexed: unknown = null;
  if (pricingType === "indexed") {
    // Only a plain "<number> EUR/kWh" (or EUR/MWh) margin becomes margin_eur_kwh. A margin quoted
    // with several amounts or other units (e.g. EUR/day) stays as text in formula_text.
    const amounts = [...(marginRaw ?? "").matchAll(/\d+(?:[.,]\d+)?/g)];
    const perKwh = [
      ...(marginRaw ?? "").matchAll(/(\d+(?:[.,]\d+)?)\s*(?:EUR|€|euros?)\s*\/\s*(kWh|MWh)\b/gi),
    ];
    const marginKwh =
      amounts.length === 1 && perKwh.length === 1
        ? round(
            Number(perKwh[0]![1]!.replace(",", ".")) /
              (perKwh[0]![2]!.toLowerCase() === "mwh" ? 1000 : 1),
          )
        : null;
    // An explicit published margin of 0 is stored as the number 0; its literal quote stays in notes.
    const marginZero = marginRaw !== null && /^0+(?:[.,]0+)?$/.test(marginRaw.trim());
    const text = [marginRaw && !marginZero ? `margin: ${marginRaw}` : null, notesText]
      .filter(Boolean)
      .join(" | ");
    const idxText = (text + " " + (name ?? "")).toUpperCase();
    indexed = {
      index: idxText.includes("PVPC")
        ? "PVPC"
        : idxText.includes("OMIE")
          ? "OMIE"
          : text
            ? "other"
            : null,
      margin_eur_kwh: marginZero ? 0 : marginKwh,
      formula_text: text || null,
    };
    if (marginRaw && marginKwh === null && !marginZero) {
      warnings.push(`margin "${marginRaw}" is not per kWh; kept in formula_text`);
    }
  }

  // Lock-in
  const lockRaw = (row["lock_in"] ?? "").trim().toLowerCase();
  np("lock_in", "/lock_in/permanence");
  let permanence: boolean | null = null;
  let duration: number | null = null;
  if (lockRaw === "none" || lockRaw === "no") permanence = false;
  else {
    const m = lockRaw.match(/(\d+)\s*month/);
    if (m) {
      permanence = true;
      duration = Number(m[1]);
    } else if (lockRaw && !isNotPublished(lockRaw))
      warnings.push(`lock_in not recognised: "${lockRaw}"`);
  }
  const penRaw = val(row, "lock_in_penalty");
  np("lock_in_penalty", "/lock_in/exit_penalty");
  const exitPenalty = penRaw
    ? {
        amount: /^[\d.,]+\s*(€|eur)?$/i.test(penRaw) ? parseNumber(penRaw).value : null,
        formula: /^[\d.,]+\s*(€|eur)?$/i.test(penRaw) ? null : penRaw,
        source_url: evidenceUrl,
      }
    : null;
  // Surplus
  const offeredRaw = (row["surplus_offered"] ?? "").trim().toLowerCase();
  np("surplus_offered", "/surplus_compensation/offered");
  const offered = offeredRaw === "yes" ? true : offeredRaw === "no" ? false : null;
  const spRaw = val(row, "surplus_price");
  np("surplus_price", "/surplus_compensation/price");
  const spTypeRaw = (row["surplus_price_type"] ?? "").trim().toLowerCase();
  const indexedSurplus = /^indexed/i.test(spRaw ?? "") || spTypeRaw === "indexed";
  const spValue = indexedSurplus ? null : parseNumber(spRaw).value;
  let surplusType: "fixed" | "indexed" | "none" | "not_published";
  if (offered === false) surplusType = "none";
  else if (indexedSurplus) surplusType = "indexed";
  else if (spValue !== null) surplusType = "fixed";
  else if (offered === true)
    surplusType = isNotPublished((row["surplus_price"] ?? "").trim()) ? "not_published" : "fixed";
  else surplusType = "not_published";
  if (indexedSurplus && spRaw) {
    priceNotes.push({
      field: "/surplus_compensation/price",
      kind: "formula",
      text: spRaw,
      source_url: evidenceUrl,
    });
  }
  const capRaw = val(row, "surplus_cap");
  np("surplus_cap", "/surplus_compensation/cap");
  let cap: "energy_term" | "bill" | "other" | null = null;
  let capText: string | null = null;
  if (capRaw) {
    if (capRaw === "energy_term") cap = "energy_term";
    else if (capRaw === "bill") cap = "bill";
    else {
      cap = "other";
      capText = capRaw.replace(/^other:/, "");
    }
  }
  np("surplus_availability", "/surplus_compensation/availability");

  // Virtual battery
  const vbRaw = (row["virtual_battery"] ?? "").trim().toLowerCase();
  np("virtual_battery", "/surplus_compensation/virtual_battery/offered");
  np("virtual_battery_cost", "/surplus_compensation/virtual_battery/cost");
  np("virtual_battery_expiry", "/surplus_compensation/virtual_battery/expiry");
  np("virtual_battery_conditions", "/surplus_compensation/virtual_battery/conditions");
  np("virtual_battery_availability", "/surplus_compensation/virtual_battery/availability");

  // Extras
  const extrasRaw = val(row, "extras");
  np("extras", "/extras");
  const extras = parseExtras(extrasRaw, warnings);

  // Bundle
  let bundle: unknown = null;
  if (isPack) {
    const kind = ["electricity_gas", "electricity_service", "electricity_ev", "other"].includes(
      pack,
    )
      ? pack
      : "other";
    bundle = { kind, base_tariff_name: val(row, "pack_base_tariff"), price_note: null };
  }

  // Validity
  np("valid_from", "/valid_from");
  np("valid_until", "/valid_to");
  const date = (v: string | null) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);

  // Introductory offer: a discount extra whose name states a percentage and a limited duration.
  let introOffer: unknown = null;
  for (const x of extras) {
    if (x.kind !== "discount") continue;
    const pct = x.name.match(/(\d+(?:[.,]\d+)?)\s*%/);
    const dur = x.name.match(/(\d+)\s*(months?|meses|years?|años?|anos?)/i);
    if (!pct || !dur) continue;
    const n = Number(dur[1]);
    const months = /year|año|ano/i.test(dur[2]!) ? n * 12 : n;
    introOffer = {
      months,
      discount_percent: Number(pct[1]!.replace(",", ".")),
      energy_price_eur_kwh: null,
      applies_to: /energy|energ|consumo/i.test(x.name) ? "energy" : null,
      conditions: x.condition,
    };
    break;
  }

  // Extras whose cost text is the CSV token not_published: neutral text instead.
  for (const x of extras) {
    if (x.cost && x.cost.text) {
      x.cost.text = x.cost.text.replace(/\bnot_published\b/g, "not published");
    }
  }

  // Conditional extras whose condition is not published: neutral text instead of the CSV token.
  for (const x of extras) {
    if (x.mode === "conditional" && x.condition !== null && isNotPublished(x.condition.trim())) {
      x.condition = "Condition not published.";
    }
  }

  const conditions =
    [val(row, "validity_text"), val(row, "notes")].filter(Boolean).join(" | ") || null;

  // Published as "fixed" (meaning not indexed) but lists per-period energy prices: time_of_use.
  if (pricingType === "fixed" && energyPeriods === "p1p2p3") {
    pricingType = "time_of_use";
    priceNotes.push({
      field: "/pricing_type",
      kind: "other",
      text: 'Published as "fixed", meaning not indexed, but it lists per-period (P1/P2/P3) energy prices; stored as time_of_use.',
      source_url: evidenceUrl,
    });
  }

  // Published 0 stored as null, with a note on the field.
  for (const z of zeroNotes) {
    priceNotes.push({ field: z.field, kind: "other", text: z.text, source_url: evidenceUrl });
  }

  let unusual = parseBool(val(row, "unusual"));
  let unusualReason = unusual === true ? val(row, "unusual_reason") : null;
  // A source reason about a missing power period does not apply when no power price is published.
  if (unusualReason && !hasPowerPrice && pwUnit === "eur_kw_no_period") {
    const kept = unusualReason
      .split(";")
      .map((x) => x.trim())
      .filter((x) => x && !isNoPeriodReason(x));
    unusualReason = kept.length ? kept.join("; ") : null;
    if (!unusualReason && unusual === true && !val(row, "unusual_reason")) unusual = false;
  }
  if (pwUnit === "eur_kw_no_period" && hasPowerPrice) {
    const reason = "Power price published in EUR/kW without a time period";
    unusual = true;
    unusualReason =
      unusualReason && !unusualReason.includes(reason) ? `${unusualReason}; ${reason}` : reason;
  }

  const flagUnusual = (reason: string) => {
    unusual = true;
    unusualReason =
      unusualReason && !unusualReason.includes(reason) ? unusualReason + "; " + reason : reason;
  };
  if (pwUnit === "unknown") {
    flagUnusual(
      'Power price unit as published ("' +
        pwUnitRaw +
        '") is not a known power unit; stored as unknown',
    );
  }
  if (energyPriceUnit === "unknown") {
    flagUnusual(
      'Energy price unit as published ("' + unitRaw + '") is not EUR/kWh; stored as unknown',
    );
  }

  // Optional status column (active/unknown). Without it, or when empty, status is unknown.
  let status: "active" | "discontinued" | "unknown" = "unknown";
  const statusRaw = (row["status"] ?? "").trim().toLowerCase();
  if (statusRaw === "active" || statusRaw === "discontinued") status = statusRaw;
  else if (statusRaw && statusRaw !== "unknown" && !isNotPublished(statusRaw)) {
    warnings.push(`status not recognised: "${statusRaw}"; stored as unknown`);
  }

  // Evidence
  const evidence: {
    url: string | null;
    checked_at: string | null;
    quote: string | null;
    fields: string[];
  }[] = [];
  const mainFields = ["/energy_price_eur_kwh", "/power_price", "/taxes/prices_include_taxes"];
  if (evidenceUrl)
    evidence.push({ url: evidenceUrl, checked_at: checkedAt, quote: null, fields: mainFields });
  const fieldEv = val(row, "field_evidence");
  if (fieldEv) {
    const byUrl = new Map<string, string[]>();
    for (const pair of fieldEv
      .split(";")
      .map((s) => s.trim())
      .filter(Boolean)) {
      const eq = pair.indexOf("=");
      if (eq === -1) {
        warnings.push(`field_evidence entry without '=': "${pair}"`);
        continue;
      }
      const f = pair.slice(0, eq).trim();
      const u = urlOrNull(pair.slice(eq + 1).trim());
      if (!u) continue;
      const pointer = FIELD_POINTERS[f] ?? (f.startsWith("/") ? f : null);
      if (!pointer) {
        warnings.push(`field_evidence: unknown field "${f}"`);
        continue;
      }
      byUrl.set(u, [...(byUrl.get(u) ?? []), pointer]);
    }
    for (const [u, fields] of byUrl) {
      if (u === evidenceUrl && evidence[0]) evidence[0].fields.push(...fields);
      else evidence.push({ url: u, checked_at: checkedAt, quote: null, fields });
    }
  }
  const tls = val(row, "tls_note");
  if (tls && evidence[0]) evidence[0].quote = `tls_note: ${tls}`;

  const cleanedConditions = cleanNote(conditions);
  const cleanedNotes = priceNotes
    .map((n) => ({ ...n, text: cleanNote(n.text) }))
    .filter((n): n is typeof n & { text: string } => n.text !== null);
  if (indexed && typeof indexed === "object") {
    const idx = indexed as { formula_text: string | null };
    idx.formula_text = cleanNote(idx.formula_text);
  }
  const discountNote = "The page does not state whether the default prices include a discount.";
  let flagDiscount = false;
  if (cleanedConditions && cleanedConditions.includes(discountNote)) flagDiscount = true;
  const cleanedReason = dedupeReasons(cleanNote(unusualReason));
  if (flagDiscount) {
    unusual = true;
    unusualReason = dedupeReasons(
      cleanedReason && !cleanedReason.includes(discountNote)
        ? cleanedReason + "; " + discountNote
        : (cleanedReason ?? discountNote),
    );
  }

  const doc = {
    $schema:
      "https://raw.githubusercontent.com/ModoValle/data/main/schemas/electricity-tariff.schema.json",
    retailer_id: retailerId,
    tariff_id: tariffId,
    name,
    url: urlOrNull(val(row, "tariff_url")),
    segment: "households",
    access_tariff: "2.0TD",
    status,
    pricing_type: pricingType,
    energy_periods: energyPeriods,
    energy_price_eur_kwh: energyBlock,
    energy_price_unit: energyPriceUnit,
    power_price: powerBlock,
    power_pass_through: passThrough ? true : null,
    taxes: {
      prices_include_taxes: pricesIncludeTaxes,
      includes_vat: pricesIncludeTaxes === true ? true : publishedExTax ? false : null,
      includes_electricity_tax: pricesIncludeTaxes === true ? true : publishedExTax ? false : null,
      vat_rate_percent: null,
      electricity_tax_rate_percent: null,
      tax_territory: null,
      ex_tax: exTax,
      derived,
      rates_version: ratesVersion,
    },
    fees,
    flat_fee: flatFee,
    indexed,
    price_notes: cleanedNotes,
    intro_offer: introOffer,
    lock_in: { permanence, duration_months: duration, exit_penalty: exitPenalty },
    surplus_compensation: {
      offered,
      type: surplusType,
      price:
        spValue !== null
          ? {
              value: spValue,
              includes_taxes: publishedExTax ? false : pricesIncludeTaxes === true ? true : null,
            }
          : null,
      cap,
      cap_text: capText,
      availability: parseAvailability(val(row, "surplus_availability")),
      virtual_battery: {
        offered: vbRaw === "yes" ? true : vbRaw === "no" ? false : null,
        name: val(row, "virtual_battery_name"),
        cost: parseVbCost(val(row, "virtual_battery_cost")),
        expiry: val(row, "virtual_battery_expiry"),
        conditions: val(row, "virtual_battery_conditions"),
        availability: parseAvailability(val(row, "virtual_battery_availability")),
      },
      conditions: null,
      evidence_url: null,
    },
    extras,
    bundle,
    conditions: cleanedConditions,
    unusual,
    unusual_reason: flagDiscount ? unusualReason : cleanedReason,
    valid_from: date(val(row, "valid_from")),
    valid_to: date(val(row, "valid_until")),
    checked_at: checkedAt,
    not_published: [...notPublished].sort(),
    evidence,
  };

  const parsed = Tariff.safeParse(doc);
  const errors: string[] = [];
  if (!parsed.success) {
    for (const i of parsed.error.issues)
      errors.push(`${i.path.join(".") || "<root>"}: ${i.message}`);
  }
  return {
    line,
    retailer_id: retailerId,
    tariff_id: tariffId,
    ok: parsed.success,
    errors,
    warnings,
    output: parsed.success ? parsed.data : doc,
  };
}

/** CSV column -> JSON pointer, for field_evidence. */
export const FIELD_POINTERS: Record<string, string> = {
  tariff_url: "/url",
  tariff_type: "/pricing_type",
  energy_periods: "/energy_periods",
  energy_price_single: "/energy_price_eur_kwh/p1",
  energy_price_p1: "/energy_price_eur_kwh/p1",
  energy_price_p2: "/energy_price_eur_kwh/p2",
  energy_price_p3: "/energy_price_eur_kwh/p3",
  power_price_p1: "/power_price/p1",
  power_price_p2: "/power_price/p2",
  power_price_unit: "/power_price/unit",
  taxes_included: "/taxes/prices_include_taxes",
  fixed_fee: "/fees",
  margin: "/indexed/margin_eur_kwh",
  lock_in: "/lock_in/permanence",
  lock_in_penalty: "/lock_in/exit_penalty",
  surplus_offered: "/surplus_compensation/offered",
  surplus_price: "/surplus_compensation/price",
  surplus_cap: "/surplus_compensation/cap",
  virtual_battery: "/surplus_compensation/virtual_battery",
  virtual_battery_name: "/surplus_compensation/virtual_battery/name",
  virtual_battery_cost: "/surplus_compensation/virtual_battery/cost",
  virtual_battery_expiry: "/surplus_compensation/virtual_battery/expiry",
  virtual_battery_conditions: "/surplus_compensation/virtual_battery/conditions",
  virtual_battery_availability: "/surplus_compensation/virtual_battery/availability",
  surplus_price_type: "/surplus_compensation/type",
  surplus_availability: "/surplus_compensation/availability",
  pack: "/bundle",
  pack_base_tariff: "/bundle/base_tariff_name",
  status: "/status",
  energy_price_unit: "/energy_price_unit",
  unusual: "/unusual",
  unusual_reason: "/unusual_reason",
  energy_price_notes: "/price_notes",
  fixed_fee_unit: "/fees",
  tariff_name: "/name",
  validity_text: "/conditions",
  notes: "/conditions",
  extras: "/extras",
  valid_from: "/valid_from",
  valid_until: "/valid_to",
};

export function convertCsv(text: string): {
  header: string[];
  missing_columns: string[];
  unexpected_columns: string[];
  results: RowResult[];
  retailer_level: Record<string, Record<string, string>>;
} {
  const { header, rows } = parseCsv(text);
  const missing = EXPECTED_COLUMNS.filter((c) => !header.includes(c));
  const unexpected = header.filter(
    (h) =>
      !(EXPECTED_COLUMNS as readonly string[]).includes(h) &&
      !(OPTIONAL_COLUMNS as readonly string[]).includes(h),
  );
  const results = rows.map((r, i) => convertRow(r, i + 2));
  const seen = new Map<string, number>();
  results.forEach((r, i) => {
    if (!r.tariff_id) return;
    let key = `${r.retailer_id}/${r.tariff_id}`;
    if (seen.has(key)) {
      const pack = (rows[i]?.["pack"] ?? "").trim().toLowerCase();
      const alt = pack && pack !== "none" ? `${r.tariff_id}-${slugify(pack)}` : null;
      if (
        alt &&
        !results.some((o) => o !== r && o.retailer_id === r.retailer_id && o.tariff_id === alt)
      ) {
        r.tariff_id = alt;
        if (r.output && typeof r.output === "object") {
          (r.output as { tariff_id: string }).tariff_id = alt;
        }
        r.warnings.push(`tariff_id made unique with the pack suffix: ${alt}`);
        key = `${r.retailer_id}/${alt}`;
      }
    }
    // Unnamed tariffs: "unnamed", then "unnamed-2", "unnamed-3", ... in CSV order.
    if (seen.has(key) && r.tariff_id === "unnamed") {
      let n = 2;
      while (
        results.some(
          (o) => o !== r && o.retailer_id === r.retailer_id && o.tariff_id === `unnamed-${n}`,
        ) ||
        seen.has(`${r.retailer_id}/unnamed-${n}`)
      ) {
        n++;
      }
      const alt = `unnamed-${n}`;
      r.tariff_id = alt;
      if (r.output && typeof r.output === "object") {
        (r.output as { tariff_id: string }).tariff_id = alt;
      }
      r.warnings.push(`tariff_id made unique with a numeric suffix: ${alt}`);
      key = `${r.retailer_id}/${alt}`;
    }
    if (seen.has(key)) {
      r.ok = false;
      r.errors.push(`duplicate tariff_id within retailer (first at line ${seen.get(key)})`);
    } else seen.set(key, r.line);
  });
  const retailerLevel: Record<string, Record<string, string>> = {};
  for (const r of rows) {
    const id = r["retailer_id"] ?? "";
    if (!id) continue;
    retailerLevel[id] = Object.fromEntries(RETAILER_LEVEL_COLUMNS.map((c) => [c, r[c] ?? ""]));
  }
  return {
    header,
    missing_columns: missing,
    unexpected_columns: unexpected,
    results,
    retailer_level: retailerLevel,
  };
}

export function main() {
  const [input, outDir, ...rest] = process.argv.slice(2);
  if (!input || !outDir) {
    console.error(
      "usage: tsx scripts/tariffs-csv-to-json.ts <input.csv> <output-dir> [--report file]",
    );
    process.exit(2);
  }
  const { header, missing_columns, unexpected_columns, results, retailer_level } = convertCsv(
    readFileSync(input, "utf8"),
  );
  let written = 0;
  for (const r of results) {
    if (!r.ok || !r.retailer_id || !r.tariff_id) continue;
    const dir = join(outDir, r.retailer_id);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, `${r.tariff_id}.json`), JSON.stringify(r.output, null, 2) + "\n");
    written++;
  }
  const report = {
    input,
    columns: header,
    missing_columns,
    unexpected_columns,
    retailer_level_columns: RETAILER_LEVEL_COLUMNS,
    retailer_level,
    rows: results.length,
    converted: results.filter((r) => r.ok).length,
    skipped: results.filter((r) => r.skipped).length,
    failed: results.filter((r) => !r.ok && !r.skipped).length,
    written,
    failures: results
      .filter((r) => !r.ok && !r.skipped)

      .map(({ line, retailer_id, tariff_id, errors }) => ({
        line,
        retailer_id,
        tariff_id,
        errors,
      })),
    skipped_rows: results
      .filter((r) => r.skipped)
      .map(({ line, retailer_id, warnings: w }) => ({ line, retailer_id, reason: w[0] })),
    warnings: results.flatMap((r) => r.warnings.map((w) => ({ line: r.line, warning: w }))),
  };
  const idx = rest.indexOf("--report");
  const reportPath = idx !== -1 ? rest[idx + 1] : undefined;
  if (reportPath) writeFileSync(reportPath, JSON.stringify(report, null, 2) + "\n");
  console.log(
    JSON.stringify({
      rows: report.rows,
      converted: report.converted,
      failed: report.failed,
      written,
      skipped: report.skipped,
      missing_columns,
      unexpected_columns,
    }),
  );
}
