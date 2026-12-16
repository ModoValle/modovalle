/**
 * Retailer data loading and normalisation for the website.
 *
 * The data layout follows the ModoValle/data README: one file per retailer at
 * `retailers/<slug>.json`. Everything here is defensive: the published data may
 * evolve, and unknown or missing values must never be shown as "no".
 */

export const DATA_REPO = "ModoValle/data";
export const DATA_REF = "main";
export const DATA_REPO_URL = `https://github.com/${DATA_REPO}`;

const API_BASE = "https://api.github.com";
const DEFAULT_TIMEOUT_MS = 10_000;
const FETCH_CONCURRENCY = 8;

export type LoadStatus = "ok" | "empty" | "unavailable";

export interface LoadResult {
  status: LoadStatus;
  retailers: Retailer[];
  /** Human-readable explanation for the build log. */
  message: string;
}

/** A retailer record as published, kept loose on purpose. */
export type RawRetailer = Record<string, unknown>;

export interface Retailer {
  id: string;
  name: string;
  sellsToHouseholds: "yes" | "no" | "no_public_prices" | "unclear" | null;
  unclearReason: string | null;
  membershipRequired: { required: boolean | null; fee: number | null; notes: string | null } | null;
  serviceArea: string[] | null;
  scope: string[];
  sourceUrl: string | null;
  sourceKind: "prices" | "evidence" | "website" | null;
}

export interface LoadOptions {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  log?: (message: string) => void;
  repo?: string;
  ref?: string;
}

async function fetchWithTimeout(
  url: string,
  fetchImpl: typeof fetch,
  timeoutMs: number,
): Promise<Response> {
  return fetchImpl(url, {
    signal: AbortSignal.timeout(timeoutMs),
    headers: {
      Accept: "application/vnd.github+json",
      "User-Agent": "modovalle-web-build",
      "X-GitHub-Api-Version": "2022-11-28",
    },
  });
}

function errorText(error: unknown): string {
  if (error instanceof Error) {
    return error.name === "TimeoutError" ? "timeout" : error.message;
  }
  return String(error);
}

/**
 * Loads every `retailers/*.json` file from the public data repository.
 * Never throws: a missing folder, an empty folder or a network problem all
 * resolve to a result with no retailers, so the site build can continue.
 */
