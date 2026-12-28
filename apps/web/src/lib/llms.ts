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
  gas_tariffs?: { file: string; record: Record<string, unknown> }[];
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
    "- modovalle collects data on Spanish household electricity and gas retailers and tariffs, from the public CNMC census and each retailer's own website.",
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
        " household electricity tariff records from " +
        tariffRetailers +
        " retailers, by pricing type: " +
        byType.join(", ") +
        ", and " +
        nullType +
        " with pricing type not published.",
    );
  }
  const gasTariffs = (bundle.gas_tariffs ?? []).map((t) => t.record);
  if (gasTariffs.length > 0) {
    const gasRetailers = new Set(
      (bundle.gas_tariffs ?? []).map((t) => {
        if (typeof t.record.retailer_id === "string") return t.record.retailer_id;
        const parts = t.file.split("/");
        return parts[parts.length - 2] ?? "";
      }),
    ).size;
    const byGasType = ["regulated_tur", "fixed", "indexed", "flat_fee"].map(
      (k) => gasTariffs.filter((t) => t.pricing_type === k).length + " " + k,
    );
    dataLines.push(
      "- It also contains " +
        gasTariffs.length +
        " household gas tariff records from " +
        gasRetailers +
        " retailers, by pricing type: " +
        byGasType.join(", ") +
        ".",
    );
  }
  dataLines.push(
    "- The website and the MCP server are rebuilt from the latest ModoValle/data main whenever the data changes, and at least once a day.",
  );

  return [
    "# modovalle",
    "",
    "> modovalle is a free project that collects data on Spanish household electricity and gas retailers and tariffs, MCP first. Its data is open under CC BY 4.0.",
    "",
    "The site is available in Spanish at " + SITE_URL + "/ and in English at " + SITE_URL + "/en/.",
    "",
    ...dataLines,
    "",
    "## Contribute",
    "",
    "- [ModoValle/data](https://github.com/ModoValle/data): open data on electricity and gas retailers and household tariffs, licensed under CC BY 4.0.",
    "- [Issues in ModoValle/data](https://github.com/ModoValle/data/issues): report a wrong, outdated or missing value.",
    "- [Pull requests in ModoValle/data](https://github.com/ModoValle/data/pulls): propose a correction with a link to the source.",
    "",
    renderSchemasSection(bundle),
    "",
    "## MCP",
    "",
    "- MCP server: " + MCP_PUBLIC_URL,
    "- Transport: Streamable HTTP. No authentication. Read-only.",
    "- Setup guide: " + SITE_URL + "/mcp/ (Spanish) and " + SITE_URL + "/en/mcp/ (English).",
    "- Server card: " + SITE_URL + "/.well-known/mcp/server-card.json",
    "- Predefined prompts: `compare_electricity_tariffs` (optional `power_kw`, `annual_kwh`, `territory`), `compare_gas_tariffs` (optional `annual_kwh`, `tariff_group`) and `compare_dual_tariffs` (optional `power_kw`, `electricity_kwh`, `gas_kwh`, `territory`).",
    "- The server answers from a snapshot of ModoValle/data main bundled at deploy time. `dataset_info` returns the bundled commit (`data_commit`), its date (`data_date`) and its GitHub URL (`data_commit_url`).",
    "- Tools:",
    "  - `search_retailers`: search electricity and gas retailers by name, tax id (NIF/CIF) or commercial brand name, case- and accent-insensitive. Optional `query`; omit it to list retailers matching only the filters. Optional filters: `energy` (`electricity`, `gas`, `both`), `sells_to_households` (" +
      sells +
      ") and `status` (" +
      statuses +
      "). Optional `limit` (default " +
      DEFAULT_LIMIT +
      ", max " +
      MAX_LIMIT +
      ") and `offset` (default 0).",
    "  - `get_retailer`: the full published record of one retailer, by `id` (a tax id is also accepted), plus `electricity_tariffs` and `gas_tariffs` lists.",
    "  - `dataset_info`: electricity and gas retailer counts (total, gas-only, dual, by status and `sells_to_households`), electricity and gas tariff counts by `pricing_type`, the data commit and its date, the CC BY 4.0 licence and the disclaimer.",
    "  - `search_electricity_tariffs`: list household electricity tariffs (2.0TD), optionally filtered by `retailer_id`, `pricing_type` (`fixed`, `time_of_use`, `indexed`, `flat_fee`), `status` (`active`, `discontinued`, `unknown`), `unusual`, `brand`, `permanence`, `has_surplus_compensation` and `surplus_type`. Paged with `limit` (default " +
      DEFAULT_LIMIT +
      ", max " +
      MAX_LIMIT +
      ") and `offset` (default 0).",
    "  - `get_electricity_tariff`: the full published record of one household electricity tariff, by `retailer_id` and `tariff_id`, including `evidence`, `checked_at`, and `brand_details` (the brand's name, website, `electricity_prices_url` and optional `gas_prices_url`).",
    "  - `estimate_annual_electricity_cost`: estimate and rank the annual cost of household electricity tariffs for `power_p1_kw`, optional `power_p2_kw`, and either `annual_kwh` or `energy_p1_kwh`/`energy_p2_kwh`/`energy_p3_kwh`. Optional `surplus_kwh`, `include_taxes` (default false), `territory` (`peninsula_balears`, `canarias`, `ceuta_melilla`), filters `retailer_id`, `brand`, `pricing_type` and `permanence`, and paging.",
    "  - `search_gas_tariffs`: list household natural gas tariffs (RL.1/RL.2/RL.3), optionally filtered by `retailer_id`, `brand`, `toll` (`rl1`, `rl2`, `rl3`), `pricing_type` (`regulated_tur`, `fixed`, `indexed`, `flat_fee`), `status` and `permanence`. Paged with `limit` and `offset`.",
    "  - `get_gas_tariff`: the full published record of one household gas tariff, by `retailer_id` and `tariff_id`, including `evidence`, `checked_at`, and `brand_details`.",
    "  - `estimate_annual_gas_cost`: estimate and rank the annual cost of household natural gas tariffs for `annual_kwh` (positive number) and optional `toll` (auto-selected from `annual_kwh`: `rl1` <= 5,000, `rl2` <= 15,000, `rl3` <= 50,000 kWh/yr). Optional `include_taxes` (default false; adds domestic IEH 0.00234 EUR/kWh volumetric and 21 % VAT on fixed + variable + mandatory fees + IEH), `territory` (`peninsula_balears`), filters `retailer_id`, `brand`, `pricing_type` (`regulated_tur`, `fixed`), `permanence`, and paging. Tariffs whose published tax treatment is unknown (`taxes.prices_include_taxes` null, or `taxes.includes_vat` / `taxes.includes_hydrocarbon_tax` null without `taxes.derived` true) are excluded with reason `unknown_tax_treatment`, with or without taxes.",
    '  - `estimate_annual_dual_cost`: estimate and compare combined household electricity (2.0TD) and natural gas (RL.1/RL.2/RL.3) annual costs for `power_p1_kw`, `annual_electricity_kwh` (optional `p1_kwh`/`p2_kwh`/`p3_kwh` split) and `annual_gas_kwh` (optional `gas_toll`). Returns `best_separate` (cheapest standalone electricity + gas tariffs, excluding `bundle.kind === "electricity_gas"`) and `same_retailer_rankings` (best pair per retailer, unlocking `bundle.kind === "electricity_gas"` variants within the same retailer, with `delta_vs_best_separate_eur`). Optional `territory` (`peninsula_balears`), `include_taxes` (default false), filters `retailer_id`, `brand`, `permanence`, and `limit` (default 10, max 50).',
    "- Every retailer in a response includes `source_url` (its file in ModoValle/data on GitHub, at the bundled commit), `evidence_urls` and `checked_at`. Unknown values are null.",
    "- Tariff prices are as published and exclude discounts. A null value, or a field listed in `not_published`, means the value is not published. Always confirm the current price with the retailer.",
    "",
    "## Disclaimer",
    "",
    "Data is provided for information only. Always check the current price with the retailer before signing a contract.",
    "",
  ].join("\n");
}
