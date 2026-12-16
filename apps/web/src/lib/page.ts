/** Build-time rendering of the full page for one locale. */
import { LOCALES, STRINGS, localePath, type Locale } from "./i18n.js";
import { computeStats, formatNumber } from "./present.js";
import { escapeHtml, renderLegend, renderRetailers } from "./render.js";
import { DATA_REPO_URL, type LoadResult } from "./retailers.js";

const DATA_LICENSE_URL = "https://creativecommons.org/licenses/by/4.0/";

/** GitHub mark (Octicons mark-github, MIT), inline so no external asset is loaded. */
const GITHUB_MARK = `<svg class="icon" viewBox="0 0 16 16" width="18" height="18" aria-hidden="true" focusable="false"><path fill="currentColor" d="M8 0c4.42 0 8 3.58 8 8a8.013 8.013 0 0 1-5.45 7.59c-.4.08-.55-.17-.55-.38 0-.27.01-1.13.01-2.2 0-.75-.25-1.23-.54-1.48 1.78-.2 3.65-.88 3.65-3.95 0-.88-.31-1.59-.82-2.15.08-.2.36-1.02-.08-2.12 0 0-.67-.22-2.2.82-.64-.18-1.32-.27-2-.27-.68 0-1.36.09-2 .27-1.53-1.03-2.2-.82-2.2-.82-.44 1.1-.16 1.92-.08 2.12-.51.56-.82 1.28-.82 2.15 0 3.06 1.86 3.75 3.64 3.95-.23.2-.44.55-.51 1.07-.46.21-1.61.55-2.33-.66-.15-.24-.6-.83-1.23-.82-.67.01-.27.38.01.53.34.19.73.9.82 1.13.16.45.68 1.31 2.69.94 0 .67.01 1.3.01 1.49 0 .21-.15.45-.55.38A7.995 7.995 0 0 1 0 8c0-4.42 3.58-8 8-8Z"/></svg>`;

/**
 * Line-art illustration of a stylised daily electricity price curve.
 * The off-peak (valle) band covers 00:00–08:00. It is illustrative, not real price data.
 */
function renderCurve(locale: Locale): string {
  const t = STRINGS[locale];
  const x = (hour: number): number => 40 + hour * 25;
  // Price level per hour (0 = low, 100 = high), stylised.
  const levels = [
    18, 14, 12, 12, 13, 16, 26, 40, 58, 72, 78, 74, 68, 64, 66, 72, 80, 88, 92, 86, 74, 58, 40, 26,
    18,
  ];
  const y = (level: number): number => 230 - level * 1.7;
  const points = levels.map((level, hour) => `${x(hour)},${y(level).toFixed(1)}`);
  const line = `M${points.join(" L")}`;
  const valleEnd = x(8);
  const labels = t.curveHours
    .map((label, i) => {
      const hour = i * 6;
      const anchor = i === 0 ? "start" : i === 4 ? "end" : "middle";
      return `<text x="${x(hour)}" y="262" text-anchor="${anchor}">${label}</text>`;
    })
    .join("");
  const ticks = [0, 6, 12, 18, 24]
    .map((hour) => `<line x1="${x(hour)}" y1="236" x2="${x(hour)}" y2="242" />`)
    .join("");
  return `<figure class="curve">
  <svg viewBox="0 0 680 280" role="img" aria-labelledby="curve-title curve-desc">
    <title id="curve-title">${t.curveTitle}</title>
    <desc id="curve-desc">${t.curveDesc}</desc>
    <rect class="curve-valle" x="${x(0)}" y="30" width="${valleEnd - x(0)}" height="206" />
    <line class="curve-valle-edge" x1="${valleEnd}" y1="30" x2="${valleEnd}" y2="236" />
    <text class="curve-valle-label" x="${(x(0) + valleEnd) / 2}" y="56" text-anchor="middle">${t.curveValle}</text>
    <g class="curve-grid">
      <line x1="${x(0)}" y1="${y(33).toFixed(1)}" x2="${x(24)}" y2="${y(33).toFixed(1)}" />
      <line x1="${x(0)}" y1="${y(66).toFixed(1)}" x2="${x(24)}" y2="${y(66).toFixed(1)}" />
    </g>
    <path class="curve-line" d="${line}" />
    <line class="curve-axis" x1="${x(0)}" y1="236" x2="${x(24)}" y2="236" />
    <g class="curve-ticks">${ticks}</g>
    <g class="curve-labels">${labels}</g>
  </svg>
  <figcaption class="visually-hidden">${t.curveTitle}. ${t.curveAxis}.</figcaption>
</figure>`;
}

