/** MCP server definition: read-only tools over the bundled electricity and gas data. */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

import {
  datasetInfo,
  estimateAnnualCost,
  estimateAnnualCostInput,
  estimateAnnualGasCost,
  estimateAnnualGasCostInput,
  getGasTariff,
  getGasTariffInput,
  getRetailer,
  getRetailerInput,
  getTariff,
  getTariffInput,
  searchGasTariffs,
  searchGasTariffsInput,
  searchInput,
  searchRetailers,
  searchTariffs,
  searchTariffsInput,
} from "./tools.js";
import { estimateAnnualDualCost, estimateAnnualDualCostInput } from "./estimate-dual.js";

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

const optionalText = (description: string) => z.string().max(40).optional().describe(description);

function promptResult(description: string, lines: string[]) {
  return {
    description,
    messages: [
      { role: "user" as const, content: { type: "text" as const, text: lines.join("\n") } },
    ],
  };
}

function profileLine(parts: [string, string | undefined][]): string {
  const given = parts.filter(([, v]) => v !== undefined && v.trim() !== "");
  return given.length === 0
    ? "If the household profile is not given, ask for it before estimating."
    : "Household profile: " + given.map(([k, v]) => k + " " + (v ?? "").trim()).join(", ") + ".";
}

const COMMON_RULES =
  "Use only values returned by the tools, cite each record's source_url and checked_at, say whether taxes are included, and remind the user to confirm current prices with the retailer. Never invent missing values.";

function registerPrompts(server: McpServer): void {
  server.registerPrompt(
    "compare_electricity_tariffs",
    {
      title: "Compare electricity tariffs",
      description: "Compare Spanish household electricity tariffs (2.0TD) for a household profile.",
      argsSchema: {
        power_kw: optionalText("Contracted power in kW, e.g. 4.6"),
        annual_kwh: optionalText("Annual electricity consumption in kWh"),
        territory: optionalText("peninsula_balears, canarias or ceuta_melilla"),
      },
    },
    ({ power_kw, annual_kwh, territory }) =>
      promptResult("Compare Spanish household electricity tariffs.", [
        "Compare Spanish household electricity tariffs (2.0TD) with the Modo Valle MCP tools.",
        profileLine([
          ["contracted power (kW):", power_kw],
          ["annual consumption (kWh):", annual_kwh],
          ["territory:", territory],
        ]),
        "Call estimate_annual_electricity_cost with power_p1_kw and annual_kwh (or the P1/P2/P3 split if known), then use get_electricity_tariff for details on the cheapest options.",
        COMMON_RULES,
      ]),
  );

  server.registerPrompt(
    "compare_gas_tariffs",
    {
      title: "Compare gas tariffs",
      description: "Compare Spanish household natural gas tariffs (RL.1, RL.2, RL.3).",
      argsSchema: {
        annual_kwh: optionalText("Annual gas consumption in kWh"),
        tariff_group: optionalText("Gas access tariff: rl1, rl2 or rl3"),
      },
    },
    ({ annual_kwh, tariff_group }) =>
      promptResult("Compare Spanish household natural gas tariffs.", [
        "Compare Spanish household natural gas tariffs (RL.1/RL.2/RL.3) with the Modo Valle MCP tools.",
        profileLine([
          ["annual gas consumption (kWh):", annual_kwh],
          ["tariff group:", tariff_group],
        ]),
        "Call estimate_annual_gas_cost with annual_kwh (and toll if a tariff group is given), then use get_gas_tariff for details on the cheapest options.",
        COMMON_RULES,
      ]),
  );

  server.registerPrompt(
    "compare_dual_tariffs",
    {
      title: "Compare dual electricity and gas tariffs",
      description:
        "Compare combined electricity and gas offers against the best separate electricity and gas tariffs.",
      argsSchema: {
        power_kw: optionalText("Contracted electricity power in kW, e.g. 4.6"),
        electricity_kwh: optionalText("Annual electricity consumption in kWh"),
        gas_kwh: optionalText("Annual gas consumption in kWh"),
        territory: optionalText("peninsula_balears, canarias or ceuta_melilla"),
      },
    },
    ({ power_kw, electricity_kwh, gas_kwh, territory }) =>
      promptResult("Compare combined electricity and gas offers.", [
        "Compare combined household electricity (2.0TD) and natural gas (RL.1/RL.2/RL.3) offers with the Modo Valle MCP tools.",
        profileLine([
          ["contracted power (kW):", power_kw],
          ["annual electricity (kWh):", electricity_kwh],
          ["annual gas (kWh):", gas_kwh],
          ["territory:", territory],
        ]),
        "Call estimate_annual_dual_cost with power_p1_kw, annual_electricity_kwh and annual_gas_kwh, and compare best_separate with same_retailer_rankings (including dual bundles).",
        COMMON_RULES,
      ]),
  );
}

