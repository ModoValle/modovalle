/** Build-time rendering of the full page for one locale. */
import { LOCALES, STRINGS, localePath, type Locale } from "./i18n.js";
import { escapeHtml } from "./html.js";
import { BRAND_MARK_SVG, THEME_INIT_SCRIPT, renderThemeToggle } from "./theme.js";
import { renderSocialMeta } from "./social.js";
import { countReviewed, type LoadResult } from "./retailers.js";

const DATA_LICENSE_URL = "https://creativecommons.org/licenses/by/4.0/";
const X_ACCOUNT_URL = "https://x.com/ModoValle";
const X_ACCOUNT_HANDLE = "@ModoValle";

/** Public URL of the remote MCP server. */
export const MCP_URL = "https://mcp.modovalle.app";

/** Rotating home headlines. "{w}" marks the luz/gas (electricity/gas) swap. */
export const HERO_PHRASES: Record<Locale, string[]> = {
  es: [
    "No gastes tokens buscando tarifas de {w}, ya las hemos revisado todas.",
    "Compara tarifas de {w} sin dejar tu teléfono ni tu correo.",
    "El comparador de tarifas de {w} que nunca te llamará a la hora de la siesta.",
    "Todas las tarifas de {w} de España, abiertas y listas para tu IA.",
    "No gastes tokens en buscar las mejores tarifas de {w}, ya lo hemos hecho nosotros.",
  ],
  en: [
    "Don't spend tokens searching for {w} tariffs, we have already reviewed them all.",
    "Compare {w} tariffs without leaving your phone number or your email.",
    "The {w} tariff comparator that will never call you during your afternoon nap.",
    "Every {w} tariff in Spain, open and ready for your AI.",
    "Don't spend tokens looking for the best {w} tariffs, we have already done it for you.",
  ],
};

const HERO_WORDS: Record<Locale, [string, string]> = {
  es: ["luz", "gas"],
  en: ["electricity", "gas"],
};

/** Picks the headline variant before first paint, so there is no flash or layout shift. */
export const HERO_PICK_SCRIPT =
  '<script>(function(){var d=document.documentElement;d.setAttribute("data-hero",String(Math.floor(Math.random()*' +
  String(HERO_PHRASES.es.length) +
  ")))})()<" +
  "/script>";

/** Keeps the English hero as tall as its taller variant so content below it does not move. */
export const HERO_STABLE_SCRIPT =
  "<script>(function(){var h=document.querySelector('.hero');if(!h)return;" +
  "var m=window.matchMedia('(prefers-reduced-motion: reduce)');" +
  "function fit(){h.style.minHeight='';if(m.matches)return;" +
  "var p=null;var ps=h.querySelectorAll('.hero-phrase');" +
  "for(var i=0;i<ps.length;i++){if(getComputedStyle(ps[i]).display!=='none')p=ps[i];}" +
  "if(!p)return;var b=p.querySelector('.swap-words');if(!b)return;" +
  "var old=b.getAttribute('data-word');var oldW=b.style.width;var oldT=b.style.transition;" +
  "b.style.transition='none';b.style.width='';" +
  "b.removeAttribute('data-word');var a=h.getBoundingClientRect().height;" +
  "b.setAttribute('data-word','b');var c=h.getBoundingClientRect().height;" +
  "if(old===null)b.removeAttribute('data-word');else b.setAttribute('data-word',old);" +
  "b.style.width=oldW;b.style.transition=oldT;" +
  "h.style.minHeight=Math.ceil(Math.max(a,c))+'px';}" +
  "fit();window.addEventListener('resize',fit);m.addEventListener('change',fit);" +
  "if(document.fonts&&document.fonts.ready)document.fonts.ready.then(fit);" +
  "})()<" +
  "/script>";

function renderSwap(locale: Locale): string {
  const [a, b] = HERO_WORDS[locale];
  return (
    '<span class="swap"><span class="swap-sr">' +
    a +
    '</span><span class="swap-words" aria-hidden="true"><span class="swap-a">' +
    a +
    '</span><span class="swap-b">' +
    b +
    "</span></span></span>"
  );
}

function renderHero(locale: Locale): string {
  const swap = renderSwap(locale);
  return HERO_PHRASES[locale]
    .map((phrase, i) => {
      const html = phrase
        .split("{w}")
        .map((part) => escapeHtml(part))
        .join(swap);
      return '<p class="hero-phrase" data-hero-phrase="' + String(i) + '">' + html + "</p>";
    })
    .join("\n        ");
}