function renderStats(result: LoadResult, locale: Locale): string {
  const t = STRINGS[locale];
  const stats = computeStats(result.retailers);
  const note = stats.hasData
    ? ""
    : `<p class="stats-note">${result.status === "unavailable" ? t.statsNoteUnavailable : t.statsNoteNoData}</p>`;
  return `<section class="stats" aria-label="${t.statsLabel}">
  <div class="container">
    <dl class="stats-grid">
      <div class="stat">
        <dd class="stat-value" data-stat="reviewed">${formatNumber(stats.reviewed, locale)}</dd>
        <dt class="stat-label">${t.statReviewed}</dt>
      </div>
      <div class="stat">
        <dd class="stat-value" data-stat="with-prices">${formatNumber(stats.withPublishedPrices, locale)}</dd>
        <dt class="stat-label">${t.statWithPrices}</dt>
      </div>
      <div class="stat">
        <dd class="stat-value" data-stat="price">0 €</dd>
        <dt class="stat-label">${t.statFree}</dt>
      </div>
    </dl>
    ${note}
  </div>
</section>`;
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
    ${alternates}
    <link rel="alternate" hreflang="x-default" href="/" />
    <link rel="icon" href="/favicon-32.png" type="image/png" sizes="32x32" />
    <link rel="icon" href="/icon.svg" type="image/svg+xml" />
    <script type="module" src="/src/main.ts"></script>
  </head>
  <body>
    <a class="skip-link" href="#main">${t.skip}</a>
    <header class="site-header">
      <div class="container header-inner">
        <a class="brand" href="${home}" aria-label="${t.home}">
          <img class="brand-mark" src="/icon.svg" alt="" width="44" height="44" />
          <span class="wordmark"><strong>modo</strong>valle</span>
        </a>
        <div class="header-actions">
          <nav aria-label="${t.navLabel}">
            <ul class="nav-list">
              <li><a href="#about">${t.navAbout}</a></li>
              <li><a href="#mcp">${t.navMcp}</a></li>
              <li><a href="#retailers">${t.navRetailers}</a></li>
            </ul>
          </nav>
          ${renderLangSwitcher(locale)}
          <a class="btn btn-github" href="${DATA_REPO_URL}">${GITHUB_MARK}<span>${t.githubButton}</span></a>
        </div>
      </div>
    </header>

    <main id="main">
      <section class="hero" aria-labelledby="hero-title">
        <div class="container hero-grid">
          <div class="hero-copy">
            <p class="eyebrow">${t.heroEyebrow}</p>
            <h1 id="hero-title">${t.heroTitle}</h1>
            <p class="lead">
              ${t.heroLead}
            </p>
            <div class="hero-ctas">
              <a class="btn btn-primary" href="#retailers">${t.heroCtaRetailers}</a>
              <a class="btn" href="${DATA_REPO_URL}">${t.heroCtaData}</a>
            </div>
          </div>
          <div class="hero-art">
            <img class="hero-logo" src="/icon.svg" alt="" width="160" height="160" />
            ${renderCurve(locale)}
          </div>
        </div>
      </section>

      ${renderStats(result, locale)}

      <section class="section container" id="about" aria-labelledby="about-title">
        <h2 id="about-title">${t.aboutTitle}</h2>
        <ul class="cards">
          <li class="card">
            <h3>${t.aboutFreeTitle}</h3>
            <p>${t.aboutFree}</p>
          </li>
          <li class="card">
            <h3>${t.aboutOpenTitle}</h3>
            <p>${t.aboutOpenBefore}<a href="${DATA_REPO_URL}">ModoValle/data</a>${t.aboutOpenAfter}<a href="${DATA_LICENSE_URL}">CC BY 4.0</a>.</p>
          </li>
          <li class="card">
            <h3>${t.aboutFixTitle}</h3>
            <p>${t.aboutFixBefore}<a href="${DATA_REPO_URL}/issues">${t.aboutFixIssue}</a>${t.aboutFixOr}<a href="${DATA_REPO_URL}/pulls">${t.aboutFixPr}</a>${t.aboutFixAfter}</p>
          </li>
          <li class="card">
            <h3>${t.aboutDailyTitle}</h3>
            ${t.aboutDaily ? `<p>${t.aboutDaily}</p>` : ""}
          </li>
        </ul>
      </section>

      <section class="band-invert" id="mcp" aria-labelledby="mcp-title">
        <div class="container band-inner">
          <div>
            <h2 id="mcp-title">${t.mcpTitle}</h2>
            <p>${t.mcpText}</p>
          </div>
          <p class="badge">${t.comingSoon}</p>
        </div>
      </section>

      <section class="section container" id="retailers" aria-labelledby="retailers-title">
        <h2 id="retailers-title">${t.retailersTitle}</h2>
        <p class="section-intro">
          ${t.retailersIntroBefore}<a href="${DATA_REPO_URL}">ModoValle/data</a>${t.retailersIntroAfter}
        </p>
        ${renderRetailers(result, locale)}
        ${renderLegend(result, locale)}
      </section>

      <section class="section container disclaimer" id="disclaimer" aria-labelledby="disclaimer-title">
        <h2 id="disclaimer-title">${t.disclaimerTitle}</h2>
        <p>${t.disclaimer}</p>
      </section>
    </main>

    <footer class="site-footer">
      <div class="container footer-inner">
        <span class="wordmark"><strong>modo</strong>valle</span>
        <ul class="nav-list">
          <li>
            <a href="${DATA_REPO_URL}">${t.footerData}</a> ·
            <a href="${DATA_LICENSE_URL}">${t.footerLicense}</a>
          </li>
          <li>${renderLangSwitcher(locale)}</li>
        </ul>
      </div>
    </footer>
  </body>
</html>
`;
}
