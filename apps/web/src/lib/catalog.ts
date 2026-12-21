/**
 * Static SEO page renderers (Option B: Summary + Modules, 860px, pure B/W)
 * for all electricity and gas tariffs, retailer hubs, and supply directories,
 * plus sitemap.xml and robots.txt generation.
 */
import { DATA_REPO_URL } from "./retailers.js";
import { STRINGS, localePath, type Locale } from "./i18n.js";
import { escapeHtml } from "./html.js";
import { renderSocialMeta } from "./social.js";
import { translateNote } from "./tariff-i18n.js";

export const SITE_URL = "https://modovalle.app";
const DATA_LICENSE_URL = "https://creativecommons.org/licenses/by/4.0/";
const X_ACCOUNT_URL = "https://x.com/ModoValle";
const X_ACCOUNT_HANDLE = "@ModoValle";

export type Supply = "electricity" | "gas";
type Rec = Record<string, unknown>;

export interface CatalogBundle {
  source: { repo: string; ref: string; commit: string | null; commit_date: string | null };
  retailers: { file: string; record: Rec }[];
  tariffs?: { file: string; record: Rec }[];
  gas_tariffs?: { file: string; record: Rec }[];
}

export interface TariffEntry {
  supply: Supply;
  file: string;
  retailerId: string;
  tariffId: string;
  name: string;
  brand: string | null;
  record: Rec;
}

export interface RetailerEntry {
  id: string;
  /** Commercial display name (see retailerDisplayName). */
  name: string;
  /** Registered legal name as published in ModoValle/data. */
  legalName: string;
  website: string | null;
  record: Rec;
  electricityTariffs: TariffEntry[];
  gasTariffs: TariffEntry[];
}

export interface CatalogIndex {
  commit: string;
  commitDate: string | null;
  retailersById: Map<string, RetailerEntry>;
  retailersWithTariffs: RetailerEntry[];
  electricityTariffs: TariffEntry[];
  gasTariffs: TariffEntry[];
}

function obj(v: unknown): Rec | null {
  return typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Rec) : null;
}

function str(v: unknown): string | null {
  return typeof v === "string" && v.trim() !== "" ? v.trim() : null;
}

