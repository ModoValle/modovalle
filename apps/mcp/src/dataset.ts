import { normaliseText } from "@modovalle/calculator/engine";
/**
 * In-memory dataset for the MCP server.
 *
 * The bundle written at build time (scripts/bundle-data.ts) is compiled into the
 * server. It is parsed and indexed once, on first use, and kept for the lifetime
 * of the instance. Nothing here reads the network or the file system.
 */
import bundleJson from "../generated/data-bundle.json" with { type: "json" };

export type RetailerRecord = Record<string, unknown>;
export type TariffRecord = Record<string, unknown>;

export const LICENSE = "CC BY 4.0";
export const LICENSE_URL = "https://creativecommons.org/licenses/by/4.0/";
export const DATA_REPO_URL = "https://github.com/ModoValle/data";
export const DISCLAIMER =
  "Data is provided for information only. Always check the current price with the retailer before signing a contract.";

export interface DataBundle {
  source: {
    repo: string;
    ref: string;
    commit: string | null;
    commit_date: string | null;
  };
  retailers: { file: string; record: RetailerRecord }[];
  /** Electricity tariff files. Missing in bundles written before tariffs were bundled. */
  tariffs?: { file: string; record: TariffRecord }[];
  /** Gas tariff files. Missing in bundles written before gas tariffs were bundled. */
  gas_tariffs?: { file: string; record: TariffRecord }[];
}

export interface IndexedRetailer {
  id: string;
  record: RetailerRecord;
  /** GitHub URL of the retailer file at the bundled commit. */
  source_url: string;
  /** Evidence URLs recorded in the file, de-duplicated, in file order. */
  evidence_urls: string[];
  checked_at: string | null;
  has_electricity: boolean;
  has_gas: boolean;
  status: string | null;
  sells_to_households: string | null;
  gas_status: string | null;
  gas_sells_to_households: string | null;
  /** Normalised name, commercial name, id and tax id used for matching. */
  nameKey: string;
  commercialNameKey: string | null;
  idKey: string;
  taxKey: string | null;
  /** Normalised names of the retailer's commercial brands (brands[].name). */
  brandKeys: string[];
}

export interface IndexedTariff {
  retailer_id: string;
  tariff_id: string;
  record: TariffRecord;
  /** GitHub URL of the tariff file at the bundled commit. */
  source_url: string;
  pricing_type: string | null;
  status: string | null;
  unusual: boolean | null;
  /** Commercial brand the tariff is sold under, or null. */
  brand: string | null;
  /** Normalised brand, used by the brand filter. */
  brandKey: string | null;
}

export interface Dataset {
  retailers: IndexedRetailer[];
  byId: Map<string, IndexedRetailer>;
  /** All bundled electricity tariffs, sorted by retailer_id then tariff_id. */
  tariffs: IndexedTariff[];
  /** Electricity tariffs of each retailer, keyed by retailer id. */
  tariffsByRetailer: Map<string, IndexedTariff[]>;
  /** All bundled gas tariffs, sorted by retailer_id then tariff_id. */
  gasTariffs: IndexedTariff[];
  /** Gas tariffs of each retailer, keyed by retailer id. */
  gasTariffsByRetailer: Map<string, IndexedTariff[]>;
  data_commit: string | null;
  data_date: string | null;
  data_commit_url: string | null;
}

export { normaliseText };

/** Names of the commercial brands listed in a retailer record (brands[].name). */
export function brandNames(record: RetailerRecord): string[] {
  if (!Array.isArray(record.brands)) return [];
  return record.brands
    .map((b) =>
      typeof b === "object" && b !== null ? str((b as Record<string, unknown>).name) : null,
    )
    .filter((n): n is string => n !== null);
}

/**
 * Brand entry of a retailer record whose name equals the given brand name.
 * Falls back to a case- and accent-insensitive match. Null when none matches.
 */
export function findBrand(record: RetailerRecord, brand: string): Record<string, unknown> | null {
  if (!Array.isArray(record.brands)) return null;
  const entries = record.brands.filter(
    (b): b is Record<string, unknown> => typeof b === "object" && b !== null,
  );
  return (
    entries.find((b) => b.name === brand) ??
    entries.find(
      (b) => typeof b.name === "string" && normaliseText(b.name) === normaliseText(brand),
    ) ??
    null
  );
}

/** Normalised tax id: accents, case, spaces, dots and hyphens ignored. */
export function normaliseTaxId(value: string): string {
  return normaliseText(value).replace(/[\s.\-/]/g, "");
}

