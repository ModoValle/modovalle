/**
 * Build-time pruning and client-side hydration of the comparator dataset.
 * Keeps only the fields read by @modovalle/calculator/engine so the browser
 * downloads ~50-60 KB gzipped instead of the full 3+ MB data bundle.
 */
import {
  normaliseText,
  retailerDisplayName,
  SOLAR_ADDON_NAME_RE,
  type CalculatorDataset,
  type CalculatorTariffEntry,
} from "@modovalle/calculator/engine";

type Rec = Record<string, unknown>;

export interface RawBundleInput {
  source?: {
    repo?: string;
    commit?: string | null;
    commit_date?: string | null;
  };
  retailers: { file: string; record: Rec }[];
  tariffs?: { file: string; record: Rec }[];
  gas_tariffs?: { file: string; record: Rec }[];
}

export interface CompactRetailer {
  id: string;
  name: string;
  commercial_name?: string;
  display_name: string;
  brands?: { name: string }[];
  electricity?: { scope?: unknown };
  gas?: { scope?: unknown };
  service_area?: unknown;
  /** Only present (as true) when the retailer requires membership. */
  membership_required?: true;
}

export interface ComparatorPayload {
  commit: string | null;
  date: string | null;
  retailers_count: number;
  retailers: CompactRetailer[];
  tariffs: Rec[];
  gas_tariffs: Rec[];
}

function obj(v: unknown): Rec | null {
  return typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Rec) : null;
}

function str(v: unknown): string | null {
  return typeof v === "string" && v.trim() !== "" ? v.trim() : null;
}

function pickTaxes(taxes: unknown): Rec | undefined {
  const t = obj(taxes);
  if (!t) return undefined;
  const out: Rec = {};
  for (const key of [
    "prices_include_taxes",
    "includes_vat",
    "includes_electricity_tax",
    "includes_hydrocarbon_tax",
    "derived",
    "ex_tax",
  ]) {
    if (t[key] !== undefined) out[key] = t[key];
  }
  return out;
}

function pickFees(fees: unknown): unknown {
  if (!Array.isArray(fees)) return fees;
  return fees.map((item: unknown) => {
    const f = obj(item);
    if (!f) return item;
    const out: Rec = {};
    for (const [k, v] of Object.entries(f)) {
      if (k !== "notes" && k !== "evidence" && k !== "description") out[k] = v;
    }
    return out;
  });
}

function pickBundle(bundle: unknown): Rec | undefined {
  const b = obj(bundle);
  if (!b) return undefined;
  const out: Rec = {};
  if (b.kind !== undefined) out.kind = b.kind;
  if (b.price_note !== undefined) out.price_note = b.price_note;
  return out;
}

/** Keeps only the solar add-on extras (name and cost) that the surplus credit reads. */
function pickSolarExtras(extras: unknown): Rec[] | undefined {
  if (!Array.isArray(extras)) return undefined;
  const out: Rec[] = [];
  for (const e of extras) {
    const x = obj(e);
    const name = str(x?.name);
    if (!x || !name || !SOLAR_ADDON_NAME_RE.test(name)) continue;
    const cost = obj(x.cost);
    out.push({
      name,
      cost: cost ? { amount: cost.amount ?? null, text: cost.text ?? null } : null,
    });
  }
  return out.length > 0 ? out : undefined;
}

function pruneElectricityTariff(record: Rec): Rec {
  const out: Rec = {};
  for (const key of [
    "retailer_id",
    "tariff_id",
    "name",
    "brand",
    "url",
    "status",
    "pricing_type",
    "energy_periods",
    "energy_price_unit",
    "lock_in",
    "surplus_compensation",
    "unusual",
    "not_published",
  ]) {
    if (record[key] !== undefined) out[key] = record[key];
  }
  const taxes = pickTaxes(record.taxes);
  if (taxes !== undefined) out.taxes = taxes;
  if (record.fees !== undefined) out.fees = pickFees(record.fees);
  const bundle = pickBundle(record.bundle);
  if (bundle !== undefined) out.bundle = bundle;
  const extras = pickSolarExtras(record.extras);
  if (extras !== undefined) out.extras = extras;
  return out;
}

function pruneGasTariff(record: Rec): Rec {
  const out: Rec = {};
  for (const key of [
    "retailer_id",
    "tariff_id",
    "name",
    "brand",
    "url",
    "status",
    "pricing_type",
    "tolls",
    "lock_in",
    "unusual",
    "not_published",
    "effective_from",
    "effective_until",
  ]) {
    if (record[key] !== undefined) out[key] = record[key];
  }
  const taxes = pickTaxes(record.taxes);
  if (taxes !== undefined) out.taxes = taxes;
  if (record.fees !== undefined) out.fees = pickFees(record.fees);
  const bundle = pickBundle(record.bundle);
  if (bundle !== undefined) out.bundle = bundle;
  return out;
}