function num(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

const LEGAL_SUFFIX_RE =
  /[\s,]+(?:S\.?\s?L\.?\s?U\.?|S\.?\s?A\.?\s?U\.?|S\.?\s?L\.?\s?L\.?|S\.?\s?R\.?\s?L\.?|S\.?\s?C\.?\s?C\.?\s?L\.?|S\.?\s?C\.?\s?V\.?|S\.?\s?C\.?\s?L\.?|S\.?\s?L\.?|S\.?\s?A\.?|S\.?\s?C\.?|S\.?\s?COOP\.?(?:\s?V\.?|\s?AND\.?|\s?GALEGA)?|SOC(?:IEDAD)?\.?\s?COOP(?:ERATIVA)?\.?(?:\s?\w+\.?)?|COOP\.?\s?V\.?|UNIPERSONAL)\.?\s*$/i;
const LOWER_WORDS = new Set(["de", "del", "la", "las", "el", "los", "y", "e", "i", "en", "a"]);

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
 * in order: the only listed brand, the brand implied by the retailer id when it differs
 * from the legal name, or the legal name without its suffix in title case.
 */
export function retailerDisplayName(record: Rec, id: string): string {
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

export function hubPath(locale: Locale, supply?: Supply): string {
  if (locale === "es") {
    if (!supply) return "/tarifas/";
    return supply === "electricity" ? "/tarifas/luz/" : "/tarifas/gas/";
  }
  if (!supply) return "/en/tariffs/";
  return supply === "electricity" ? "/en/tariffs/electricity/" : "/en/tariffs/gas/";
}

export function retailerPath(locale: Locale, retailerId: string): string {
  return locale === "es" ? `/comercializadoras/${retailerId}/` : `/en/retailers/${retailerId}/`;
}

export function tariffPath(
  locale: Locale,
  supply: Supply,
  retailerId: string,
  tariffId: string,
): string {
  return `${hubPath(locale, supply)}${retailerId}/${tariffId}/`;
}

export function buildCatalogIndex(bundle: CatalogBundle): CatalogIndex {
  const retailersById = new Map<string, RetailerEntry>();
  for (const { record } of bundle.retailers) {
    const id = str(record.id);
    if (!id) continue;
    retailersById.set(id, {
      id,
      name: retailerDisplayName(record, id),
      legalName: str(record.name) ?? id,
      website: str(record.website),
      record,
      electricityTariffs: [],
      gasTariffs: [],
    });
  }

  const parseTariff = (supply: Supply, file: string, record: Rec): TariffEntry | null => {
    const retailerId = str(record.retailer_id);
    const tariffId = str(record.tariff_id);
    if (!retailerId || !tariffId) return null;
    return {
      supply,
      file,
      retailerId,
      tariffId,
      name: str(record.name) ?? tariffId,
      brand: str(record.brand),
      record,
    };
  };

  const electricityTariffs: TariffEntry[] = [];
  for (const { file, record } of bundle.tariffs ?? []) {
    const entry = parseTariff("electricity", file, record);
    if (!entry) continue;
    electricityTariffs.push(entry);
    const r = retailersById.get(entry.retailerId);
    if (r) r.electricityTariffs.push(entry);
  }

  const gasTariffs: TariffEntry[] = [];
  for (const { file, record } of bundle.gas_tariffs ?? []) {
    const entry = parseTariff("gas", file, record);
    if (!entry) continue;
    gasTariffs.push(entry);
    const r = retailersById.get(entry.retailerId);
    if (r) r.gasTariffs.push(entry);
  }

  const byName = (a: TariffEntry, b: TariffEntry) =>
    a.retailerId.localeCompare(b.retailerId, "en") || a.name.localeCompare(b.name, "es");
  electricityTariffs.sort(byName);
  gasTariffs.sort(byName);

  const retailersWithTariffs: RetailerEntry[] = [];
  for (const r of retailersById.values()) {
    r.electricityTariffs.sort((a, b) => a.name.localeCompare(b.name, "es"));
    r.gasTariffs.sort((a, b) => a.name.localeCompare(b.name, "es"));
    if (r.electricityTariffs.length > 0 || r.gasTariffs.length > 0) {
      retailersWithTariffs.push(r);
    }
  }
  retailersWithTariffs.sort((a, b) => a.name.localeCompare(b.name, "es"));

  return {
    commit: bundle.source.commit ?? bundle.source.ref ?? "main",
    commitDate: bundle.source.commit_date,
    retailersById,
    retailersWithTariffs,
    electricityTariffs,
    gasTariffs,
  };
}

function fmtNum(n: number | null, locale: Locale, maxDigits = 6): string {
  if (n === null) return "—";
  const s = n.toFixed(maxDigits).replace(/0+$/, "").replace(/\.$/, "");
  const parts = s.split(".");
  if (parts[1] && parts[1].length < 2) parts[1] = parts[1].padEnd(2, "0");
  return locale === "es" ? parts.join(",") : parts.join(".");
}

function fmtDate(iso: string | null, locale: Locale): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return d.toLocaleDateString(locale === "es" ? "es-ES" : "en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

const KNOWN_INDICES = new Set(["OMIE", "MIBGAS", "PVPC"]);

function knownIndexName(indexed: Rec | null): string | null {
  const raw = str(indexed?.index);
  return raw && KNOWN_INDICES.has(raw) ? raw : null;
}

function energyPeriodsLabel(ep: string | null, locale: Locale): string {
  if (locale === "es") {
    if (ep === "hourly") return "Precio horario (24h)";
    if (ep === "p1p2p3") return "3 periodos (P1, P2, P3)";
    if (ep === "single") return "Precio único (24h)";
    if (ep === "own_bands") return "Tramos propios";
    return "—";
  }
  if (ep === "hourly") return "Hourly price (24h)";
  if (ep === "p1p2p3") return "3 periods (P1, P2, P3)";
  if (ep === "single") return "Single price (24h)";
  if (ep === "own_bands") return "Custom time bands";
  return "—";
}

function pricingLabel(t: Rec, locale: Locale): string {
  const pt = str(t.pricing_type);
  const idx = knownIndexName(obj(t.indexed));
  if (locale === "es") {
    if (pt === "fixed") return "Precio fijo";
    if (pt === "time_of_use") return "Fija por tramos (3 periodos)";
    if (pt === "indexed") return idx ? "Indexada (" + idx + ")" : "Indexada";
    if (pt === "flat_fee") return "Tarifa plana";
    if (pt === "regulated_tur") return "Regulada (TUR)";
    return "Sin especificar";
  }
  if (pt === "fixed") return "Fixed price";
  if (pt === "time_of_use") return "Time of use (3 periods)";
  if (pt === "indexed") return idx ? "Indexed (" + idx + ")" : "Indexed";
  if (pt === "flat_fee") return "Flat fee";
  if (pt === "regulated_tur") return "Regulated (TUR)";
  return "Unspecified";
}

function taxBasisLabel(t: Rec, locale: Locale): string {
  const tx = obj(t.taxes);
  const pit = tx?.prices_include_taxes;
  if (locale === "es") {
    if (pit === false) return "Sin impuestos";
    if (pit === "selectable") return "Sin impuestos (conmutador en web)";
    if (pit === "both") return "Sin impuestos (ambos en web)";
    if (pit === true) return "Con impuestos";
    return "Impuestos no especificados";
  }
  if (pit === false) return "Ex-tax";
  if (pit === "selectable") return "Ex-tax (toggle on site)";
  if (pit === "both") return "Ex-tax (both shown)";
  if (pit === true) return "Taxes included";
  return "Tax basis not stated";
}

/** Lock-in fragment for meta descriptions, or null when lock-in is not published. */
function lockInSnippet(t: Rec, locale: Locale): string | null {
  const perm = obj(t.lock_in)?.permanence;
  if (perm !== true && perm !== false) return null;
  return lockInLabel(t, locale).toLowerCase();
}

function lockInLabel(t: Rec, locale: Locale): string {
  const l = obj(t.lock_in);
  const perm = l?.permanence;
  const months = num(l?.duration_months);
  if (locale === "es") {
    if (perm === false) return "Sin permanencia";
    if (perm === true) return months !== null ? `${months} meses` : "Con permanencia";
    return "No publicada";
  }
  if (perm === false) return "No lock-in";
  if (perm === true) return months !== null ? `${months} months` : "Lock-in applies";
  return "Not published";
}

function powerUnitLabel(u: string | null, locale: Locale): string {
  if (u === "eur_kw_day") return locale === "es" ? "€/kW·día" : "€/kW·day";
  if (u === "eur_kw_month") return locale === "es" ? "€/kW·mes" : "€/kW·month";
  if (u === "eur_kw_year") return locale === "es" ? "€/kW·año" : "€/kW·year";
  if (u === "eur_kw_no_period") return "€/kW";
  return "";
}

function feeUnitLabel(u: string | null, locale: Locale): string {
  if (u === "eur_month") return locale === "es" ? "€/mes" : "€/month";
  if (u === "eur_day") return locale === "es" ? "€/día" : "€/day";
  if (u === "eur_year") return locale === "es" ? "€/año" : "€/year";
  if (u === "eur_kwh") return "€/kWh";
  return "";
}

function safeJsonLd(data: unknown): string {
  return JSON.stringify(data).replaceAll("<", "\u003c");
}

interface PageShellOpts {
  locale: Locale;
  title: string;
  description: string;
  esPath: string;
  enPath: string;
  assetsHtml: string;
  jsonLd: unknown[];
  mainHtml: string;
}

function renderCatalogShell(opts: PageShellOpts): string {
  const t = STRINGS[opts.locale];
  const canonicalPath = opts.locale === "es" ? opts.esPath : opts.enPath;
  const canonicalUrl = SITE_URL + canonicalPath;
  const esUrl = SITE_URL + opts.esPath;
  const enUrl = SITE_URL + opts.enPath;
  const home = localePath(opts.locale);

  const esCurrent = opts.locale === "es" ? ' aria-current="true"' : "";
  const enCurrent = opts.locale === "en" ? ' aria-current="true"' : "";
  const langSwitch = `<nav class="lang-switch" aria-label="${t.langSwitcherLabel}"><ul><li><a href="${opts.esPath}" lang="es" hreflang="es"${esCurrent}>ES<span class="visually-hidden"> · ${t.langNames.es}</span></a></li><li><a href="${opts.enPath}" lang="en" hreflang="en"${enCurrent}>EN<span class="visually-hidden"> · ${t.langNames.en}</span></a></li></ul></nav>`;

  const ldScripts = opts.jsonLd
    .map((block) => `    <script type="application/ld+json">${safeJsonLd(block)}</script>`)
    .join("\n");

  return `<!doctype html>
<html lang="${t.htmlLang}">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(opts.title)}</title>
    <meta name="description" content="${escapeHtml(opts.description)}" />
    ${renderSocialMeta({ locale: opts.locale, title: opts.title, description: opts.description, url: canonicalUrl })}
    <link rel="canonical" href="${canonicalUrl}" />
    <link rel="alternate" hreflang="es" href="${esUrl}" />
    <link rel="alternate" hreflang="en" href="${enUrl}" />
    <link rel="alternate" hreflang="x-default" href="${esUrl}" />
    <link rel="icon" href="/favicon.ico" sizes="16x16 32x32 48x48" />
    <link rel="icon" href="/favicon-32.png" type="image/png" sizes="32x32" />
    <link rel="icon" href="/favicon-48.png" type="image/png" sizes="48x48" />
    <link rel="icon" href="/favicon-96.png" type="image/png" sizes="96x96" />
    <link rel="icon" href="/icon.svg" type="image/svg+xml" />
    <link rel="apple-touch-icon" href="/apple-touch-icon.png" sizes="180x180" />
    ${opts.assetsHtml}
${ldScripts}
  </head>
  <body class="page-catalog">
    <a class="skip-link" href="#main">${t.skip}</a>
    <header class="site-header">
      <div class="container-wide header-inner">
        <a class="brand" href="${home}" aria-label="${t.home}">
          <img class="brand-mark" src="/icon.svg" alt="" width="28" height="28" />
          <span class="wordmark"><strong>modo</strong>valle</span>
        </a>
        ${langSwitch}
      </div>
    </header>

    <main id="main" class="container-wide">
${opts.mainHtml}
    </main>

    <footer class="site-footer">
      <div class="container-wide footer-inner">
        <p class="footer-meta"><a href="${DATA_LICENSE_URL}">${t.footerLicense}</a> · ${t.footerDaily} · <a href="/llms.txt">llms.txt</a> · <a href="${X_ACCOUNT_URL}">X<span class="visually-hidden"> (${X_ACCOUNT_HANDLE})</span></a></p>
        <p class="footer-disclaimer">${t.disclaimer}</p>
        <p class="footer-credit"><a href="https://xavijam.com">by xavijam</a></p>
      </div>
    </footer>
  </body>
</html>
`;
}

function breadcrumbJsonLd(items: { name: string; path: string }[]) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, idx) => ({
      "@type": "ListItem",
      position: idx + 1,
      name: item.name,
      item: SITE_URL + item.path,
    })),
  };
}

