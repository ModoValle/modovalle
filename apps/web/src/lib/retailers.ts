/**
 * Retailer records for the website count.
 *
 * The data itself is downloaded once per build by `apps/mcp/scripts/bundle-data.ts`
 * into one bundle that both the website and the MCP server read.
 */

export const DATA_REPO = "ModoValle/data";
export const DATA_REPO_URL = `https://github.com/${DATA_REPO}`;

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

function asString(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}

export function normaliseRetailer(raw: RawRetailer): Retailer | null {
  const id = asString(raw.id);
  const name = asString(raw.name) ?? id;
  if (name === null) return null;
  if ("electricity" in raw) {
    if (raw.electricity === null || typeof raw.electricity !== "object") return null;
    const rawStatus = (raw.electricity as Record<string, unknown>).status;
    const status = rawStatus === "active" || rawStatus === "deregistered" ? rawStatus : null;
    return { id: id ?? name, name, status };
  }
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