function str(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value : null;
}

function energyBlock(
  record: RetailerRecord,
  energy: "electricity" | "gas",
): Record<string, unknown> | null {
  const block = record[energy];
  return typeof block === "object" && block !== null && !Array.isArray(block)
    ? (block as Record<string, unknown>)
    : null;
}

function collectEvidenceUrls(record: RetailerRecord): string[] {
  const urls: string[] = [];
  const add = (value: unknown): void => {
    const url = str(value);
    if (url !== null && !urls.includes(url)) urls.push(url);
  };
  add(energyBlock(record, "electricity")?.evidence_url);
  add(energyBlock(record, "gas")?.evidence_url);
  add(record.evidence_url);
  if (Array.isArray(record.evidence)) {
    for (const item of record.evidence as unknown[]) {
      if (typeof item === "object" && item !== null) add((item as { url?: unknown }).url);
    }
  }
  return urls;
}

export function buildDataset(bundle: DataBundle): Dataset {
  const { commit } = bundle.source;
  const ref = commit ?? bundle.source.ref;
  const retailers = bundle.retailers.map(({ file, record }): IndexedRetailer => {
    const id = str(record.id) ?? file.replace(/\.json$/, "");
    const name = str(record.name) ?? id;
    const commercialName = str(record.commercial_name);
    const tax = str(record.tax_id);
    const elec = energyBlock(record, "electricity");
    const gas = energyBlock(record, "gas");
    return {
      id,
      record,
      source_url: `https://github.com/${bundle.source.repo}/blob/${ref}/retailers/${file}`,
      evidence_urls: collectEvidenceUrls(record),
      checked_at: str(record.checked_at),
      has_electricity: elec !== null,
      has_gas: gas !== null,
      status: str(elec?.status),
      sells_to_households: str(elec?.sells_to_households),
      gas_status: str(gas?.status),
      gas_sells_to_households: str(gas?.sells_to_households),
      nameKey: normaliseText(name),
      commercialNameKey: commercialName === null ? null : normaliseText(commercialName),
      idKey: normaliseText(id),
      taxKey: tax === null ? null : normaliseTaxId(tax),
      brandKeys: brandNames(record).map(normaliseText),
    };
  });
  retailers.sort((a, b) => a.nameKey.localeCompare(b.nameKey, "en") || a.id.localeCompare(b.id));
  const indexTariffs = (items: { file: string; record: TariffRecord }[] | undefined) => {
    const list = (items ?? []).map(({ file, record }): IndexedTariff => {
      const parts = file.split("/");
      const name = parts[parts.length - 1] ?? "";
      const dir = parts[parts.length - 2] ?? "";
      return {
        retailer_id: str(record.retailer_id) ?? dir,
        tariff_id: str(record.tariff_id) ?? name.replace(/\.json$/, ""),
        record,
        source_url: `https://github.com/${bundle.source.repo}/blob/${ref}/tariffs/${file}`,
        pricing_type: str(record.pricing_type),
        status: str(record.status),
        unusual: typeof record.unusual === "boolean" ? record.unusual : null,
        brand: str(record.brand),
        brandKey: str(record.brand) === null ? null : normaliseText(str(record.brand) as string),
      };
    });
    list.sort(
      (a, b) =>
        a.retailer_id.localeCompare(b.retailer_id, "en") ||
        a.tariff_id.localeCompare(b.tariff_id, "en"),
    );
    const byRetailer = new Map<string, IndexedTariff[]>();
    for (const t of list) {
      const bucket = byRetailer.get(t.retailer_id);
      if (bucket) bucket.push(t);
      else byRetailer.set(t.retailer_id, [t]);
    }
    return { list, byRetailer };
  };
  const electricity = indexTariffs(bundle.tariffs);
  const gas = indexTariffs(bundle.gas_tariffs);
  return {
    retailers,
    byId: new Map(retailers.map((r) => [r.id, r])),
    tariffs: electricity.list,
    tariffsByRetailer: electricity.byRetailer,
    gasTariffs: gas.list,
    gasTariffsByRetailer: gas.byRetailer,
    data_commit: commit,
    data_date: bundle.source.commit_date,
    data_commit_url:
      commit === null ? null : `https://github.com/${bundle.source.repo}/commit/${commit}`,
  };
}

let loaded: Dataset | undefined;

/** The bundled dataset, built once per instance. */
export function getDataset(): Dataset {
  loaded ??= buildDataset(bundleJson);
  return loaded;
}
