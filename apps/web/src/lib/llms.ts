/**
 * Renders llms.txt at build time from the data bundle.
 *
 * The Schemas section lists the JSON Schema files found in schemas/ of the
 * bundled ModoValle/data commit, and the retailer counts and data commit come
 * from the same bundle, so the file never claims something the data does not
 * contain. Nothing is fetched at request time.
 */
import {
  DEFAULT_LIMIT,
  MAX_LIMIT,
  RETAILER_STATUS,
  SELLS_TO_HOUSEHOLDS,
} from "../../../mcp/src/tools.js";

export const MCP_PUBLIC_URL = "https://mcp.modovalle.app";
export const SITE_URL = "https://modovalle.app";

export interface LlmsBundle {
  source: { repo: string; ref: string; commit: string | null; commit_date: string | null };
  retailers: { file: string; record: Record<string, unknown> }[];
  schemas?: { file: string; title: string | null }[];
  tariffs?: { file: string; record: Record<string, unknown> }[];
}

function electricityStatus(record: Record<string, unknown>): unknown {
  if ("electricity" in record) {
    const elec = record.electricity;
    return typeof elec === "object" && elec !== null
      ? (elec as Record<string, unknown>).status
      : null;
  }
  return record.status;
}

function count(records: Record<string, unknown>[], status: string): number {
  return records.filter((r) => electricityStatus(r) === status).length;
}

function dataCommitLine(bundle: LlmsBundle): string | null {
  const { repo, commit, commit_date } = bundle.source;
  if (commit === null) return null;
  const date = commit_date === null ? "" : ", " + commit_date.slice(0, 10);
  return (
    "[" + commit.slice(0, 7) + "](https://github.com/" + repo + "/commit/" + commit + ")" + date
  );
}

export function renderSchemasSection(bundle: LlmsBundle): string {
  const { repo, ref, commit } = bundle.source;
  const pinned = commit ?? ref;
  const schemas = [...(bundle.schemas ?? [])].sort((a, b) => a.file.localeCompare(b.file, "en"));
  if (schemas.length === 0) {
    return [
      "## Schemas",
      "",
      "- No JSON Schema files are published in `schemas/` of [" +
        repo +
        "](https://github.com/" +
        repo +
        "/tree/" +
        pinned +
        ") at the bundled data commit.",
    ].join("\n");
  }
  const lines = [
    "## Schemas",
    "",
    "- JSON Schemas in `schemas/` of [" +
      repo +
      "](https://github.com/" +
      repo +
      "/tree/" +
      pinned +
      "/schemas), linked at the bundled data commit:",
  ];
  for (const schema of schemas) {
    const url = "https://github.com/" + repo + "/blob/" + pinned + "/schemas/" + schema.file;
    const title = schema.title === null ? "" : ": " + schema.title;
    lines.push("  - [" + schema.file + "](" + url + ")" + title);
  }
  return lines.join("\n");
}