function renderSpecRows(rows: [string, string, string][]): string {
  return (
    '<ul class="spec-list">' +
    rows
      .map(
        ([k, v, sub]) =>
          `<li class="spec-row"><span class="spec-key">${escapeHtml(k)}</span><span class="spec-val-wrap"><span class="spec-val">${escapeHtml(v)}</span>${sub ? `<span class="spec-sub">${escapeHtml(sub)}</span>` : ""}</span></li>`,
      )
      .join("") +
    "</ul>"
  );
}

function renderKvRows(rows: [string, string][]): string {
  return (
    '<dl class="kv-list">' +
    rows
      .map(
        ([k, v]) => `<div class="kv-row"><dt>${escapeHtml(k)}</dt><dd>${escapeHtml(v)}</dd></div>`,
      )
      .join("") +
    "</dl>"
  );
}

function renderElectricityModules(
  entry: TariffEntry,
  locale: Locale,
): {
  kpis: { label: string; val: string; sub: string }[];
  modulesHtml: string;
  headlinePrice: string | null;
  offerPrice: number | null;
} {
  const t = entry.record;
  const es = locale === "es";
  const tx = obj(t.taxes);
  const exTax = obj(tx?.ex_tax);
  const energy = obj(exTax?.energy_price_eur_kwh) ?? obj(t.energy_price_eur_kwh) ?? {};
  const power = obj(exTax?.power_price) ?? obj(t.power_price) ?? {};
  const p1E = num(energy.p1);
  const p2E = num(energy.p2);
  const p3E = num(energy.p3);
  const p1P = num(power.p1);
  const p2P = num(power.p2);
  const pUnit = str(power.unit);
  const pUnitStr = powerUnitLabel(pUnit, locale);
  const exSub = es ? "sin impuestos" : "ex-tax";
  const pt = str(t.pricing_type);
  const indexed = obj(t.indexed);
  const flatFee = obj(t.flat_fee);
  const fees = Array.isArray(t.fees) ? t.fees.map(obj).filter((f): f is Rec => f !== null) : [];
  const sc = obj(t.surplus_compensation);
  const hasSurplus = sc?.offered === true;
  const vb = obj(sc?.virtual_battery);
  const hasVB = vb?.offered === true;

  // Energy rows
  const energyRows: [string, string, string][] = [];
  let headlinePrice: string | null = null;
  let offerPrice: number | null = null;
  let kpiEnergy = {
    label: es ? "Energía" : "Energy",
    val: "—",
    sub: es ? "no publicado" : "not published",
  };

  if (pt === "indexed") {
    const idxName = knownIndexName(indexed) ?? (es ? "Mercado mayorista" : "Wholesale market");
    const margin = num(indexed?.margin_eur_kwh);
    energyRows.push([es ? "Índice de referencia" : "Reference index", idxName, ""]);
    energyRows.push([
      es ? "Margen de gestión" : "Management margin",
      margin !== null
        ? `${fmtNum(margin, locale, 6)} €/kWh`
        : es
          ? "No publicado"
          : "Not published",
      margin !== null ? exSub : "",
    ]);
    energyRows.push([
      es ? "Estructura" : "Structure",
      energyPeriodsLabel(str(t.energy_periods), locale),
      "",
    ]);
    kpiEnergy = {
      label: es ? "Energía" : "Energy",
      val: margin !== null ? `+${fmtNum(margin, locale, 4)} €` : idxName,
      sub:
        margin !== null
          ? es
            ? `margen sobre ${idxName} /kWh`
            : `margin over ${idxName} /kWh`
          : es
            ? "precio indexado"
            : "indexed pricing",
    };
  } else if (pt === "flat_fee") {
    const monthly = num(flatFee?.monthly_fee);
    energyRows.push([
      es ? "Cuota plana mensual" : "Monthly flat fee",
      monthly !== null
        ? `${fmtNum(monthly, locale, 2)} ${feeUnitLabel("eur_month", locale)}`
        : es
          ? "Personalizada"
          : "Custom",
      "",
    ]);
    kpiEnergy = {
      label: es ? "Tarifa plana" : "Flat fee",
      val: monthly !== null ? `${fmtNum(monthly, locale, 2)} €` : es ? "Personalizada" : "Custom",
      sub: es ? "cuota mensual" : "monthly fee",
    };
    offerPrice = monthly;
  } else if (str(t.energy_periods) === "single" || (p1E !== null && p2E === null && p3E === null)) {
    energyRows.push([
      es ? "Precio único 24 horas" : "Single 24h price",
      p1E !== null ? `${fmtNum(p1E, locale, 5)} €/kWh` : "—",
      p1E !== null ? exSub : "",
    ]);
    if (p1E !== null) {
      headlinePrice = `${fmtNum(p1E, locale, 5)} €/kWh`;
      offerPrice = p1E;
      kpiEnergy = {
        label: es ? "Energía" : "Energy",
        val: `${fmtNum(p1E, locale, 5)} €`,
        sub: es ? "por kWh · 24h sin imp." : "per kWh · 24h ex-tax",
      };
    }
  } else {
    energyRows.push([
      es ? "P1 · Punta" : "P1 · Peak",
      p1E !== null ? `${fmtNum(p1E, locale, 6)} €/kWh` : "—",
      p1E !== null ? exSub : "",
    ]);
    energyRows.push([
      es ? "P2 · Llano" : "P2 · Flat",
      p2E !== null ? `${fmtNum(p2E, locale, 6)} €/kWh` : "—",
      p2E !== null ? exSub : "",
    ]);
    energyRows.push([
      es ? "P3 · Valle" : "P3 · Off-peak",
      p3E !== null ? `${fmtNum(p3E, locale, 6)} €/kWh` : "—",
      p3E !== null ? exSub : "",
    ]);
    if (p1E !== null && p3E !== null) {
      headlinePrice = `${fmtNum(p3E, locale, 4)}–${fmtNum(p1E, locale, 4)} €/kWh`;
      offerPrice = p3E;
      kpiEnergy = {
        label: es ? "Energía" : "Energy",
        val: `${fmtNum(p3E, locale, 3)}–${fmtNum(p1E, locale, 3)} €`,
        sub: es ? "valle a punta /kWh sin imp." : "off-peak to peak /kWh",
      };
    }
  }

  const powerRows: [string, string, string][] = [
    [
      es ? "P1 · Punta" : "P1 · Peak",
      p1P !== null ? `${fmtNum(p1P, locale, 6)} ${pUnitStr}` : "—",
      p1P !== null ? exSub : "",
    ],
    [
      es ? "P2 · Valle" : "P2 · Off-peak",
      p2P !== null ? `${fmtNum(p2P, locale, 6)} ${pUnitStr}` : "—",
      p2P !== null ? exSub : "",
    ],
  ];

  const kpiPower = {
    label: es ? "Potencia" : "Power",
    val:
      p1P !== null && p2P !== null
        ? p1P === p2P
          ? `${fmtNum(p1P, locale, 5)} €`
          : `${fmtNum(p1P, locale, 4)}/${fmtNum(p2P, locale, 4)} €`
        : "—",
    sub: `P1 / P2 ${pUnitStr}`,
  };

  const firstFee = fees[0];
  const scPrice = num(obj(sc?.price)?.value);
  const kpiThird = firstFee
    ? {
        label: es ? "Cuota" : "Fee",
        val:
          num(firstFee.amount) !== null
            ? `${fmtNum(num(firstFee.amount), locale, 2)} ${feeUnitLabel(str(firstFee.unit), locale)}`
            : es
              ? "Variable"
              : "Variable",
        sub: firstFee.includes_taxes === false ? exSub : "",
      }
    : hasSurplus
      ? {
          label: es ? "Autoconsumo" : "Solar surplus",
          val: scPrice !== null ? `${fmtNum(scPrice, locale, 3)} €/kWh` : es ? "Sí" : "Yes",
          sub: hasVB
            ? es
              ? "excedentes + bat. virtual"
              : "surplus + virtual battery"
            : es
              ? "compensación excedentes"
              : "surplus compensation",
        }
      : {
          label: es ? "Cuotas" : "Fees",
          val: es ? "0,00 €/mes" : "0.00 €/month",
          sub: es ? "sin cuotas adicionales" : "no extra fees",
        };

  const kpiFourth = {
    label: es ? "Permanencia" : "Lock-in",
    val: lockInLabel(t, locale),
    sub: (es ? "revisada " : "checked ") + fmtDate(str(t.checked_at), locale),
  };

  const formulaText = str(indexed?.formula_text);
  const energyCard = `<section class="mod-card"><h2>${es ? "Término de energía" : "Energy term"}</h2>${renderSpecRows(energyRows)}${formulaText ? `<p class="mod-footnote">${escapeHtml(translateNote(formulaText, locale))}</p>` : ""}</section>`;
  const powerCard = `<section class="mod-card"><h2>${es ? "Término de potencia" : "Power term"}</h2>${renderSpecRows(powerRows)}</section>`;

  const blocks: string[] = [`<div class="mod-grid-2">${energyCard}${powerCard}</div>`];

  if (hasSurplus && sc) {
    const scRows: [string, string][] = [
      [
        es ? "Compensación de excedentes" : "Surplus compensation",
        scPrice !== null
          ? `${fmtNum(scPrice, locale, 4)} €/kWh`
          : str(sc.type) === "indexed"
            ? es
              ? "Indexada"
              : "Indexed"
            : es
              ? "Ofrecida (precio no publicado)"
              : "Offered (price not published)",
      ],
      [
        es ? "Límite de compensación" : "Compensation cap",
        str(sc.cap) === "energy_term"
          ? es
            ? "Término de energía"
            : "Energy term"
          : str(sc.cap) === "bill"
            ? es
              ? "Factura (hasta 0 €)"
              : "Bill (down to €0)"
            : str(sc.cap) === "other"
              ? es
                ? "Según condiciones"
                : "See conditions"
              : es
                ? "No especificado"
                : "Not stated",
      ],
    ];
    if (hasVB && vb) {
      scRows.push([
        es ? "Batería virtual" : "Virtual battery",
        str(vb.name) ?? (es ? "Disponible" : "Available"),
      ]);
      const vbCostText = str(obj(vb.cost)?.text);
      if (vbCostText && vbCostText.toLowerCase() !== "not published") {
        scRows.push([
          es ? "Coste batería virtual" : "Virtual battery cost",
          translateNote(vbCostText, locale),
        ]);
      }
      const vbExp = str(vb.expiry);
      if (vbExp)
        scRows.push([es ? "Caducidad del saldo" : "Balance expiry", translateNote(vbExp, locale)]);
      const vbCond = str(vb.conditions);
      if (vbCond)
        scRows.push([
          es ? "Condiciones batería" : "Battery conditions",
          translateNote(vbCond, locale),
        ]);
    }
    const scCond = str(sc.conditions);
    if (scCond)
      scRows.push([
        es ? "Condiciones excedentes" : "Surplus conditions",
        translateNote(scCond, locale),
      ]);
    blocks.push(
      `<section class="mod-card"><h2>${es ? (hasVB ? "Excedentes solares y batería virtual" : "Excedentes solares") : hasVB ? "Solar surplus & virtual battery" : "Solar surplus"}</h2>${renderKvRows(scRows)}</section>`,
    );
  }

  return {
    kpis: [kpiEnergy, kpiPower, kpiThird, kpiFourth],
    modulesHtml: blocks.join("\n"),
    headlinePrice,
    offerPrice,
  };
}