export async function loadRetailers(options: LoadOptions = {}): Promise<LoadResult> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const repo = options.repo ?? DATA_REPO;
  const ref = options.ref ?? DATA_REF;
  const log = options.log ?? ((message: string) => console.log(message));
  const prefix = "[modovalle-web] retailers:";

  const done = (result: LoadResult): LoadResult => {
    log(`${prefix} ${result.message}`);
    return result;
  };

  const listUrl = `${API_BASE}/repos/${repo}/contents/retailers?ref=${encodeURIComponent(ref)}`;
  let entries: unknown;
  try {
    const response = await fetchWithTimeout(listUrl, fetchImpl, timeoutMs);
    if (response.status === 404) {
      return done({
        status: "empty",
        retailers: [],
        message: `retailers/ not found in ${repo}@${ref} (HTTP 404); building with the empty state.`,
      });
    }
    if (!response.ok) {
      return done({
        status: "unavailable",
        retailers: [],
        message: `could not list retailers/ in ${repo}@${ref} (HTTP ${response.status}); building with the empty state.`,
      });
    }
    entries = await response.json();
  } catch (error) {
    return done({
      status: "unavailable",
      retailers: [],
      message: `could not list retailers/ in ${repo}@${ref} (${errorText(error)}); building with the empty state.`,
    });
  }

  if (!Array.isArray(entries)) {
    return done({
      status: "empty",
      retailers: [],
      message: `retailers/ in ${repo}@${ref} is not a directory; building with the empty state.`,
    });
  }

  const files = entries.filter(
    (entry): entry is { name: string; type: string; download_url: string } =>
      typeof entry === "object" &&
      entry !== null &&
      (entry as { type?: unknown }).type === "file" &&
      typeof (entry as { name?: unknown }).name === "string" &&
      (entry as { name: string }).name.endsWith(".json") &&
      typeof (entry as { download_url?: unknown }).download_url === "string",
  );

  if (files.length === 0) {
    return done({
      status: "empty",
      retailers: [],
      message: `retailers/ in ${repo}@${ref} has no JSON files; building with the empty state.`,
    });
  }

  const raw: RawRetailer[] = [];
  let failed = 0;
  const queue = [...files];
  const workers = Array.from({ length: Math.min(FETCH_CONCURRENCY, queue.length) }, async () => {
    for (let file = queue.shift(); file !== undefined; file = queue.shift()) {
      try {
        const response = await fetchWithTimeout(file.download_url, fetchImpl, timeoutMs);
        if (!response.ok) {
          failed += 1;
          continue;
        }
        const parsed: unknown = await response.json();
        if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
          raw.push(parsed as RawRetailer);
        } else {
          failed += 1;
        }
      } catch {
        failed += 1;
      }
    }
  });
  await Promise.all(workers);

  const retailers = raw
    .map(normaliseRetailer)
    .filter((retailer): retailer is Retailer => retailer !== null)
    .sort((a, b) => a.name.localeCompare(b.name, "en"));

  if (retailers.length === 0) {
    return done({
      status: "unavailable",
      retailers: [],
      message: `found ${files.length} file(s) in retailers/ but none could be read (${failed} failed); building with the empty state.`,
    });
  }

  const skipped = files.length - retailers.length;
  return done({
    status: "ok",
    retailers,
    message: `loaded ${retailers.length} retailer(s) from ${repo}@${ref}${skipped > 0 ? ` (${skipped} file(s) skipped)` : ""}.`,
  });
}

function asString(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}

function asHttpUrl(value: unknown): string | null {
  const text = asString(value);
  if (text === null) return null;
  try {
    const url = new URL(text);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
  } catch {
    return null;
  }
}

function asStringArray(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  return value.map(asString).filter((item): item is string => item !== null);
}

export function normaliseRetailer(raw: RawRetailer): Retailer | null {
  const id = asString(raw.id);
  const name = asString(raw.name) ?? id;
  if (name === null) return null;

  const sells = raw.sells_to_households;
  const sellsToHouseholds =
    sells === "yes" || sells === "no" || sells === "no_public_prices" || sells === "unclear"
      ? sells
      : null;

  let membershipRequired: Retailer["membershipRequired"] = null;
  const membership = raw.membership_required;
  if (typeof membership === "object" && membership !== null && !Array.isArray(membership)) {
    const m = membership as Record<string, unknown>;
    membershipRequired = {
      required: typeof m.required === "boolean" ? m.required : null,
      fee: typeof m.fee === "number" && Number.isFinite(m.fee) ? m.fee : null,
      notes: asString(m.notes),
    };
  }

  const serviceAreaRaw = asStringArray(raw.service_area);
  const serviceArea = serviceAreaRaw !== null && serviceAreaRaw.length > 0 ? serviceAreaRaw : null;

  const candidates: [Retailer["sourceKind"], unknown][] = [
    ["prices", raw.prices_url],
    ["evidence", raw.evidence_url],
    ["website", raw.website],
  ];
  let sourceUrl: string | null = null;
  let sourceKind: Retailer["sourceKind"] = null;
  for (const [kind, value] of candidates) {
    const url = asHttpUrl(value);
    if (url !== null) {
      sourceUrl = url;
      sourceKind = kind;
      break;
    }
  }

  return {
    id: id ?? name,
    name,
    sellsToHouseholds,
    unclearReason: asString(raw.unclear_reason),
    membershipRequired,
    serviceArea,
    scope: asStringArray(raw.scope) ?? [],
    sourceUrl,
    sourceKind,
  };
}