/** Tariff names and brands per retailer, used to spell commercial names correctly. */
export function tariffNameHints(records: readonly Rec[]): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const r of records) {
    const id = str(r.retailer_id);
    if (!id) continue;
    const list = out.get(id) ?? [];
    for (const v of [str(r.name), str(r.brand)]) if (v) list.push(v);
    out.set(id, list);
  }
  return out;
}

export function buildComparatorPayload(bundle: RawBundleInput): ComparatorPayload {
  const elec = bundle.tariffs ?? [];
  const gas = bundle.gas_tariffs ?? [];
  const usedIds = new Set<string>();
  for (const item of elec) {
    const id = str(item.record.retailer_id);
    if (id) usedIds.add(id);
  }
  for (const item of gas) {
    const id = str(item.record.retailer_id);
    if (id) usedIds.add(id);
  }

  const nameHints = tariffNameHints([...elec, ...gas].map((t) => t.record));
  const retailers: CompactRetailer[] = [];
  for (const item of bundle.retailers) {
    const rec = item.record;
    const id = str(rec.id);
    if (!id || !usedIds.has(id)) continue;
    const commercialName = str(rec.commercial_name);
    const compact: CompactRetailer = {
      id,
      name: str(rec.name) ?? id,
      ...(commercialName !== null ? { commercial_name: commercialName } : {}),
      display_name: retailerDisplayName(rec, id, nameHints.get(id)),
    };
    if (Array.isArray(rec.brands) && rec.brands.length > 0) {
      const brands = rec.brands
        .map((b) => str(obj(b)?.name))
        .filter((n): n is string => n !== null)
        .map((name) => ({ name }));
      if (brands.length > 0) compact.brands = brands;
    }
    const elecBlock = obj(rec.electricity);
    if (elecBlock && elecBlock.scope !== undefined) {
      compact.electricity = { scope: elecBlock.scope };
    }
    const gasBlock = obj(rec.gas);
    if (gasBlock && Array.isArray(gasBlock.scope) && gasBlock.scope.length > 0) {
      compact.gas = { scope: gasBlock.scope };
    }
    if (rec.service_area !== undefined && rec.service_area !== null) {
      compact.service_area = rec.service_area;
    }
    if (obj(rec.membership_required)?.required === true || rec.membership_required === true) {
      compact.membership_required = true;
    }
    retailers.push(compact);
  }

  return {
    commit: bundle.source?.commit ?? null,
    date: bundle.source?.commit_date ?? null,
    retailers_count: bundle.retailers.length,
    retailers,
    tariffs: elec.map((t) => pruneElectricityTariff(t.record)),
    gas_tariffs: gas.map((t) => pruneGasTariff(t.record)),
  };
}

export interface HydratedComparatorData {
  dataset: CalculatorDataset;
  displayNames: Map<string, string>;
  commit: string | null;
  date: string | null;
  retailersCount: number;
}

function toTariffEntry(
  record: Rec,
  supply: "electricity" | "gas",
  commit: string | null,
): CalculatorTariffEntry {
  const retailer_id = str(record.retailer_id) ?? "";
  const tariff_id = str(record.tariff_id) ?? "";
  const brand = str(record.brand);
  const ref = commit ?? "main";
  return {
    retailer_id,
    tariff_id,
    pricing_type: str(record.pricing_type),
    status: str(record.status),
    unusual: record.unusual === true,
    brand,
    brandKey: brand === null ? null : normaliseText(brand),
    source_url: `https://github.com/ModoValle/data/blob/${ref}/tariffs/${supply}/${retailer_id}/${tariff_id}.json`,
    record,
  };
}

export function hydrateComparatorDataset(payload: ComparatorPayload): HydratedComparatorData {
  const byId = new Map<string, { record: Rec }>();
  const displayNames = new Map<string, string>();
  for (const r of payload.retailers) {
    const record: Rec = { id: r.id, name: r.name };
    if (r.commercial_name !== undefined) record.commercial_name = r.commercial_name;
    if (r.brands) record.brands = r.brands;
    if (r.electricity) record.electricity = r.electricity;
    if (r.service_area !== undefined) record.service_area = r.service_area;
    if (r.gas) record.gas = r.gas;
    if (r.membership_required) record.membership_required = true;
    byId.set(r.id, { record });
    displayNames.set(r.id, r.display_name);
  }

  const tariffs = payload.tariffs.map((t) => toTariffEntry(t, "electricity", payload.commit));
  const gasTariffs = payload.gas_tariffs.map((t) => toTariffEntry(t, "gas", payload.commit));

  return {
    dataset: { byId, tariffs, gasTariffs },
    displayNames,
    commit: payload.commit,
    date: payload.date,
    retailersCount: payload.retailers_count,
  };
}