function renderGasModules(
  entry: TariffEntry,
  locale: Locale,
): {
  kpis: { label: string; val: string; sub: string }[];
  modulesHtml: string;
  headlinePrice: string | null;
  offerPrice: number | null;
} {
  const t = entry.record;
  const es = locale === "es";
  const tolls = obj(t.tolls) ?? {};
  const bands: { key: "rl1" | "rl2" | "rl3"; label: string; range: string }[] = [
    { key: "rl1", label: "RL.1", range: es ? "≤ 5.000 kWh/año" : "≤ 5,000 kWh/yr" },
    { key: "rl2", label: "RL.2", range: es ? "5.001 – 15.000 kWh/año" : "5,001–15,000 kWh/yr" },
    { key: "rl3", label: "RL.3", range: es ? "15.001 – 50.000 kWh/año" : "15,001–50,000 kWh/yr" },
  ];

  const tollRows: string[] = [];
  let firstFixed: { val: number; unit: string | null } | null = null;
  let firstVar: number | null = null;
  let firstBandLabel = "";

  for (const b of bands) {
    const raw = obj(tolls[b.key]);
    if (!raw) continue;
    const ex = obj(raw.ex_tax);
    const fixedVal = num(ex?.fixed_term) ?? num(raw.fixed_term);
    const varVal = num(ex?.variable_term_eur_kwh) ?? num(raw.variable_term_eur_kwh);
    const unit = str(raw.fixed_term_unit);
    if (firstFixed === null && fixedVal !== null) {
      firstFixed = { val: fixedVal, unit };
      firstBandLabel = b.label;
    }
    if (firstVar === null && varVal !== null) firstVar = varVal;
    tollRows.push(
      `<tr><td><strong>${b.label}</strong></td><td>${b.range}</td><td class="mono-cell">${fixedVal !== null ? `${fmtNum(fixedVal, locale, 4)} ${feeUnitLabel(unit, locale)}` : "—"}</td><td class="mono-cell">${varVal !== null ? `${fmtNum(varVal, locale, 6)} €/kWh` : "—"}</td></tr>`,
    );
  }

  const effectiveFrom = str(t.effective_from);
  const effectiveUntil = str(t.effective_until);
  const indexed = obj(t.indexed);
  const formulaText = str(indexed?.formula_text);

  const kpis = [
    {
      label: es ? "Término variable" : "Variable term",
      val: firstVar !== null ? `${fmtNum(firstVar, locale, 5)} €` : pricingLabel(t, locale),
      sub:
        firstVar !== null
          ? `${firstBandLabel || "RL.1"} /kWh · ${es ? "sin imp." : "ex-tax"}`
          : es
            ? "según índice"
            : "indexed",
    },
    {
      label: es ? "Término fijo" : "Fixed term",
      val: firstFixed !== null ? `${fmtNum(firstFixed.val, locale, 2)} €` : "—",
      sub:
        firstFixed !== null
          ? `${firstBandLabel} ${feeUnitLabel(firstFixed.unit, locale)}`
          : es
            ? "no publicado"
            : "not published",
    },
    {
      label: es ? "Vigencia" : "Effective",
      val: effectiveFrom ? fmtDate(effectiveFrom, locale) : pricingLabel(t, locale),
      sub: effectiveUntil
        ? (es ? "hasta " : "until ") + fmtDate(effectiveUntil, locale)
        : taxBasisLabel(t, locale),
    },
    {
      label: es ? "Permanencia" : "Lock-in",
      val: lockInLabel(t, locale),
      sub: (es ? "revisada " : "checked ") + fmtDate(str(t.checked_at), locale),
    },
  ];

  const tableHtml =
    tollRows.length > 0
      ? `<section class="mod-card"><h2>${es ? "Precios por peaje de acceso (RL.1 – RL.3)" : "Prices by access toll (RL.1–RL.3)"}</h2><table class="toll-table"><thead><tr><th>${es ? "Peaje" : "Toll"}</th><th>${es ? "Consumo anual" : "Annual usage"}</th><th class="mono-cell">${es ? "Término fijo" : "Fixed term"}</th><th class="mono-cell">${es ? "Término variable" : "Variable term"}</th></tr></thead><tbody>${tollRows.join("")}</tbody></table>${formulaText ? `<p class="mod-footnote">${escapeHtml(translateNote(formulaText, locale))}</p>` : ""}</section>`
      : formulaText
        ? `<section class="mod-card"><h2>${es ? "Fórmula de precio" : "Pricing formula"}</h2><p class="cond-text">${escapeHtml(translateNote(formulaText, locale))}</p></section>`
        : "";

  const headlinePrice = firstVar !== null ? `${fmtNum(firstVar, locale, 5)} €/kWh` : null;
  return { kpis, modulesHtml: tableHtml, headlinePrice, offerPrice: firstVar };
}

