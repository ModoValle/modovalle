/** Build-time rendering of the full page for one locale. */
import { LOCALES, STRINGS, localePath, type Locale } from "./i18n.js";
import { escapeHtml } from "./html.js";
import { MCP_COPY_SCRIPT, renderMcpOnboarding } from "./mcp-page.js";
import { renderSocialMeta } from "./social.js";
import { countReviewed, DATA_REPO_URL, type LoadResult } from "./retailers.js";

const DATA_LICENSE_URL = "https://creativecommons.org/licenses/by/4.0/";
const X_ACCOUNT_URL = "https://x.com/ModoValle";
const X_ACCOUNT_HANDLE = "@ModoValle";

/** Public URL of the remote MCP server. */
export const MCP_URL = "https://mcp.modovalle.app";

const COPY_ICON = `<svg class="icon-copy" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false"><rect x="5.5" y="5.5" width="8" height="8" rx="1" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M10.5 3.5v-1a1 1 0 0 0-1-1h-7a1 1 0 0 0-1 1v7a1 1 0 0 0 1 1h1" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>`;
const CHECK_ICON = `<svg class="icon-check" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false"><path d="M3 8.5l3.2 3L13 4.5" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>`;

function renderMcp(locale: Locale): string {
  const t = STRINGS[locale];
  return `<p class="mcp-line">${t.mcpLine} <span class="mcp-endpoint"><code class="mcp-url">${MCP_URL}</code><button type="button" class="copy-button" data-copy="${MCP_URL}" data-copied="${escapeHtml(t.copiedMcpUrl)}" data-failed="${escapeHtml(t.copyFailedMcpUrl)}" aria-label="${escapeHtml(t.copyMcpUrl)}" title="${escapeHtml(t.copyMcpUrl)}" hidden>${COPY_ICON}${CHECK_ICON}</button></span><span class="visually-hidden copy-status" role="status" aria-live="polite"></span> · <a href="${locale === "es" ? "/mcp/" : "/en/mcp/"}">${locale === "es" ? "Cómo conectarlo" : "How to connect"}</a></p>`;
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

function tariffsItem(result: LoadResult, locale: Locale): string {
  const sentence = tariffsSentence(result, locale);
  const cmpHref = locale === "es" ? "/comparador/" : "/en/comparator/";
  const catHref = locale === "es" ? "/tarifas/" : "/en/tariffs/";
  const cmpLink = `<a href="${cmpHref}">${escapeHtml(STRINGS[locale].comparatorLink)}</a>`;
  const catLink = `<a href="${catHref}">${escapeHtml(STRINGS[locale].catalogLink)}</a>`;
  if (sentence === null) return "";
  return "        <li><p>" + sentence + " " + cmpLink + " · " + catLink + ".</p></li>\n";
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
    ${MCP_COPY_SCRIPT}
  </head>
  <body>
    <a class="skip-link" href="#main">${t.skip}</a>
    <header class="site-header">
      <div class="container header-inner">
        <a class="brand" href="${home}" aria-label="${t.home}">
          <img class="brand-mark" src="/icon.svg" alt="" width="28" height="28" />
          <span class="wordmark"><strong>modo</strong>valle</span>
        </a>
        <div class="header-right">
          <nav class="site-nav" aria-label="${locale === "es" ? "Navegación" : "Navigation"}">
            <a href="${locale === "es" ? "/comparador/" : "/en/comparator/"}">${t.navComparator}</a>
            <a href="${locale === "es" ? "/tarifas/" : "/en/tariffs/"}">${t.navTariffs}</a>
          </nav>
          ${renderLangSwitcher(locale)}
        </div>
      </div>
    </header>

    <main id="main" class="container">
      <h1 class="visually-hidden">modovalle</h1>
      <ul class="points">
        <li><p>${dataSentence(result, locale)}</p></li>
${tariffsItem(result, locale)}        <li><p>${t.freeLine}</p></li>
        <li>
          <p>${t.contributeBefore}<a href="${DATA_REPO_URL}">${t.contributeData}</a>${t.contributeMiddle}<a href="${DATA_REPO_URL}/issues">${t.contributeIssues}</a>${t.contributeOr}<a href="${DATA_REPO_URL}/pulls">${t.contributePulls}</a>${t.contributeAfter}</p>
        </li>
        <li>${renderMcp(locale)}</li>
      </ul>
      ${renderMcpOnboarding(locale)}
    </main>

    <footer class="site-footer">
      <div class="container footer-inner">
        <p class="footer-meta"><a href="${DATA_LICENSE_URL}">${t.footerLicense}</a> · ${t.footerDaily} · <a href="/llms.txt">llms.txt</a> · <a href="${X_ACCOUNT_URL}">X<span class="visually-hidden"> (${X_ACCOUNT_HANDLE})</span></a></p>
        <p class="footer-disclaimer">${t.disclaimer}</p>
        <p class="footer-credit"><a href="https://xavijam.com">by xavijam</a></p>
      </div>
    </footer>
  </body>
</html>
`;
}
