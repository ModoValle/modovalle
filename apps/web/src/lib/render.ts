/** Server-side (build-time) HTML rendering of the retailer list. */
import { areaLabel, membershipLabel, pricesLabel, sellsLabel, SOURCE_LABELS } from "./present.js";
import { DATA_REPO_URL, type LoadResult, type Retailer } from "./retailers.js";

export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export const EMPTY_STATE_TEXT =
  "The retailer list will appear here as soon as the first data is published in ModoValle/data.";

function renderEmpty(result: LoadResult): string {
  const note =
    result.status === "unavailable"
      ? " The data could not be loaded when this page was built."
      : "";
  return `<p class="empty-state">${EMPTY_STATE_TEXT}${note} <a href="${DATA_REPO_URL}">See ModoValle/data on GitHub</a>.</p>`;
}

function renderRow(retailer: Retailer): string {
  const sells = sellsLabel(retailer);
  const prices = pricesLabel(retailer);
  const membership = membershipLabel(retailer);
  const area = areaLabel(retailer);
  const name = escapeHtml(retailer.name);
  const search = escapeHtml(
    [retailer.name, area.text, sells.text, prices.text].join(" ").toLowerCase(),
  );
  const source =
    retailer.sourceUrl !== null && retailer.sourceKind !== null
      ? `<a href="${escapeHtml(retailer.sourceUrl)}" rel="noopener">${SOURCE_LABELS[retailer.sourceKind]}<span class="visually-hidden"> for ${name}</span></a>`
      : "Unknown";
  const areaNote = area.fromCensus ? ' <span class="note">(CNMC census)</span>' : "";
  return `<tr data-search="${search}" data-households="${sells.filter}" data-prices="${prices.filter}" data-membership="${membership.filter}">
  <th scope="row">${name}</th>
  <td data-label="Sells to households">${escapeHtml(sells.text)}</td>
  <td data-label="Publishes prices">${escapeHtml(prices.text)}</td>
  <td data-label="Membership required">${escapeHtml(membership.text)}</td>
  <td data-label="Area">${escapeHtml(area.text)}${areaNote}</td>
  <td data-label="Source">${source}</td>
</tr>`;
}

export function renderRetailers(result: LoadResult): string {
  if (result.retailers.length === 0) return renderEmpty(result);
  const rows = result.retailers.map(renderRow).join("\n");
  const count = result.retailers.length;
  return `<form class="filters" id="retailer-filters" role="search" hidden>
  <div class="field">
    <label for="retailer-search">Search</label>
    <input id="retailer-search" name="q" type="search" autocomplete="off" placeholder="Name or area" />
  </div>
  <div class="field">
    <label for="filter-households">Sells to households</label>
    <select id="filter-households" name="households">
      <option value="">All</option>
      <option value="yes">Yes</option>
      <option value="no">No</option>
      <option value="unclear">Unclear</option>
      <option value="unknown">Unknown</option>
    </select>
  </div>
  <div class="field">
    <label for="filter-prices">Publishes prices</label>
    <select id="filter-prices" name="prices">
      <option value="">All</option>
      <option value="yes">Yes</option>
      <option value="no">No public prices</option>
      <option value="na">Not applicable</option>
      <option value="unclear">Unclear</option>
      <option value="unknown">Unknown</option>
    </select>
  </div>
  <div class="field">
    <label for="filter-membership">Membership required</label>
    <select id="filter-membership" name="membership">
      <option value="">All</option>
      <option value="yes">Yes</option>
      <option value="no">No</option>
      <option value="unknown">Unknown</option>
    </select>
  </div>
</form>
<p class="count" id="retailer-count" aria-live="polite">${count} retailer${count === 1 ? "" : "s"}</p>
<div class="table-wrap">
<table class="retailers">
  <caption class="visually-hidden">Electricity retailers</caption>
  <thead>
    <tr>
      <th scope="col">Retailer</th>
      <th scope="col">Sells to households</th>
      <th scope="col">Publishes prices</th>
      <th scope="col">Membership required</th>
      <th scope="col">Area</th>
      <th scope="col">Source</th>
    </tr>
  </thead>
  <tbody>
${rows}
  </tbody>
</table>
</div>
<p class="count" id="retailer-none" hidden>No retailers match these filters.</p>`;
}

export const LEGEND_HTML = `<details class="legend">
  <summary>How to read this list</summary>
  <dl>
    <dt>Sells to households</dt>
    <dd>Whether the retailer sells electricity to households, according to its website.</dd>
    <dt>Publishes prices</dt>
    <dd>
      “Yes” means it sells to households and publishes its prices. “No public prices” means it
      sells to households but does not publish prices on its website. “Not applicable” means the
      retailer does not sell to households.
    </dd>
    <dt>Membership required</dt>
    <dd>
      Whether you must become a member to buy, for example in a cooperative. The membership fee is
      shown when it is stated.
    </dd>
    <dt>Area</dt>
    <dd>
      The service area stated on the retailer’s website. If the website does not say, the area from
      the CNMC census is shown instead, marked “(CNMC census)”. Census codes whose meaning is not
      known are shown as written in the census.
    </dd>
    <dt>Unknown</dt>
    <dd>The value is not known or has not been checked yet. It does not mean “no”.</dd>
  </dl>
</details>
`;

/** The legend is only rendered when the list has retailers. */
export function renderLegend(result: LoadResult): string {
  return result.retailers.length === 0 ? "" : LEGEND_HTML;
}