export function renderTariffPage(
  entry: TariffEntry,
  index: CatalogIndex,
  locale: Locale,
  assetsHtml: string,
): string {
  const es = locale === "es";
  const t = entry.record;
  const retailer = index.retailersById.get(entry.retailerId);
  const retailerName = retailer?.name ?? entry.retailerId;
  const esPath = tariffPath("es", entry.supply, entry.retailerId, entry.tariffId);
  const enPath = tariffPath("en", entry.supply, entry.retailerId, entry.tariffId);
  const supplyLabel = entry.supply === "electricity" ? (es ? "Luz" : "Electricity") : "Gas";

  const supplyPart =
    entry.supply === "electricity"
      ? renderElectricityModules(entry, locale)
      : renderGasModules(entry, locale);

  const blocks: string[] = [];

  // Dual bundle callout
  const bundle = obj(t.bundle);
  if (bundle && str(bundle.kind) === "electricity_gas") {
    const baseName = str(bundle.base_tariff_name);
    const note = str(bundle.price_note);
    blocks.push(
      `<div class="bundle-banner"><strong>${es ? "Tarifa combinada luz + gas:" : "Dual electricity + gas bundle:"}</strong> ${
        es
          ? `requiere contratar ambos suministros con ${escapeHtml(retailerName)}${baseName ? ` (base: ${escapeHtml(baseName)})` : ""}.`
          : `requires contracting both electricity and gas with ${escapeHtml(retailerName)}${baseName ? ` (base: ${escapeHtml(baseName)})` : ""}.`
      }${note ? " " + escapeHtml(translateNote(note, locale)) : ""}</div>`,
    );
  }

  blocks.push(supplyPart.modulesHtml);

  // Fees
  const fees = Array.isArray(t.fees) ? t.fees.map(obj).filter((f): f is Rec => f !== null) : [];
  if (fees.length > 0) {
    const feeRows: [string, string, string][] = fees.map((f) => {
      const fName = translateNote(str(f.name) ?? (es ? "Cuota" : "Fee"), locale);
      const fCond = str(f.condition);
      const label = fCond ? `${fName} (${translateNote(fCond, locale)})` : fName;
      const amt = num(f.amount);
      const val =
        amt !== null ? `${fmtNum(amt, locale, 2)} ${feeUnitLabel(str(f.unit), locale)}` : "—";
      const sub =
        f.includes_taxes === false
          ? es
            ? "sin impuestos"
            : "ex-tax"
          : f.includes_taxes === true
            ? es
              ? "con impuestos"
              : "incl. tax"
            : "";
      return [label, val, sub];
    });
    blocks.push(
      `<section class="mod-card"><h2>${es ? "Cuotas" : "Fees"}</h2>${renderSpecRows(feeRows)}</section>`,
    );
  }

  // Intro offer
  const intro = obj(t.intro_offer);
  if (intro) {
    const introRows: [string, string][] = [];
    if (num(intro.months) !== null) {
      introRows.push([
        es ? "Duración" : "Duration",
        `${num(intro.months)} ${es ? "meses" : "months"}`,
      ]);
    }
    const introCond = str(intro.conditions);
    if (introCond)
      introRows.push([es ? "Condiciones" : "Conditions", translateNote(introCond, locale)]);
    if (introRows.length > 0) {
      blocks.push(
        `<section class="mod-card"><h2>${es ? "Oferta de bienvenida" : "Introductory offer"}</h2>${renderKvRows(introRows)}</section>`,
      );
    }
  }

  // Extras
  const extras = Array.isArray(t.extras)
    ? t.extras.map(obj).filter((e): e is Rec => e !== null)
    : [];
  if (extras.length > 0) {
    const list = extras
      .map((ex) => {
        const name = translateNote(str(ex.name) ?? "", locale);
        const costText = str(obj(ex.cost)?.text);
        const cond = str(ex.condition);
        const rest: string[] = [];
        if (costText && costText.toLowerCase() !== "not published") {
          rest.push(translateNote(costText, locale));
        }
        if (cond) rest.push(translateNote(cond, locale));
        return `<li><strong>${escapeHtml(name)}</strong>${rest.length > 0 ? " — " + escapeHtml(rest.join(". ")) : ""}</li>`;
      })
      .join("");
    blocks.push(
      `<section class="mod-card"><h2>${es ? "Servicios, descuentos y requisitos" : "Extras, discounts & requirements"}</h2><ul class="note-list">${list}</ul></section>`,
    );
  }

  // Price notes
  const notes = Array.isArray(t.price_notes)
    ? t.price_notes.map(obj).filter((n): n is Rec => n !== null)
    : [];
  if (notes.length > 0) {
    const list = notes
      .map((n) => str(n.text))
      .filter((txt): txt is string => txt !== null)
      .map((txt) => `<li>${escapeHtml(translateNote(txt, locale))}</li>`)
      .join("");
    if (list) {
      blocks.push(
        `<section class="mod-card"><h2>${es ? "Notas sobre precios" : "Price notes"}</h2><ul class="note-list">${list}</ul></section>`,
      );
    }
  }

  // Conditions
  const condRows: [string, string][] = [
    [es ? "Permanencia" : "Lock-in", lockInLabel(t, locale)],
    [
      es ? "Peaje de acceso" : "Access toll",
      entry.supply === "electricity" ? (str(t.access_tariff) ?? "2.0TD") : "RL.1 – RL.3",
    ],
    [es ? "Impuestos en tabla" : "Tax basis", taxBasisLabel(t, locale)],
  ];
  const condText = str(t.conditions);
  const unusualReason = t.unusual === true ? str(t.unusual_reason) : null;
  blocks.push(
    `<section class="mod-card"><h2>${es ? "Condiciones" : "Conditions"}</h2>${renderKvRows(condRows)}${
      condText
        ? `<p class="cond-text" style="margin-top:0.75rem">${escapeHtml(translateNote(condText, locale))}</p>`
        : ""
    }${
      unusualReason
        ? `<p class="mod-footnote"><strong>${es ? "Nota de revisión:" : "Review note:"}</strong> ${escapeHtml(translateNote(unusualReason, locale))}</p>`
        : ""
    }</section>`,
  );

  // Source & MCP strip
  const officialUrl = str(t.url);
  const githubUrl = `${DATA_REPO_URL}/blob/${index.commit}/tariffs/${entry.file}`;
  const evUrls = new Set(
    (Array.isArray(t.evidence) ? t.evidence : [])
      .map((e) => str(obj(e)?.url))
      .filter((u): u is string => u !== null),
  );
  const mcpTool = entry.supply === "electricity" ? "get_electricity_tariff" : "get_gas_tariff";
  blocks.push(
    `<div class="source-strip"><div><strong>${es ? "Fuente:" : "Source:"}</strong> ${
      officialUrl
        ? `<a href="${escapeHtml(officialUrl)}">${es ? "Web oficial" : "Official page"}</a> · `
        : ""
    }<a href="${escapeHtml(githubUrl)}">${es ? "JSON en ModoValle/data" : "JSON in ModoValle/data"}</a> (${evUrls.size} ${
      es
        ? evUrls.size === 1
          ? "evidencia"
          : "evidencias"
        : evUrls.size === 1
          ? "evidence link"
          : "evidence links"
    })</div><div>MCP: <code>${mcpTool}("${escapeHtml(entry.retailerId)}", "${escapeHtml(entry.tariffId)}")</code></div></div>`,
  );

  // Sibling tariffs from same retailer (internal links)
  const siblings = [
    ...(retailer?.electricityTariffs ?? []),
    ...(retailer?.gasTariffs ?? []),
  ].filter((other) => !(other.supply === entry.supply && other.tariffId === entry.tariffId));
  if (siblings.length > 0) {
    const items = siblings
      .slice(0, 12)
      .map((s) => {
        const sLabel = s.supply === "electricity" ? (es ? "Luz" : "Electricity") : "Gas";
        return `<li class="dir-item"><a href="${tariffPath(locale, s.supply, s.retailerId, s.tariffId)}">${escapeHtml(s.name)}</a><span class="dir-meta">${sLabel} · ${escapeHtml(pricingLabel(s.record, locale))}</span></li>`;
      })
      .join("");
    blocks.push(
      `<section class="mod-card"><h2>${es ? `Otras tarifas de ${escapeHtml(retailerName)}` : `Other tariffs from ${escapeHtml(retailerName)}`}</h2><ul class="dir-list">${items}</ul><p class="mod-footnote"><a href="${retailerPath(locale, entry.retailerId)}">${es ? "Ver ficha completa de la comercializadora" : "View full retailer page"}</a> · <a href="${hubPath(locale, entry.supply)}">${es ? `Todas las tarifas de ${supplyLabel.toLowerCase()}` : `All ${supplyLabel.toLowerCase()} tariffs`}</a></p></section>`,
    );
  }

  const kpiHtml =
    '<div class="kpi-strip">' +
    supplyPart.kpis
      .map(
        (k) =>
          `<div class="kpi-cell"><div class="kpi-label">${escapeHtml(k.label)}</div><div class="kpi-val">${escapeHtml(k.val)}</div><div class="kpi-sub">${escapeHtml(k.sub)}</div></div>`,
      )
      .join("") +
    "</div>";

  const mainHtml = `      <p class="breadcrumb"><a href="${localePath(locale)}">Modo Valle</a><span>/</span><a href="${hubPath(locale, entry.supply)}">${supplyLabel}</a><span>/</span><a href="${retailerPath(locale, entry.retailerId)}">${escapeHtml(retailerName)}</a></p>
      <div class="tariff-hero">
        <h1 class="tariff-title">${escapeHtml(entry.name)}</h1>
        <p class="tariff-retailer"><a href="${retailerPath(locale, entry.retailerId)}">${escapeHtml(retailerName)}</a>${entry.brand ? " · " + escapeHtml(entry.brand) : ""}</p>
        <div class="badge-row">
          <span class="tag tag-solid">${supplyLabel} · ${entry.supply === "electricity" ? escapeHtml(str(t.access_tariff) ?? "2.0TD") : "RL.1–RL.3"}</span>
          <span class="tag">${escapeHtml(pricingLabel(t, locale))}</span>
          <span class="tag">${escapeHtml(taxBasisLabel(t, locale))}</span>
          ${bundle && str(bundle.kind) === "electricity_gas" ? `<span class="tag tag-solid">${es ? "Requiere luz + gas" : "Requires electricity + gas"}</span>` : ""}
        </div>
      </div>
      ${kpiHtml}
      ${blocks.join("\n")}`;

  const checkedDate = str(t.checked_at);
  const title = es
    ? `${entry.name} de ${retailerName} (${supplyLabel}) · Modo Valle`
    : `${entry.name} by ${retailerName} (${supplyLabel}) · Modo Valle`;
  const lockSnippet = lockInSnippet(t, locale);
  const lockFragment = lockSnippet ? `, ${lockSnippet}` : "";
  const priceSnippet = supplyPart.headlinePrice ? ` ${supplyPart.headlinePrice}, ` : " ";
  const description = es
    ? `Tarifa de ${supplyLabel.toLowerCase()} ${entry.name} de ${retailerName}:${priceSnippet}${pricingLabel(t, locale)}${lockFragment}.${checkedDate ? ` Datos revisados el ${fmtDate(checkedDate, locale)}.` : ""}`
    : `${supplyLabel} tariff ${entry.name} by ${retailerName}:${priceSnippet}${pricingLabel(t, locale)}${lockFragment}.${checkedDate ? ` Checked on ${fmtDate(checkedDate, locale)}.` : ""}`;

  const productLd: Rec = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: `${entry.name} — ${retailerName}`,
    category:
      entry.supply === "electricity"
        ? "Electricity tariff (2.0TD)"
        : "Natural gas tariff (RL.1-RL.3)",
    brand: { "@type": "Organization", name: entry.brand ?? retailerName },
    offers: {
      "@type": "Offer",
      priceCurrency: "EUR",
      ...(supplyPart.offerPrice !== null ? { price: supplyPart.offerPrice } : {}),
      seller: { "@type": "Organization", name: retailerName },
      url: SITE_URL + (es ? esPath : enPath),
      ...(checkedDate ? { dateModified: checkedDate } : {}),
    },
  };

  return renderCatalogShell({
    locale,
    title,
    description,
    esPath,
    enPath,
    assetsHtml,
    jsonLd: [
      breadcrumbJsonLd([
        { name: "Modo Valle", path: localePath(locale) },
        { name: supplyLabel, path: hubPath(locale, entry.supply) },
        { name: retailerName, path: retailerPath(locale, entry.retailerId) },
        { name: entry.name, path: es ? esPath : enPath },
      ]),
      productLd,
    ],
    mainHtml,
  });
}

