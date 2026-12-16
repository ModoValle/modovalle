/**
 * Retailer data loading for the website.
 *
 * The data layout follows the ModoValle/data README: one file per retailer at
 * `retailers/<slug>.json`. The site only needs the records and their census status
 * to compute how many retailers have been reviewed.
 */

export const DATA_REPO = "ModoValle/data";
export const DATA_REF = "main";

/**
 * Data ref used by the build: `MODOVALLE_DATA_REF` when set (the deploy workflow sets it
 * to the latest commit SHA of ModoValle/data main, resolved with `git ls-remote`),
 * otherwise `main`. A commit SHA pins every file URL to that commit, which avoids
 * CDN-cached branch URLs. Invalid values fall back to `main`.
 */
export function dataRefFromEnv(env: Record<string, string | undefined> = process.env): string {
  const value = env.MODOVALLE_DATA_REF?.trim() ?? "";
  return /^[A-Za-z0-9._/-]+$/.test(value) && !value.includes("..") ? value : DATA_REF;
}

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

export type RetailerStatus = "active" | "deregistered";

export interface Retailer {
  id: string;
  name: string;
  /** Census status. Null when the file has no status field. */
  status: RetailerStatus | null;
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
  const ref = options.ref ?? dataRefFromEnv();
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
        message: `retailers/ not found in ${repo}@${ref} (HTTP 404); building without a count.`,
      });
    }
    if (!response.ok) {
      return done({
        status: "unavailable",
        retailers: [],
        message: `could not list retailers/ in ${repo}@${ref} (HTTP ${response.status}); building without a count.`,
      });
    }
    entries = await response.json();
  } catch (error) {
    return done({
      status: "unavailable",
      retailers: [],
      message: `could not list retailers/ in ${repo}@${ref} (${errorText(error)}); building without a count.`,
    });
  }

  if (!Array.isArray(entries)) {
    return done({
      status: "empty",
      retailers: [],
      message: `retailers/ in ${repo}@${ref} is not a directory; building without a count.`,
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
      message: `retailers/ in ${repo}@${ref} has no JSON files; building without a count.`,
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
      message: `found ${files.length} file(s) in retailers/ but none could be read (${failed} failed); building without a count.`,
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

export function normaliseRetailer(raw: RawRetailer): Retailer | null {
  const id = asString(raw.id);
  const name = asString(raw.name) ?? id;
  if (name === null) return null;
  const status = raw.status === "active" || raw.status === "deregistered" ? raw.status : null;
  return { id: id ?? name, name, status };
}

export interface ReviewedCount {
  count: number;
  /** True when the data carries a census status and only active retailers are counted. */
  activeOnly: boolean;
}

/**
 * Number of reviewed retailers, derived from the loaded data, never hardcoded.
 * When the records carry a census status, only active retailers are counted;
 * records without a status are counted as reviewed.
 */
export function countReviewed(retailers: readonly Retailer[]): ReviewedCount {
  const hasStatus = retailers.some((retailer) => retailer.status !== null);
  if (!hasStatus) return { count: retailers.length, activeOnly: false };
  return {
    count: retailers.filter((retailer) => retailer.status !== "deregistered").length,
    activeOnly: true,
  };
}
