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
  /** Tariff files. Missing in bundles written before tariffs were bundled. */
  tariffs?: { file: string; record: TariffRecord }[];
}

export interface IndexedRetailer {
  id: string;
  record: RetailerRecord;
  /** GitHub URL of the retailer file at the bundled commit. */
  source_url: string;
  /** Evidence URLs recorded in the file, de-duplicated, in file order. */
  evidence_urls: string[];
  checked_at: string | null;
  status: string | null;
  sells_to_households: string | null;
  /** Normalised name, id and tax id used for matching. */
  nameKey: string;
  idKey: string;
  taxKey: string | null;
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
}

export interface Dataset {
  retailers: IndexedRetailer[];
  byId: Map<string, IndexedRetailer>;
  /** All bundled tariffs, sorted by retailer_id then tariff_id. */
  tariffs: IndexedTariff[];
  /** Tariffs of each retailer, keyed by retailer id. */
  tariffsByRetailer: Map<string, IndexedTariff[]>;
  data_commit: string | null;
  data_date: string | null;
  data_commit_url: string | null;
}

/** Lowercase, strip accents and collapse whitespace and punctuation used in searches. */
export function normaliseText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/** Normalised tax id: accents, case, spaces, dots and hyphens ignored. */
export function normaliseTaxId(value: string): string {
  return normaliseText(value).replace(/[\s.\-/]/g, "");
}

function str(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value : null;
}

function collectEvidenceUrls(record: RetailerRecord): string[] {
  const urls: string[] = [];
  const add = (value: unknown): void => {
    const url = str(value);
    if (url !== null && !urls.includes(url)) urls.push(url);
  };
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
    const tax = str(record.tax_id);
    return {
      id,
      record,
      source_url: `https://github.com/${bundle.source.repo}/blob/${ref}/retailers/${file}`,
      evidence_urls: collectEvidenceUrls(record),
      checked_at: str(record.checked_at),
      status: str(record.status),
      sells_to_households: str(record.sells_to_households),
      nameKey: normaliseText(name),
      idKey: normaliseText(id),
      taxKey: tax === null ? null : normaliseTaxId(tax),
    };
  });
  retailers.sort((a, b) => a.nameKey.localeCompare(b.nameKey, "en") || a.id.localeCompare(b.id));
  const tariffs = (bundle.tariffs ?? []).map(({ file, record }): IndexedTariff => {
    const [dir = "", name = ""] = file.split("/");
    return {
      retailer_id: str(record.retailer_id) ?? dir,
      tariff_id: str(record.tariff_id) ?? name.replace(/\.json$/, ""),
      record,
      source_url: `https://github.com/${bundle.source.repo}/blob/${ref}/tariffs/${file}`,
      pricing_type: str(record.pricing_type),
      status: str(record.status),
      unusual: typeof record.unusual === "boolean" ? record.unusual : null,
    };
  });
  tariffs.sort(
    (a, b) =>
      a.retailer_id.localeCompare(b.retailer_id, "en") ||
      a.tariff_id.localeCompare(b.tariff_id, "en"),
  );
  const tariffsByRetailer = new Map<string, IndexedTariff[]>();
  for (const t of tariffs) {
    const list = tariffsByRetailer.get(t.retailer_id);
    if (list) list.push(t);
    else tariffsByRetailer.set(t.retailer_id, [t]);
  }
  return {
    retailers,
    byId: new Map(retailers.map((r) => [r.id, r])),
    tariffs,
    tariffsByRetailer,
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