export function renderRetailerPage(
  retailer: RetailerEntry,
  locale: Locale,
  assetsHtml: string,
): string {
  const es = locale === "es";
  const esPath = retailerPath("es", retailer.id);
  const enPath = retailerPath("en", retailer.id);

  const renderGroup = (title: string, list: TariffEntry[]) => {
    if (list.length === 0) return "";
    const items = list
      .map(
        (item) =>
          `<li class="dir-item"><a href="${tariffPath(locale, item.supply, item.retailerId, item.tariffId)}">${escapeHtml(item.name)}</a><span class="dir-meta">${escapeHtml(pricingLabel(item.record, locale))} · ${escapeHtml(lockInLabel(item.record, locale))}</span></li>`,
      )
      .join("");
    return `<section class="mod-card"><h2>${title} (${list.length})</h2><ul class="dir-list">${items}</ul></section>`;
  };

  const total = retailer.electricityTariffs.length + retailer.gasTariffs.length;
  const mainHtml = `      <p class="breadcrumb"><a href="${localePath(locale)}">Modo Valle</a><span>/</span><a href="${hubPath(locale)}">${es ? "Tarifas" : "Tariffs"}</a><span>/</span>${escapeHtml(retailer.name)}</p>
      <div class="tariff-hero">
        <h1 class="tariff-title">${escapeHtml(retailer.name)}</h1>
        ${retailer.legalName !== retailer.name ? `<p class="tariff-retailer">${es ? "Razón social" : "Legal name"}: ${escapeHtml(retailer.legalName)}</p>` : ""}
        <p class="tariff-retailer">${
          es
            ? `${total} ${total === 1 ? "tarifa publicada" : "tarifas publicadas"} (${retailer.electricityTariffs.length} de luz, ${retailer.gasTariffs.length} de gas).`
            : `${total} published ${total === 1 ? "tariff" : "tariffs"} (${retailer.electricityTariffs.length} electricity, ${retailer.gasTariffs.length} gas).`
        }${retailer.website ? ` · <a href="${escapeHtml(retailer.website)}">${es ? "Web oficial" : "Official website"}</a>` : ""}</p>
      </div>
      ${renderGroup(es ? "Tarifas de luz" : "Electricity tariffs", retailer.electricityTariffs)}
      ${renderGroup(es ? "Tarifas de gas" : "Gas tariffs", retailer.gasTariffs)}
      <p class="mod-footnote"><a href="${hubPath(locale)}">${es ? "← Volver al catálogo de tarifas" : "← Back to tariff directory"}</a></p>`;

  const title = es
    ? `Tarifas de ${retailer.name} (luz y gas) · Modo Valle`
    : `${retailer.name} electricity and gas tariffs · Modo Valle`;
  const description = es
    ? `Todas las tarifas domésticas de luz y gas publicadas por ${retailer.name} en España: ${retailer.electricityTariffs.length} de luz y ${retailer.gasTariffs.length} de gas.`
    : `All published Spanish household electricity and gas tariffs from ${retailer.name}: ${retailer.electricityTariffs.length} electricity and ${retailer.gasTariffs.length} gas.`;

  return renderCatalogShell({
    locale,
    title,
    description,
    esPath,
    enPath,
    assetsHtml,
    jsonLd: [
      breadcrumbJsonLd([
        { name: "Modo Valle", path: localePath(locale) },
        { name: es ? "Tarifas" : "Tariffs", path: hubPath(locale) },
        { name: retailer.name, path: es ? esPath : enPath },
      ]),
    ],
    mainHtml,
  });
}

