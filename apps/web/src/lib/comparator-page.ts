/** Build-time HTML shell for /comparador/ (ES) and /en/comparator/ (EN). */
import { escapeHtml } from "./html.js";
import { LOCALES, STRINGS, localePath, type Locale } from "./i18n.js";
import { BRAND_MARK_SVG, THEME_INIT_SCRIPT, renderThemeToggle } from "./theme.js";
import { renderSocialMeta } from "./social.js";
import { hubPath } from "./catalog.js";
import { comparatorPath } from "./comparator-render.js";

const SITE_URL = "https://modovalle.app";
const DATA_LICENSE_URL = "https://creativecommons.org/licenses/by/4.0/";
const X_ACCOUNT_URL = "https://x.com/ModoValle";
const X_ACCOUNT_HANDLE = "@ModoValle";

export function renderComparatorPage(opts: {
  locale: Locale;
  initialHtml: string;
  assetsHtml: string;
  catalogUrl: string;
}): string {
  const { locale, initialHtml, assetsHtml, catalogUrl } = opts;
  const es = locale === "es";
  const t = STRINGS[locale];
  const home = localePath(locale);
  const esPath = comparatorPath("es");
  const enPath = comparatorPath("en");
  const canonicalUrl = SITE_URL + (es ? esPath : enPath);
  const esUrl = SITE_URL + esPath;
  const enUrl = SITE_URL + enPath;

  const title = es
    ? "Comparador de tarifas de luz y gas · Modo Valle"
    : "Electricity and gas tariff comparator · Modo Valle";
  const description = es
    ? "Calcula y compara cuánto pagarías al año en luz (2.0TD), gas (RL.1–RL.3) o ambos con precios reales publicados, desglose transparente y sin formularios."
    : "Calculate and compare annual household electricity (2.0TD), natural gas (RL.1–RL.3), and dual costs in Spain from published prices, with transparent breakdowns and no forms.";

  const langSwitch =
    `<nav class="lang-switch" aria-label="${t.langSwitcherLabel}"><ul>` +
    LOCALES.map((other) => {
      const current = other === locale ? ' aria-current="true"' : "";
      const href = other === "es" ? esPath : enPath;
      return `<li><a href="${href}" lang="${other}" hreflang="${other}"${current}>${other.toUpperCase()}<span class="visually-hidden"> · ${t.langNames[other]}</span></a></li>`;
    }).join("") +
    "</ul></nav>";

  const siteNav = `<nav class="site-nav" aria-label="${es ? "Navegación" : "Navigation"}">
          <a href="${comparatorPath(locale)}" aria-current="page">${es ? "Comparador" : "Comparator"}</a>
          <a href="${hubPath(locale)}">${es ? "Tarifas" : "Tariffs"}</a>
        </nav>`;

  const breadcrumbLd = JSON.stringify({
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Modo Valle", item: SITE_URL + home },
      {
        "@type": "ListItem",
        position: 2,
        name: es ? "Comparador" : "Comparator",
        item: canonicalUrl,
      },
    ],
  });

  return `<!doctype html>
<html lang="${t.htmlLang}">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    ${THEME_INIT_SCRIPT}
    <title>${escapeHtml(title)}</title>
    <meta name="description" content="${escapeHtml(description)}" />
    ${renderSocialMeta({ locale, title, description, url: canonicalUrl })}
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
    ${assetsHtml}
    <script type="application/ld+json">${breadcrumbLd}</script>
  </head>
  <body class="page-catalog page-comparator">
    <a class="skip-link" href="#main">${t.skip}</a>
    <header class="site-header">
      <div class="container-cmp header-inner">
        <a class="brand" href="${home}" aria-label="${t.home}">
          ${BRAND_MARK_SVG}
          <span class="wordmark"><strong>modo</strong>valle</span>
        </a>
        <div class="header-right">
          ${siteNav}
          ${langSwitch}
        </div>
      </div>
    </header>

    <main id="main" class="container-cmp">
      <div id="comparator-app" data-locale="${locale}" data-catalog="${escapeHtml(catalogUrl)}">
${initialHtml}
      </div>
    </main>

    <footer class="site-footer">
      <div class="container-cmp footer-inner">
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