/** "N tariffs from M retailers in Spain..." line, or "" when the counts are unknown. */
export function realDataLine(result: LoadResult, locale: Locale): string {
  const e = result.electricityTariffs;
  const g = result.gasTariffs;
  const m = result.retailersWithTariffs;
  if (result.status !== "ok" || typeof e !== "number" || typeof g !== "number") return "";
  if (typeof m !== "number" || m <= 0 || e + g <= 0) return "";
  const fmt = (n: number) => n.toLocaleString(locale === "es" ? "es-ES" : "en-GB");
  const es = locale === "es";
  const tariffs = es ? (e + g === 1 ? "tarifa" : "tarifas") : e + g === 1 ? "tariff" : "tariffs";
  const retailers = es
    ? m === 1
      ? "comercializadora"
      : "comercializadoras"
    : m === 1
      ? "retailer"
      : "retailers";
  const first = es
    ? "<strong>" +
      fmt(e + g) +
      " " +
      tariffs +
      "</strong> de <strong>" +
      fmt(m) +
      " " +
      retailers +
      "</strong> en España."
    : "<strong>" +
      fmt(e + g) +
      " " +
      tariffs +
      "</strong> from <strong>" +
      fmt(m) +
      " " +
      retailers +
      "</strong> in Spain.";
  const second = es
    ? "Revisadas a diario, <strong>gratis</strong> y sin comisiones."
    : "Reviewed daily, <strong>free</strong> and commission-free.";
  return '<p class="hero-data">' + first + "<br />" + second + "</p>";
}

function renderEntries(locale: Locale, result: LoadResult): string {
  const es = locale === "es";
  const e = result.electricityTariffs;
  const g = result.gasTariffs;
  const fmt = (n: number) => n.toLocaleString(es ? "es-ES" : "en-GB");
  const hasCounts =
    result.status === "ok" && typeof e === "number" && typeof g === "number" && e + g > 0;
  const tariffsText = hasCounts
    ? es
      ? fmt(e ?? 0) + " de luz y " + fmt(g ?? 0) + " de gas, con sus condiciones publicadas."
      : fmt(e ?? 0) +
        " electricity and " +
        fmt(g ?? 0) +
        " gas tariffs, with their published conditions."
    : es
      ? "Consulta las fichas de cada tarifa y comercializadora."
      : "Browse every tariff and retailer.";
  const arrow = '<span class="home-entry-arrow" aria-hidden="true">→</span>';
  const card = (href: string, title: string, text: string, tag: string) =>
    '        <a class="home-entry" href="' +
    href +
    '"><span class="home-entry-body"><span class="home-entry-title">' +
    escapeHtml(title) +
    tag +
    '</span><span class="home-entry-text">' +
    escapeHtml(text) +
    "</span></span>" +
    arrow +
    "</a>";
  return (
    '<nav class="home-entries" aria-label="' +
    (es ? "Secciones" : "Sections") +
    '">' +
    "\n" +
    card(
      es ? "/comparador/" : "/en/comparator/",
      es ? "Comparador" : "Comparator",
      es
        ? "Mete tu consumo y calcula tu factura anual real."
        : "Enter your usage and estimate your real annual bill.",
      "",
    ) +
    "\n" +
    card(
      es ? "/mcp/" : "/en/mcp/",
      es ? "Úsalo con tu IA" : "Use it with your AI",
      es
        ? "Conéctalo en Cursor, VS Code, Claude, ChatGPT o Grok con una URL."
        : "Connect it to Cursor, VS Code, Claude, ChatGPT or Grok with a URL.",
      ' <span class="home-entry-tag">MCP</span>',
    ) +
    "\n" +
    card(es ? "/tarifas/" : "/en/tariffs/", es ? "Tarifas" : "Tariffs", tariffsText, "") +
    "\n      </nav>"
  );
}

const GITHUB_MARK_SVG =
  '<svg class="github-mark" viewBox="0 0 16 16" width="18" height="18" aria-hidden="true" focusable="false"><path fill="currentColor" d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0 0 16 8c0-4.42-3.58-8-8-8z"/></svg>';

function renderRepos(locale: Locale): string {
  const es = locale === "es";
  return (
    '<div class="home-github">' +
    '<a class="github-button" href="https://github.com/ModoValle">' +
    GITHUB_MARK_SVG +
    "<span>" +
    (es ? "Ver en GitHub" : "View on GitHub") +
    "</span></a>" +
    '<p class="home-github-note">' +
    (es
      ? "Datos CC BY 4.0 y código de la web y el MCP"
      : "CC BY 4.0 data plus the website and MCP code") +
    "</p></div>"
  );
}

export { escapeHtml } from "./html.js";

