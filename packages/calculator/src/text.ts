/** Pure text normalisation and retailer display-name helpers (browser-safe). */

type Rec = Record<string, unknown>;

function obj(v: unknown): Rec | null {
  return typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Rec) : null;
}

function str(v: unknown): string | null {
  return typeof v === "string" && v.trim() !== "" ? v.trim() : null;
}

/** Lowercase, strip accents and collapse whitespace used in searches. */
export function normaliseText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

const LEGAL_SUFFIX_RE =
  /[\s,]+(?:S\.?\s?L\.?\s?U\.?|S\.?\s?A\.?\s?U\.?|S\.?\s?L\.?\s?L\.?|S\.?\s?R\.?\s?L\.?|S\.?\s?C\.?\s?C\.?\s?L\.?|S\.?\s?C\.?\s?V\.?|S\.?\s?C\.?\s?L\.?|S\.?\s?L\.?|S\.?\s?A\.?|S\.?\s?C\.?|S\.?\s?COOP\.?(?:\s?V\.?|\s?AND\.?|\s?GALEGA)?|SOC(?:IEDAD)?\.?\s?COOP(?:ERATIVA)?\.?(?:\s?\w+\.?)?|COOP\.?\s?V\.?|UNIPERSONAL)\.?\s*$/i;
const LOWER_WORDS = new Set(["de", "del", "la", "las", "el", "los", "y", "e", "i", "en", "a"]);

const COMMON_ACCENTS: readonly [string, string][] = [
  ["energia", "energía"],
  ["electrica", "eléctrica"],
  ["electrico", "eléctrico"],
  ["electricas", "eléctricas"],
  ["hidroelectrica", "hidroeléctrica"],
  ["comercializacion", "comercialización"],
  ["iberica", "ibérica"],
  ["energetica", "energética"],
  ["energeticas", "energéticas"],
  ["solucion", "solución"],
  ["informacion", "información"],
  ["compania", "compañía"],
  ["compañia", "compañía"],
  ["energias", "energías"],
  ["electricas", "eléctricas"],
];
const ACCENT_MAP = new Map(COMMON_ACCENTS);

function deaccent(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function stripLegalSuffix(name: string): string {
  let out = name.trim();
  for (let i = 0; i < 3; i += 1) {
    const next = out
      .replace(/[\s,-]+$/, "")
      .replace(LEGAL_SUFFIX_RE, "")
      .trim();
    if (next === out || next === "") break;
    out = next;
  }
  return out.replace(/[\s,]+$/, "");
}

function titleCaseWord(word: string, first: boolean): string {
  const raw = word.toLocaleLowerCase("es");
  const lower = ACCENT_MAP.get(raw) ?? raw;
  if (!first && LOWER_WORDS.has(lower)) return lower;
  return lower.charAt(0).toLocaleUpperCase("es") + lower.slice(1);
}

function titleCase(text: string): string {
  return text
    .split(/(\s+|-)/)
    .map((part, idx) => (/^\s+$|^-$/.test(part) ? part : titleCaseWord(part, idx === 0)))
    .join("");
}

/**
 * Commercial display name for a retailer. ModoValle/data stores the registered legal
 * name in `name` (often in capitals with a company-type suffix). The display name is,
 * in order: `commercial_name`, the only listed brand, the brand implied by the retailer id when it differs
 * from the legal name (including a single-word id that matches the website domain),
 * or the legal name without its suffix in title case.
 */
function websiteLabel(website: unknown): string | null {
  if (typeof website !== "string") return null;
  const m = /^(?:[a-z]+:\/\/)?(?:www\.)?([^./:]+)\./i.exec(website.trim());
  return m?.[1] ? m[1].toLowerCase() : null;
}

export function retailerDisplayName(
  record: Rec,
  id: string,
  nameHints: readonly string[] = [],
): string {
  const commercial = str(record.commercial_name);
  if (commercial !== null) return commercial;

  const legal = str(record.name) ?? id;
  const brands = Array.isArray(record.brands)
    ? record.brands.map((b) => str(obj(b)?.name)).filter((b): b is string => b !== null)
    : [];
  if (brands.length === 1 && brands[0]) return brands[0];

  const base = stripLegalSuffix(legal);
  const isShouting = base === base.toLocaleUpperCase("es") && /[A-ZÁÉÍÓÚÑ]{3}/.test(base);
  const pretty = isShouting ? titleCase(base) : base;

  const slugWords = id.split("-").filter(Boolean);
  const legalSlug = deaccent(base)
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

  // Single-word id that is also the website domain but not part of the legal name:
  // the id is the commercial brand (e.g. id "niba", website niba.es, FASTLIGHT, S.L.).
  // Spell it as the tariffs do ("niba Tres" -> "niba"), else in title case.
  if (!id.includes("-") && websiteLabel(record.website) === id && !legalSlug.includes(id)) {
    const hinted = nameHints
      .flatMap((n) => n.split(/[^\p{L}\p{N}]+/u))
      .find((w) => deaccent(w) === id);
    return hinted ?? titleCaseWord(id, true);
  }

  const idLooksLikeBrand =
    slugWords.length >= 2 &&
    !legalSlug.startsWith(id) &&
    !id.startsWith(legalSlug) &&
    !legalSlug.includes(id) &&
    !/-(?:clientes|comercializadora|comercializacion|sl|sa|slu|sau|coop|\d+)$/.test(id);
  if (!idLooksLikeBrand) return pretty;

  // Restore accents from the legal name and common Spanish energy words.
  const accents = new Map<string, string>([...COMMON_ACCENTS]);
  for (const w of base.split(/[^\p{L}\p{N}]+/u)) {
    if (w && /[^ -~]/.test(w)) accents.set(deaccent(w), w.toLocaleLowerCase("es"));
  }
  return slugWords.map((w, idx) => titleCaseWord(accents.get(w) ?? w, idx === 0)).join(" ");
}