export function renderTariffsHub(index: CatalogIndex, locale: Locale, assetsHtml: string): string {
  const es = locale === "es";
  const esPath = hubPath("es");
  const enPath = hubPath("en");
  const retailersHtml = index.retailersWithTariffs
    .map((r) => {
      const parts: string[] = [];
      if (r.electricityTariffs.length > 0) {
        parts.push(`${r.electricityTariffs.length} ${es ? "luz" : "elec"}`);
      }
      if (r.gasTariffs.length > 0) {
        parts.push(`${r.gasTariffs.length} gas`);
      }
      return `<li class="dir-item"><a href="${retailerPath(locale, r.id)}">${escapeHtml(r.name)}</a><span class="dir-meta">${parts.join(" · ")}</span></li>`;
    })
    .join("");

  const mainHtml = `      <p class="breadcrumb"><a href="${localePath(locale)}">Modo Valle</a><span>/</span>${es ? "Tarifas" : "Tariffs"}</p>
      <div class="tariff-hero">
        <h1 class="tariff-title">${es ? "Catálogo de tarifas de luz y gas" : "Electricity and gas tariff directory"}</h1>
        <p class="tariff-retailer">${
          es
            ? `${index.electricityTariffs.length} tarifas de luz y ${index.gasTariffs.length} de gas de ${index.retailersWithTariffs.length} comercializadoras en España.`
            : `${index.electricityTariffs.length} electricity tariffs and ${index.gasTariffs.length} gas tariffs across ${index.retailersWithTariffs.length} retailers in Spain.`
        }</p>
      </div>
      <div class="hub-cards">
        <a class="hub-card" href="${hubPath(locale, "electricity")}">
          <h2>${es ? "Tarifas de luz (2.0TD)" : "Electricity tariffs (2.0TD)"}</h2>
          <p><span class="num">${index.electricityTariffs.length}</span> ${es ? "tarifas domésticas publicadas" : "published household tariffs"}</p>
        </a>
        <a class="hub-card" href="${hubPath(locale, "gas")}">
          <h2>${es ? "Tarifas de gas (RL.1 – RL.3)" : "Gas tariffs (RL.1–RL.3)"}</h2>
          <p><span class="num">${index.gasTariffs.length}</span> ${es ? "tarifas domésticas y TUR" : "published household & TUR tariffs"}</p>
        </a>
      </div>
      <section class="mod-card">
        <h2>${es ? "Comercializadoras con tarifas publicadas" : "Retailers with published tariffs"} (${index.retailersWithTariffs.length})</h2>
        <ul class="dir-list">${retailersHtml}</ul>
      </section>`;

  return renderCatalogShell({
    locale,
    title: es
      ? "Catálogo de tarifas de luz y gas · Modo Valle"
      : "Electricity and gas tariff directory · Modo Valle",
    description: es
      ? `Consulta ${index.electricityTariffs.length} tarifas de luz y ${index.gasTariffs.length} de gas en España, organizadas por comercializadora, con datos verificados.`
      : `Browse ${index.electricityTariffs.length} electricity tariffs and ${index.gasTariffs.length} gas tariffs in Spain, grouped by retailer, with verified data.`,
    esPath,
    enPath,
    assetsHtml,
    jsonLd: [
      breadcrumbJsonLd([
        { name: "Modo Valle", path: localePath(locale) },
        { name: es ? "Tarifas" : "Tariffs", path: es ? esPath : enPath },
      ]),
    ],
    mainHtml,
  });
}