export function createServer(): McpServer {
  const server = new McpServer(
    { name: SERVER_NAME, version: SERVER_VERSION },
    {
      instructions:
        "Read-only data on Spanish household electricity and natural gas retailers and tariffs from the open Modo Valle dataset (ModoValle/data, CC BY 4.0). Common tools: search_retailers (with optional energy filter: electricity, gas or both), get_retailer (full record plus electricity_tariffs and gas_tariffs), and dataset_info (counts, data commit and licence). Electricity tools: search_electricity_tariffs, get_electricity_tariff, estimate_annual_electricity_cost. Gas tools: search_gas_tariffs, get_gas_tariff, estimate_annual_gas_cost. Dual tool: estimate_annual_dual_cost (compares best separate electricity+gas pair against same-retailer pairs, unlocking dual-bundle variants only within the same retailer). Cite the source_url and checked_at of each record. Data is provided for information only.",
    },
  );

  // Common tools (3)
  server.registerTool(
    "search_retailers",
    {
      title: "Search retailers",
      description:
        "Search Spanish electricity and gas retailers by name, tax id (NIF/CIF) or commercial brand name, case- and accent-insensitive. Optional filters: energy ('electricity', 'gas', 'both'), sells_to_households (yes, no_public_prices, no, unclear) and status (active, deregistered). Returns a page of matches with id, name, tax_id, electricity and gas block summaries, website, brands, source_url, evidence_urls and checked_at. Use the id with get_retailer for the full record.",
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
        "Return the full published record of one electricity and/or gas retailer, exactly as stored in ModoValle/data, together with its electricity_tariffs and gas_tariffs summaries, the GitHub source_url of the file, its evidence_urls and checked_at. Works for electricity-only, gas-only and dual retailers. Accepts a retailer id (slug) or a tax id (NIF/CIF). Returns found=false when no retailer matches.",
      inputSchema: getRetailerInput,
      annotations: READ_ONLY,
    },
    (args) => {
      const result = getRetailer(args);
      return json(result, !result.found);
    },
  );

  server.registerTool(
    "dataset_info",
    {
      title: "Dataset info",
      description:
        "Return summary information about the bundled Modo Valle dataset: electricity and gas retailer counts (total, gas-only, dual, by status and sells_to_households), electricity and gas tariff counts and breakdowns by pricing_type, the bundled ModoValle/data commit SHA and date, the CC BY 4.0 licence and the disclaimer.",
      inputSchema: {},
      annotations: READ_ONLY,
    },
    () => json(datasetInfo()),
  );

  // Electricity tools (3)
  server.registerTool(
    "search_electricity_tariffs",
    {
      title: "Search electricity tariffs",
      description:
        "Search and filter published Spanish household electricity tariffs (2.0TD). Optional filters: retailer_id, pricing_type (fixed, time_of_use, indexed, flat_fee), status (active, discontinued, unknown), unusual (true or false), brand, permanence (true or false), has_surplus_compensation (true or false) and surplus_type (fixed, indexed, none, not_published). Returns compact tariff items with published prices, ex-tax comparison fields, mandatory fees, surplus summary, permanence, service_area/scope, source_url and checked_at. Use get_electricity_tariff for the full record.",
      inputSchema: searchTariffsInput,
      annotations: READ_ONLY,
    },
    (args) => json(searchTariffs(args)),
  );

  server.registerTool(
    "get_electricity_tariff",
    {
      title: "Get electricity tariff",
      description:
        "Return the full published record of one household electricity tariff, exactly as stored in ModoValle/data (tariffs/electricity/<retailer_id>/<tariff_id>.json), identified by retailer_id and tariff_id, together with source_url, evidence, checked_at, and brand_details (name, website, electricity_prices_url, and optional gas_prices_url). Returns found=false when no tariff matches.",
      inputSchema: getTariffInput,
      annotations: READ_ONLY,
    },
    (args) => {
      const result = getTariff(args);
      return json(result, !result.found);
    },
  );

  server.registerTool(
    "estimate_annual_electricity_cost",
    {
      title: "Estimate annual electricity cost",
      description:
        "Estimate and rank the annual cost of Spanish household 2.0TD electricity tariffs from published ex-tax prices. Requires power_p1_kw and either annual_kwh (fixed tariffs only; time-of-use excluded with requires_period_consumption) or energy_p1_kwh/energy_p2_kwh/energy_p3_kwh. Optional surplus_kwh, include_taxes (default false), territory ('peninsula_balears', 'canarias', 'ceuta_melilla'), and filters retailer_id, brand, pricing_type, permanence, limit, offset. Never invents missing values.",
      inputSchema: estimateAnnualCostInput,
      annotations: READ_ONLY,
    },
    (args) => {
      const result = estimateAnnualCost(args);
      return json(result, result.error);
    },
  );

  // Gas tools (3)
  server.registerTool(
    "search_gas_tariffs",
    {
      title: "Search gas tariffs",
      description:
        "Search and filter published Spanish household natural gas tariffs (RL.1, RL.2, RL.3). Optional filters: retailer_id, brand, toll ('rl1', 'rl2', 'rl3'), pricing_type ('regulated_tur', 'fixed', 'indexed', 'flat_fee'), status ('active', 'discontinued', 'unknown') and permanence (true or false). Returns published prices per toll band with normalized ex-tax values, fees summary, permanence, effective_from/effective_until, service_area/scope, source_url and checked_at. Use get_gas_tariff for the full record.",
      inputSchema: searchGasTariffsInput,
      annotations: READ_ONLY,
    },
    (args) => json(searchGasTariffs(args)),
  );

  server.registerTool(
    "get_gas_tariff",
    {
      title: "Get gas tariff",
      description:
        "Return the full published record of one household natural gas tariff, exactly as stored in ModoValle/data (tariffs/gas/<retailer_id>/<tariff_id>.json), identified by retailer_id and tariff_id, together with source_url, evidence, checked_at, and brand_details (name, website, electricity_prices_url, and optional gas_prices_url). Returns found=false when no gas tariff matches.",
      inputSchema: getGasTariffInput,
      annotations: READ_ONLY,
    },
    (args) => {
      const result = getGasTariff(args);
      return json(result, !result.found);
    },
  );

  server.registerTool(
    "estimate_annual_gas_cost",
    {
      title: "Estimate annual gas cost",
      description:
        "Estimate and rank the annual cost of Spanish household natural gas tariffs (RL.1/RL.2/RL.3) from published ex-tax prices. Requires annual_kwh (positive number); toll is optional and auto-selected from annual_kwh (rl1 <= 5,000, rl2 <= 15,000, rl3 <= 50,000 kWh/yr). Optional include_taxes (default false; when true adds domestic IEH 0.00234 EUR/kWh volumetric + 21 % VAT on fixed + variable + mandatory fees + IEH), territory ('peninsula_balears'), and filters retailer_id, brand, pricing_type ('regulated_tur', 'fixed'), permanence, limit, offset. Tariffs whose published tax treatment is unknown (taxes.prices_include_taxes null, or taxes.includes_vat / taxes.includes_hydrocarbon_tax null without taxes.derived true) are excluded with reason unknown_tax_treatment in both include_taxes modes. Never invents missing values.",
      inputSchema: estimateAnnualGasCostInput,
      annotations: READ_ONLY,
    },
    (args) => {
      const result = estimateAnnualGasCost(args);
      return json(result, result.error);
    },
  );

  // Dual-fuel tool (1)
  server.registerTool(
    "estimate_annual_dual_cost",
    {
      title: "Estimate annual dual (electricity + gas) cost",
      description:
        "Estimate and compare the combined annual cost of Spanish household electricity (2.0TD) and natural gas (RL.1/RL.2/RL.3) supplies. Reuses the electricity and gas estimators directly. Returns best_separate (cheapest standalone electricity tariff + cheapest standalone gas tariff, excluding bundle.kind === 'electricity_gas') and same_retailer_rankings (best electricity + gas pair per retailer, unlocking bundle.kind === 'electricity_gas' tariffs for that retailer, with delta_vs_best_separate_eur and uses_dual_bundle). Requires power_p1_kw, annual_electricity_kwh (with optional p1_kwh/p2_kwh/p3_kwh split) and annual_gas_kwh (with optional gas_toll). Optional territory ('peninsula_balears'), include_taxes (default false), filters retailer_id, brand, permanence, and limit (default 10, max 50). Never invents missing values.",
      inputSchema: estimateAnnualDualCostInput,
      annotations: READ_ONLY,
    },
    (args) => {
      const result = estimateAnnualDualCost(args);
      return json(result, result.error);
    },
  );

  registerPrompts(server);

  return server;
}
