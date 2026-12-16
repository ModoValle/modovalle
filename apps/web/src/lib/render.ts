/** Server-side (build-time) HTML rendering of the retailer list and the legend. */
import { STRINGS, type Locale } from "./i18n.js";
import { areaLabel, membershipLabel, pricesLabel, sellsLabel } from "./present.js";
import { DATA_REPO_URL, type LoadResult, type Retailer } from "./retailers.js";

export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function renderEmpty(result: LoadResult, locale: Locale): string {
  const t = STRINGS[locale];
  const note = result.status === "unavailable" ? t.emptyUnavailable : "";
  return `<p class="empty-state"><span>${t.emptyState}${note}</span> <a class="btn btn-small" href="${DATA_REPO_URL}">${t.emptyLink}</a></p>`;
}

function renderRow(retailer: Retailer, locale: Locale): string {
  const t = STRINGS[locale];
  const sells = sellsLabel(retailer, locale);
  const prices = pricesLabel(retailer, locale);
  const membership = membershipLabel(retailer, locale);
  const area = areaLabel(retailer, locale);
  const name = escapeHtml(retailer.name);
  const search = escapeHtml(
    [retailer.name, area.text, sells.text, prices.text].join(" ").toLowerCase(),
  );
  const source =
    retailer.sourceUrl !== null && retailer.sourceKind !== null
      ? `<a href="${escapeHtml(retailer.sourceUrl)}" rel="noopener">${t.sourceLabels[retailer.sourceKind]}<span class="visually-hidden"> · ${name}</span></a>`
      : t.unknown;
  const areaNote = area.fromCensus ? ` <span class="note">${t.censusNote}</span>` : "";
  return `<tr data-search="${search}" data-households="${sells.filter}" data-prices="${prices.filter}" data-membership="${membership.filter}">
  <th scope="row">${name}</th>
  <td data-label="${t.colSells}">${escapeHtml(sells.text)}</td>
  <td data-label="${t.colPrices}">${escapeHtml(prices.text)}</td>
  <td data-label="${t.colMembership}">${escapeHtml(membership.text)}</td>
  <td data-label="${t.colArea}">${escapeHtml(area.text)}${areaNote}</td>
  <td data-label="${t.colSource}">${source}</td>
</tr>`;
}

export function renderRetailers(result: LoadResult, locale: Locale): string {
  const t = STRINGS[locale];
  if (result.retailers.length === 0) return renderEmpty(result, locale);
  const rows = result.retailers.map((retailer) => renderRow(retailer, locale)).join("\n");
  const count = result.retailers.length;
  const countText = count === 1 ? t.countOne : t.countMany.replace("{n}", String(count));
  return `<form class="filters" id="retailer-filters" role="search" hidden>
  <div class="field field-search">
    <label for="retailer-search">${t.search}</label>
    <input id="retailer-search" name="q" type="search" autocomplete="off" placeholder="${t.searchPlaceholder}" />
  </div>
  <div class="field">
    <label for="filter-households">${t.colSells}</label>
    <select id="filter-households" name="households">
      <option value="">${t.filterAll}</option>
      <option value="yes">${t.yes}</option>
      <option value="no">${t.no}</option>
      <option value="unclear">${t.unclear}</option>
      <option value="unknown">${t.unknown}</option>
    </select>
  </div>
  <div class="field">
    <label for="filter-prices">${t.colPrices}</label>
    <select id="filter-prices" name="prices">
      <option value="">${t.filterAll}</option>
      <option value="yes">${t.yes}</option>
      <option value="no">${t.noPublicPrices}</option>
      <option value="na">${t.notApplicable}</option>
      <option value="unclear">${t.unclear}</option>
      <option value="unknown">${t.unknown}</option>
    </select>
  </div>
  <div class="field">
    <label for="filter-membership">${t.colMembership}</label>
    <select id="filter-membership" name="membership">
      <option value="">${t.filterAll}</option>
      <option value="yes">${t.yes}</option>
      <option value="no">${t.no}</option>
      <option value="unknown">${t.unknown}</option>
    </select>
  </div>
</form>
<p class="count" id="retailer-count" aria-live="polite" data-one="${escapeHtml(t.countOne)}" data-many="${escapeHtml(t.countMany)}" data-filtered="${escapeHtml(t.countFiltered)}">${countText}</p>
<div class="table-wrap">
<table class="retailers">
  <caption class="visually-hidden">${t.retailersTitle}</caption>
  <thead>
    <tr>
      <th scope="col">${t.colRetailer}</th>
      <th scope="col">${t.colSells}</th>
      <th scope="col">${t.colPrices}</th>
      <th scope="col">${t.colMembership}</th>
      <th scope="col">${t.colArea}</th>
      <th scope="col">${t.colSource}</th>
    </tr>
  </thead>
  <tbody>
${rows}
  </tbody>
</table>
</div>
<p class="count" id="retailer-none" hidden>${t.noneMatch}</p>`;
}

export function renderLegend(result: LoadResult, locale: Locale): string {
  if (result.retailers.length === 0) return "";
  const t = STRINGS[locale];
  return `<details class="legend">
  <summary>${t.legendSummary}</summary>
  <dl>
    <dt>${t.colSells}</dt>
    <dd>${t.legendSells}</dd>
    <dt>${t.colPrices}</dt>
    <dd>${t.legendPrices}</dd>
    <dt>${t.colMembership}</dt>
    <dd>${t.legendMembership}</dd>
    <dt>${t.colArea}</dt>
    <dd>${t.legendArea}</dd>
    <dt>${t.unknown}</dt>
    <dd>${t.legendUnknown}</dd>
  </dl>
</details>`;
}