export function renderLlmsTxt(bundle: LlmsBundle): string {
  const records = bundle.retailers.map((r) => r.record);
  const total = records.length;
  const active = count(records, "active");
  const deregistered = count(records, "deregistered");
  const commitLine = dataCommitLine(bundle);
  const sells = SELLS_TO_HOUSEHOLDS.map((v) => "`" + v + "`").join(", ");
  const statuses = RETAILER_STATUS.map((v) => "`" + v + "`").join(", ");

  const dataLines = [
    "## Retailer data",
    "",
    "- modovalle collects data on Spanish household electricity retailers, from the public CNMC census and each retailer's own website.",
    "- It is free.",
  ];
  if (total > 0) {
    dataLines.push(
      "- The bundled snapshot contains " +
        total +
        " retailer records: " +
        active +
        " active and " +
        deregistered +
        " deregistered" +
        (commitLine === null ? "" : ", from data commit " + commitLine) +
        ".",
    );
  }
  const tariffs = (bundle.tariffs ?? []).map((t) => t.record);
  if (tariffs.length > 0) {
    const tariffRetailers = new Set(
      (bundle.tariffs ?? []).map((t) => {
        if (typeof t.record.retailer_id === "string") return t.record.retailer_id;
        const parts = t.file.split("/");
        return parts[parts.length - 2] ?? "";
      }),
    ).size;
    const byType = ["fixed", "time_of_use", "indexed", "flat_fee"].map(
      (k) => tariffs.filter((t) => t.pricing_type === k).length + " " + k,
    );
    const nullType = tariffs.filter(
      (t) => t.pricing_type === null || t.pricing_type === undefined,
    ).length;
    dataLines.push(
      "- It also contains " +
        tariffs.length +
        " household tariff records from " +
        tariffRetailers +
        " retailers, by pricing type: " +
        byType.join(", ") +
        ", and " +
        nullType +
        " with pricing type not published.",
    );
  }
  dataLines.push(
    "- The website and the MCP server are rebuilt from the latest ModoValle/data main whenever the data changes, and at least once a day.",
  );

  return [
    "# modovalle",
    "",
    "> modovalle is a free project that collects data on Spanish household electricity retailers, MCP first. Its data is open under CC BY 4.0.",
    "",
    "The site is available in Spanish at " + SITE_URL + "/ and in English at " + SITE_URL + "/en/.",
    "",
    ...dataLines,
    "",
    "## Contribute",
    "",
    "- [ModoValle/data](https://github.com/ModoValle/data): open data on electricity retailers and household tariffs, licensed under CC BY 4.0.",
    "- [Issues in ModoValle/data](https://github.com/ModoValle/data/issues): report a wrong, outdated or missing value.",
    "- [Pull requests in ModoValle/data](https://github.com/ModoValle/data/pulls): propose a correction with a link to the source.",
    "",
    renderSchemasSection(bundle),
    "",
    "## MCP",
    "",
    "- MCP server: " + MCP_PUBLIC_URL,
    "- Transport: Streamable HTTP. No authentication. Read-only.",
    "- The server answers from a snapshot of ModoValle/data main bundled at deploy time. `dataset_info` returns the bundled commit (`data_commit`), its date (`data_date`) and its GitHub URL (`data_commit_url`).",
    "- Tools:",
    "  - `search_retailers`: search retailers by name, tax id (NIF/CIF) or commercial brand name, case- and accent-insensitive. Optional `query`; omit it to list retailers matching only the filters. Optional filters: `sells_to_households` (" +
      sells +
      ") and `status` (" +
      statuses +
      "). Optional `limit` (default " +
      DEFAULT_LIMIT +
      ", max " +
      MAX_LIMIT +
      ") and `offset` (default 0).",
    "  - `get_retailer`: the full published record of one retailer, by `id` (a tax id is also accepted), plus the retailer's `tariffs` list (tariff id, name, brand, pricing_type), empty when it has none.",
    "  - `search_tariffs`: list household tariffs, optionally filtered by `retailer_id`, `pricing_type` (`fixed`, `time_of_use`, `indexed`, `flat_fee`), `status` (`active`, `discontinued`, `unknown`), `unusual` (true or false) and `brand` (commercial brand name, case- and accent-insensitive), `permanence` (true or false), `has_surplus_compensation` (true or false) and `surplus_type` (`fixed`, `indexed`, `none`, `not_published`). When a boolean filter is set, tariffs whose value is not published match neither true nor false. Paged with `limit` (default " +
      DEFAULT_LIMIT +
      ", max " +
      MAX_LIMIT +
      ") and `offset` (default 0). Returns compact results with the published energy and power prices, plus ex-tax comparison fields (`prices_ex_tax`, `energy_price_eur_kwh_ex_tax`, `power_price_eur_kw_day_ex_tax`, converted to EUR/kW/day with 365 days per year and 365/12 days per month; null when it cannot be determined), `mandatory_fees_eur_month_ex_tax` (0 when there are no mandatory fees, null when unknown), a `surplus_compensation` summary, `permanence` and `permanence_months`, and the retailer's `service_area` and census `scope`.",
    "  - `get_tariff`: the full published record of one tariff, by `retailer_id` and `tariff_id`, including its `evidence` and `checked_at`, plus `brand_details` (the brand's name, website, `electricity_prices_url` and optional `gas_prices_url` from the retailer's brands) when the tariff is sold under a listed brand.",
    "  - `estimate_annual_cost`: estimate and rank the annual cost of household tariffs for `power_p1_kw` (required), optional `power_p2_kw` (defaults to `power_p1_kw`), and either `annual_kwh` or the split `energy_p1_kwh`, `energy_p2_kwh`, `energy_p3_kwh`. With only `annual_kwh`, time-of-use tariffs are excluded (`requires_period_consumption`) because no period split is assumed. Optional `surplus_kwh` (default 0), `include_taxes` (default false), `territory` (`peninsula_balears` default, `canarias`, `ceuta_melilla`), filters `retailer_id`, `brand`, `pricing_type` and `permanence`, and paging with `limit` and `offset`. Returns ranked results with a cost breakdown, the tax rates used, and counts of comparable and excluded tariffs by reason. When taxes are included, tariffs with mandatory fees are excluded (`unknown_mandatory_fees_tax_regime`), because the data does not say whether a fee is subject to the electricity tax. Indexed, flat-fee, unusual, discontinued and incompletely published tariffs are excluded, never estimated.",
    "  - `dataset_info`: retailer counts by status and by `sells_to_households`, the tariff count and tariff counts by `pricing_type` (null kept as its own bucket), the data commit and its date, the CC BY 4.0 licence and the disclaimer.",
    "- Every retailer in a response includes `source_url` (its file in ModoValle/data on GitHub, at the bundled commit), `evidence_urls` and `checked_at`. Unknown values are null.",
    "- Tariff prices are as published and exclude discounts. A null value, or a field listed in `not_published`, means the value is not published. Always confirm the current price with the retailer.",
    "",
    "## Disclaimer",
    "",
    "Data is provided for information only. Always check the current price with the retailer before signing a contract.",
    "",
  ].join("\n");
}