export function renderSupplyHub(
  index: CatalogIndex,
  supply: Supply,
  locale: Locale,
  assetsHtml: string,
): string {
  const es = locale === "es";
  const esPath = hubPath("es", supply);
  const enPath = hubPath("en", supply);
  const list = supply === "electricity" ? index.electricityTariffs : index.gasTariffs;
  const supplyTitle =
    supply === "electricity"
      ? es
        ? "Tarifas de luz domésticas (2.0TD)"
        : "Household electricity tariffs (2.0TD)"
      : es
        ? "Tarifas de gas natural domésticas (RL.1 – RL.3)"
        : "Household natural gas tariffs (RL.1–RL.3)";

  const byRetailer = new Map<string, TariffEntry[]>();
  for (const item of list) {
    const arr = byRetailer.get(item.retailerId) ?? [];
    arr.push(item);
    byRetailer.set(item.retailerId, arr);
  }

  const sections = [...byRetailer.entries()]
    .map(([rid, items]) => {
      const rName = index.retailersById.get(rid)?.name ?? rid;
      const rows = items
        .map(
          (item) =>
            `<li class="dir-item"><a href="${tariffPath(locale, supply, rid, item.tariffId)}">${escapeHtml(item.name)}</a><span class="dir-meta">${escapeHtml(pricingLabel(item.record, locale))} · ${escapeHtml(lockInLabel(item.record, locale))}</span></li>`,
        )
        .join("");
      return `<section class="mod-card"><h2><a href="${retailerPath(locale, rid)}">${escapeHtml(rName)}</a> (${items.length})</h2><ul class="dir-list">${rows}</ul></section>`;
    })
    .join("\n");

  const mainHtml = `      <p class="breadcrumb"><a href="${localePath(locale)}">Modo Valle</a><span>/</span><a href="${hubPath(locale)}">${es ? "Tarifas" : "Tariffs"}</a><span>/</span>${supply === "electricity" ? (es ? "Luz" : "Electricity") : "Gas"}</p>
      <div class="tariff-hero">
        <h1 class="tariff-title">${supplyTitle}</h1>
        <p class="tariff-retailer">${
          es
            ? `${list.length} tarifas publicadas de ${byRetailer.size} comercializadoras.`
            : `${list.length} published tariffs across ${byRetailer.size} retailers.`
        }</p>
      </div>
      ${sections}`;

  return renderCatalogShell({
    locale,
    title: `${supplyTitle} · Modo Valle`,
    description: es
      ? `Listado completo de ${list.length} ${supply === "electricity" ? "tarifas de luz" : "tarifas de gas"} domésticas en España con precios revisados.`
      : `Complete directory of ${list.length} Spanish household ${supply} tariffs with verified prices.`,
    esPath,
    enPath,
    assetsHtml,
    jsonLd: [
      breadcrumbJsonLd([
        { name: "Modo Valle", path: localePath(locale) },
        { name: es ? "Tarifas" : "Tariffs", path: hubPath(locale) },
        {
          name: supply === "electricity" ? (es ? "Luz" : "Electricity") : "Gas",
          path: es ? esPath : enPath,
        },
      ]),
    ],
    mainHtml,
  });
}

export function renderSitemapXml(index: CatalogIndex): string {
  const pairs: { es: string; en: string; lastmod: string | null }[] = [
    { es: "/", en: "/en/", lastmod: index.commitDate?.slice(0, 10) ?? null },
    { es: hubPath("es"), en: hubPath("en"), lastmod: index.commitDate?.slice(0, 10) ?? null },
    {
      es: hubPath("es", "electricity"),
      en: hubPath("en", "electricity"),
      lastmod: index.commitDate?.slice(0, 10) ?? null,
    },
    {
      es: hubPath("es", "gas"),
      en: hubPath("en", "gas"),
      lastmod: index.commitDate?.slice(0, 10) ?? null,
    },
  ];

  for (const r of index.retailersWithTariffs) {
    pairs.push({
      es: retailerPath("es", r.id),
      en: retailerPath("en", r.id),
      lastmod: str(r.record.checked_at)?.slice(0, 10) ?? index.commitDate?.slice(0, 10) ?? null,
    });
  }

  for (const item of [...index.electricityTariffs, ...index.gasTariffs]) {
    pairs.push({
      es: tariffPath("es", item.supply, item.retailerId, item.tariffId),
      en: tariffPath("en", item.supply, item.retailerId, item.tariffId),
      lastmod: str(item.record.checked_at)?.slice(0, 10) ?? index.commitDate?.slice(0, 10) ?? null,
    });
  }

  const entry = (loc: string, es: string, en: string, lastmod: string | null) =>
    [
      "  <url>",
      `    <loc>${SITE_URL}${loc}</loc>`,
      ...(lastmod ? [`    <lastmod>${lastmod}</lastmod>`] : []),
      `    <xhtml:link rel="alternate" hreflang="es" href="${SITE_URL}${es}" />`,
      `    <xhtml:link rel="alternate" hreflang="en" href="${SITE_URL}${en}" />`,
      `    <xhtml:link rel="alternate" hreflang="x-default" href="${SITE_URL}${es}" />`,
      "  </url>",
    ].join("\n");

  const urls = pairs.flatMap((p) => [
    entry(p.es, p.es, p.en, p.lastmod),
    entry(p.en, p.es, p.en, p.lastmod),
  ]);

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">',
    ...urls,
    "</urlset>",
    "",
  ].join("\n");
}

export function renderRobotsTxt(): string {
  return ["User-agent: *", "Allow: /", "", `Sitemap: ${SITE_URL}/sitemap.xml`, ""].join("\n");
}
