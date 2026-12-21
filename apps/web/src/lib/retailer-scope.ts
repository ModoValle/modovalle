/**
 * Classifies a retailer's supply coverage (national, regional or local) from the
 * `service_area` and `electricity.scope` / `gas.scope` fields of the data repo,
 * and builds the short badges shown on comparator result cards.
 */
import type { Locale } from "./i18n.js";

export type RegionKey =
  | "valencia"
  | "canarias"
  | "baleares"
  | "islands"
  | "ceuta"
  | "melilla"
  | "ceuta_melilla"
  | "aragon"
  | "cataluna"
  | "andalucia";

export type RetailerScope =
  { kind: "national" } | { kind: "regional"; region: RegionKey } | { kind: "local" };

const REGION_LABELS: Record<RegionKey, { es: string; en: string }> = {
  valencia: { es: "Comunidad Valenciana", en: "Valencian Community" },
  canarias: { es: "Canarias", en: "Canary Islands" },
  baleares: { es: "Baleares", en: "Balearic Islands" },
  islands: { es: "Baleares y Canarias", en: "Balearic and Canary Islands" },
  ceuta: { es: "Ceuta", en: "Ceuta" },
  melilla: { es: "Melilla", en: "Melilla" },
  ceuta_melilla: { es: "Ceuta y Melilla", en: "Ceuta and Melilla" },
  aragon: { es: "Aragón", en: "Aragon" },
  cataluna: { es: "Cataluña", en: "Catalonia" },
  andalucia: { es: "Andalucía", en: "Andalusia" },
};

const CANARY_CODES = new Set(["GC", "FL", "PA", "HI", "TG", "CG"]);
const NATIONAL_CODES = new Set(["P", "N"]);

type Rec = Record<string, unknown>;

function obj(v: unknown): Rec | null {
  return typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Rec) : null;
}

function strings(v: unknown): string[] {
  if (typeof v === "string") return [v];
  if (!Array.isArray(v)) return [];
  return v.filter((x): x is string => typeof x === "string" && x.trim() !== "");
}

function fold(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function scopeFromServiceArea(areas: string[]): RetailerScope | null {
  if (areas.length === 0) return null;
  const texts = areas.map(fold);
  if (texts.some((t) => /peninsul|nacional|espan|iberic/.test(t))) return { kind: "national" };
  if (texts.every((t) => t.includes("valencia"))) return { kind: "regional", region: "valencia" };
  if (texts.every((t) => t.includes("canarias"))) return { kind: "regional", region: "canarias" };
  if (texts.every((t) => /balear/.test(t))) return { kind: "regional", region: "baleares" };
  return { kind: "local" };
}

function scopeFromCodes(raw: string[]): RetailerScope {
  const codes = raw
    .flatMap((c) => c.split(":"))
    .map((c) => c.trim().toUpperCase())
    .filter((c) => c !== "");
  if (codes.length === 0 || codes.some((c) => NATIONAL_CODES.has(c))) return { kind: "national" };
  // Codes for supply outside Spain (e.g. "INT FR") say nothing about Spanish coverage.
  const domestic = codes.filter((c) => !c.startsWith("INT"));
  if (domestic.length === 0) return { kind: "national" };
  const all = (pred: (c: string) => boolean) => domestic.every(pred);
  if (all((c) => CANARY_CODES.has(c))) return { kind: "regional", region: "canarias" };
  if (all((c) => c === "SB")) return { kind: "regional", region: "baleares" };
  if (all((c) => c === "SB" || CANARY_CODES.has(c))) return { kind: "regional", region: "islands" };
  if (all((c) => c === "CE")) return { kind: "regional", region: "ceuta" };
  if (all((c) => c === "ML" || c === "ME")) return { kind: "regional", region: "melilla" };
  if (all((c) => c === "CE" || c === "ML" || c === "ME"))
    return { kind: "regional", region: "ceuta_melilla" };
  if (all((c) => c === "V")) return { kind: "regional", region: "valencia" };
  if (all((c) => c === "AR")) return { kind: "regional", region: "aragon" };
  if (all((c) => c === "CAT")) return { kind: "regional", region: "cataluna" };
  if (all((c) => c === "AN" || c === "AND")) return { kind: "regional", region: "andalucia" };
  return { kind: "local" };
}

/** Coverage of a retailer record. `service_area` wins over the CNMC scope codes. */
export function classifyRetailerScope(record: Rec | null | undefined): RetailerScope {
  if (!record) return { kind: "national" };
  const fromArea = scopeFromServiceArea(strings(record.service_area));
  if (fromArea) return fromArea;
  const codes = [...strings(obj(record.electricity)?.scope), ...strings(obj(record.gas)?.scope)];
  return scopeFromCodes(codes);
}

export function isRegionalOrLocal(record: Rec | null | undefined): boolean {
  return classifyRetailerScope(record).kind !== "national";
}

/** Accepts the data-repo object (`{ required: true }`) or the compact `true`. */
export function requiresMembership(record: Rec | null | undefined): boolean {
  const m = record?.membership_required;
  return m === true || obj(m)?.required === true;
}

export function scopeBadgeLabel(scope: RetailerScope, locale: Locale): string | null {
  const es = locale === "es";
  if (scope.kind === "local") return es ? "Ámbito local" : "Local only";
  if (scope.kind === "regional") {
    const r = REGION_LABELS[scope.region];
    return es ? `Solo ${r.es}` : `${r.en} only`;
  }
  return null;
}

/** Badge labels for a retailer, in display order. */
export function retailerBadges(record: Rec | null | undefined, locale: Locale): string[] {
  const out: string[] = [];
  const scope = scopeBadgeLabel(classifyRetailerScope(record), locale);
  if (scope) out.push(scope);
  if (requiresMembership(record))
    out.push(locale === "es" ? "Requiere socio" : "Membership required");
  return out;
}