/** The data sentence, with the reviewed count when the data was loaded. */
export function dataSentence(result: LoadResult, locale: Locale): string {
  const t = STRINGS[locale];
  if (result.status !== "ok" || result.retailers.length === 0) return escapeHtml(t.dataLine);
  const { count, activeOnly } = countReviewed(result.retailers);
  if (count === 0) return escapeHtml(t.dataLine);
  const template =
    count === 1
      ? activeOnly
        ? t.dataLineActiveCountOne
        : t.dataLineCountOne
      : activeOnly
        ? t.dataLineActiveCount
        : t.dataLineCount;
  const formatted = count.toLocaleString(locale === "es" ? "es-ES" : "en-GB");
  const [before, after] = template.split("{n}");
  if (after === undefined) return escapeHtml(template);
  return `${escapeHtml(before ?? "")}<span class="num">${formatted}</span>${escapeHtml(after)}`;
}

/** Tariff counts sentence, or null when the counts are not known. */
export function tariffsSentence(result: LoadResult, locale: Locale): string | null {
  const e = result.electricityTariffs;
  const g = result.gasTariffs;
  if (result.status !== "ok" || typeof e !== "number" || typeof g !== "number") return null;
  if (e <= 0 && g <= 0) return null;
  const fmt = (n: number) => n.toLocaleString(locale === "es" ? "es-ES" : "en-GB");
  return STRINGS[locale].tariffsLine
    .split(/(\{e\}|\{g\})/)
    .map((part) =>
      part === "{e}"
        ? '<span class="num">' + fmt(e) + "</span>"
        : part === "{g}"
          ? '<span class="num">' + fmt(g) + "</span>"
          : escapeHtml(part),
    )
    .join("");
}

function renderLangSwitcher(locale: Locale): string {
  const t = STRINGS[locale];
  const items = LOCALES.map((other) => {
    const current = other === locale ? ' aria-current="true"' : "";
    return `<li><a href="${localePath(other)}" lang="${other}" hreflang="${other}"${current}>${other.toUpperCase()}<span class="visually-hidden"> · ${t.langNames[other]}</span></a></li>`;
  }).join("");
  return `<nav class="lang-switch" aria-label="${t.langSwitcherLabel}"><ul>${items}</ul></nav>`;
}

export function renderPage(locale: Locale, result: LoadResult): string {
  const t = STRINGS[locale];
  const home = localePath(locale);
  const alternates = LOCALES.map(
    (other) => `<link rel="alternate" hreflang="${other}" href="${localePath(other)}" />`,
  ).join("\n    ");
  return `<!doctype html>
<html lang="${t.htmlLang}">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    ${THEME_INIT_SCRIPT}
    <title>${t.title}</title>
    <meta name="description" content="${escapeHtml(t.metaDescription)}" />
    ${renderSocialMeta({ locale, title: t.title, description: t.metaDescription, url: "https://modovalle.app" + home })}
    <link rel="canonical" href="https://modovalle.app${home}" />
    ${alternates}
    <link rel="alternate" hreflang="x-default" href="/" />
    <link rel="icon" href="/favicon.ico" sizes="16x16 32x32 48x48" />
    <link rel="icon" href="/favicon-32.png" type="image/png" sizes="32x32" />
    <link rel="icon" href="/favicon-48.png" type="image/png" sizes="48x48" />
    <link rel="icon" href="/favicon-96.png" type="image/png" sizes="96x96" />
    <link rel="icon" href="/icon.svg" type="image/svg+xml" />
    <link rel="apple-touch-icon" href="/apple-touch-icon.png" sizes="180x180" />
    <script type="module" src="/src/main.ts"></script>
    ${HERO_PICK_SCRIPT}
  </head>
  <body>
    <a class="skip-link" href="#main">${t.skip}</a>
    <header class="site-header">
      <div class="container header-inner">
        <a class="brand" href="${home}" aria-label="${t.home}">
          ${BRAND_MARK_SVG}
          <span class="wordmark"><strong>modo</strong>valle</span>
        </a>
        <div class="header-right">
          ${renderLangSwitcher(locale)}
        </div>
      </div>
    </header>

    <main id="main" class="container">
      <h1 class="visually-hidden">modovalle</h1>
      <div class="hero">
        ${renderHero(locale)}
      </div>
      ${locale === "en" ? HERO_STABLE_SCRIPT : ""}
      ${realDataLine(result, locale)}
      ${renderEntries(locale, result)}
      ${renderRepos(locale)}
    </main>

    <footer class="site-footer">
      <div class="container footer-inner">
        <div class="footer-top">
          <p class="footer-meta"><a class="footer-x" href="${X_ACCOUNT_URL}">𝕏 ${X_ACCOUNT_HANDLE}</a> · <a href="${DATA_LICENSE_URL}">${t.footerLicense}</a></p>
        </div>
        <p class="footer-disclaimer">${t.disclaimer} · ${t.footerDaily} · <a href="/llms.txt">llms.txt</a> · <a href="https://xavijam.com">by xavijam</a></p>
        <div class="footer-theme">${renderThemeToggle(locale)}</div>
      </div>
    </footer>
  </body>
</html>
`;
}
