/** MCP server definition: read-only tools over the bundled retailer and tariff data. */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

import {
  datasetInfo,
  getRetailer,
  getTariff,
  getTariffInput,
  getRetailerInput,
  searchInput,
  searchRetailers,
  searchTariffs,
  searchTariffsInput,
  estimateAnnualCost,
  estimateAnnualCostInput,
} from "./tools.js";

export const SERVER_NAME = "modovalle";
export const SERVER_VERSION = "0.1.0";

const READ_ONLY = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const;

function json(value: unknown, isError = false) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(value, null, 2) }],
    ...(isError ? { isError: true } : {}),
  };
}

export function createServer(): McpServer {
  const server = new McpServer(
    { name: SERVER_NAME, version: SERVER_VERSION },
    {
      instructions:
        "Read-only data on Spanish electricity retailers from the open Modo Valle dataset (ModoValle/data, CC BY 4.0). Use search_retailers to find retailers by name or tax id, get_retailer to read one full record and its tariffs, search_tariffs and get_tariff for household tariffs, estimate_annual_cost to rank tariffs by estimated annual cost, and dataset_info for counts, the data commit and the licence. Cite the source_url and checked_at of each record. Data is provided for information only.",
    },
  );

  server.registerTool(
    "search_retailers",
    {
      title: "Search retailers",
      description:
        "Search Spanish electricity retailers by name, tax id (NIF/CIF) or commercial brand name, case- and accent-insensitive. Optional filters: sells_to_households (yes, no_public_prices, no, unclear) and status (active, deregistered). Returns a page of matches with id, name, tax_id, status, sells_to_households, website, brands (the retailer's commercial brands, or null), the GitHub source_url of the retailer file, its evidence_urls and checked_at. Use the id with get_retailer for the full record.",
      inputSchema: searchInput,
      annotations: READ_ONLY,
    },
    (args) => json(searchRetailers(args)),
  );

  server.registerTool(
    "get_retailer",
    {
      title: "Get retailer",
      description:
        "Return the full published record of one retailer by its id (slug), exactly as stored in ModoValle/data, together with the GitHub source_url of the file, its evidence_urls and checked_at. Unknown values are null. Returns the retailer's tariffs (tariff_id, name, brand, pricing_type), or an empty list when it has none. Tariff prices are as published and exclude discounts; a null value or a field listed in not_published means the value is not published, and the price must always be confirmed with the retailer. Returns found=false when no retailer matches.",
      inputSchema: getRetailerInput,
      annotations: READ_ONLY,
    },
    (args) => {
      const result = getRetailer(args);
      return json(result, !result.found);
    },
  );

  server.registerTool(
    "search_tariffs",
    {
      title: "Search tariffs",
      description:
        "List household electricity tariffs published by Spanish retailers, optionally filtered by retailer_id, pricing_type (fixed, time_of_use, indexed, flat_fee), status (active, discontinued, unknown), unusual (true/false), brand (commercial brand name, case- and accent-insensitive), permanence (true/false), has_surplus_compensation (true/false) and surplus_type (fixed, indexed, none, not_published). When a boolean filter is set, tariffs whose value is not published match neither true nor false. Results are paged with limit (default 20, max 100) and offset, like search_retailers. Each compact result has retailer_id, tariff_id, name, brand (commercial brand the tariff is sold under, or null), pricing_type, status, unusual, energy_periods, energy_price_eur_kwh and power_price exactly as stored (as published), energy_price_unit, and prices_include_taxes as published (true, false, both, selectable or null; both and selectable do not describe the stored numbers by themselves). To compare prices, use the ex-tax fields: prices_ex_tax (true when ex-tax prices are stored in taxes.ex_tax), energy_price_eur_kwh_ex_tax (p1, p2, p3 in EUR/kWh ex-tax, or null when not stored) and power_price_eur_kw_day_ex_tax (p1, p2 in EUR/kW/day ex-tax, or null). Power is converted deterministically: EUR/kW/day as-is, EUR/kW/year divided by 365, EUR/kW/month multiplied by 12/365 (365 days per year, 365/12 days per month); it is null when the unit is eur_kw_no_period, unknown or null, when power is passed through at cost, or when ex-tax prices are not stored. mandatory_fees_eur_month_ex_tax is the sum of mandatory fees in EUR/month ex-tax (daily fees multiplied by 365/12, yearly fees divided by 12): 0 when the tariff lists no mandatory fees, null when fees are not published or a mandatory fee has an unknown amount, unit or tax basis, or includes taxes. Fees not stated as optional count as mandatory; fees marked optional are excluded and counted in optional_fees_count. mandatory_fees_count is the number of mandatory fees. surplus_compensation gives offered, type, price_eur_kwh (only when type is fixed, as published) and price_includes_taxes. permanence (true, false or null) and permanence_months come from lock_in. service_area gives the retailer service_area as published (null means all of Spain or unknown) and the retailer census scope codes, so territorial limits such as peninsula only or excluding Canarias, Ceuta or Melilla are visible. Also the retailer url, the GitHub source_url of the tariff file and checked_at. Use get_tariff for the full record. Prices are as published and exclude discounts and promotions. A null value, or a field listed in not_published, means the retailer does not publish that value; never treat it as 0. Always confirm the current price with the retailer before signing a contract.",
      inputSchema: searchTariffsInput,
      annotations: READ_ONLY,
    },
    (args) => json(searchTariffs(args)),
  );

  server.registerTool(
    "get_tariff",
    {
      title: "Get tariff",
      description:
        "Return the full published record of one household tariff, exactly as stored in ModoValle/data (tariffs/electricity/<retailer_id>/<tariff_id>.json), identified by retailer_id and tariff_id, together with the GitHub source_url of the file, its evidence (source URLs, dates and quotes) and checked_at, and brand_details: the matching entry (name, website, electricity_prices_url, and optional gas_prices_url) of the retailer's brands when the tariff has a brand, otherwise null. Prices are as published and exclude discounts and promotions. A null value, or a field whose JSON pointer is listed in not_published, means the retailer does not publish that value; never treat it as 0. Indexed tariffs are stored but should not be compared as fixed prices. Always confirm the current price with the retailer before signing a contract. Returns found=false when no tariff matches.",
      inputSchema: getTariffInput,
      annotations: READ_ONLY,
    },
    (args) => {
      const result = getTariff(args);
      return json(result, !result.found);
    },
  );

  server.registerTool(
    "estimate_annual_cost",
    {
      title: "Estimate annual cost",
      description:
        "Estimate and rank the annual cost of household electricity tariffs for a given contracted power and annual consumption. Deterministic: it uses only stored ex-tax prices and never invents missing values. Inputs: power_p1_kw (required), power_p2_kw (defaults to power_p1_kw), and either annual_kwh or the split energy_p1_kwh, energy_p2_kwh, energy_p3_kwh (not both). With only annual_kwh, fixed tariffs with a single energy price are costed directly and time-of-use tariffs are excluded with reason requires_period_consumption; with the split, fixed tariffs use p1 + p2 + p3 and time-of-use tariffs use each period. Optional surplus_kwh (default 0), include_taxes (default false), territory (peninsula_balears default, canarias, ceuta_melilla), and filters retailer_id, brand, pricing_type (fixed, time_of_use) and permanence. Results are ranked by total_annual_eur ascending (the ex-tax subtotal when taxes are not applied), ties broken by retailer_id then tariff_id, and paged with limit (default 20, max 100) and offset. Each result has retailer_id, tariff_id, name, brand, pricing_type, permanence, permanence_months, breakdown (energy_eur, power_eur, mandatory_fees_eur, surplus_credit_eur, subtotal_ex_tax_eur, iee_eur, indirect_tax_eur, total_annual_eur), surplus_note, warnings, url, source_url and checked_at. The response echoes the inputs, the tax rates used (rates version 2026-06: IEE 5.11269632 %; IVA 21 % in peninsula_balears; IGIC 0 % in canarias for contracted power up to 10 kW; IPSI 1 % for Melilla, Ceuta rate not confirmed), comparable_count, excluded_count, excluded_by_reason and a short excluded_sample. Exclusion reasons: discontinued, indexed, flat_fee, unsupported_pricing_type, unusual, unsupported_energy_periods, requires_period_consumption, missing_ex_tax_prices, not_published_required_field, unknown_mandatory_fees, unknown_mandatory_fees_tax_regime, outside_territory. When taxes are applied, tariffs with mandatory fees above 0 are excluded with unknown_mandatory_fees_tax_regime, because the data does not say whether a mandatory fee is subject to the electricity tax; with include_taxes false they stay comparable, since all amounts are ex-tax. Estimates exclude promotions, introductory offers and conditional discounts, and regulated meter rental and social bonus financing. Always confirm the current price with the retailer before signing a contract.",
      inputSchema: estimateAnnualCostInput,
      annotations: READ_ONLY,
    },
    (args) => {
      const result = estimateAnnualCost(args);
      return json(result, result.error);
    },
  );

  server.registerTool(
    "dataset_info",
    {
      title: "Dataset info",
      description:
        "Describe the bundled dataset: number of retailers, counts by census status (active, deregistered) and by sells_to_households, the number of tariffs and the tariff counts by pricing_type (null is its own bucket, for tariffs whose pricing type is not published), the data commit (data_commit, data_date and its GitHub URL), the CC BY 4.0 licence and the disclaimer. The data is a snapshot bundled at deploy time.",
      annotations: READ_ONLY,
    },
    () => json(datasetInfo()),
  );

  return server;
}
