/** MCP server card metadata served at /.well-known/mcp/server-card.json. */
import { SERVER_NAME, SERVER_VERSION } from "./server.js";

export const SERVER_CARD_PATH = "/.well-known/mcp/server-card.json";
export const AI_CATALOG_PATH = "/.well-known/ai-catalog.json";
export const SERVER_CARD_SCHEMA =
  "https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json";
export const SERVER_CARD_URL = "https://modovalle.app" + SERVER_CARD_PATH;

const TOOLS: [string, string][] = [
  ["search_retailers", "Search electricity and gas retailers by name, tax id or brand."],
  ["get_retailer", "Full published record of one retailer plus its tariff lists."],
  ["dataset_info", "Dataset counts, bundled data commit and licence."],
  ["search_electricity_tariffs", "List household electricity tariffs (2.0TD)."],
  ["get_electricity_tariff", "Full published record of one electricity tariff."],
  ["estimate_annual_electricity_cost", "Estimate and rank annual household electricity costs."],
  ["search_gas_tariffs", "List household natural gas tariffs (RL.1/RL.2/RL.3)."],
  ["get_gas_tariff", "Full published record of one gas tariff."],
  ["estimate_annual_gas_cost", "Estimate and rank annual household gas costs."],
  ["estimate_annual_dual_cost", "Compare combined electricity and gas costs."],
];

export function buildServerCard(): Record<string, unknown> {
  return {
    // SEP-2127 MCP Server Card fields (validated by directory crawlers such as PulseMCP).
    $schema: SERVER_CARD_SCHEMA,
    name: "app.modovalle/modovalle",
    version: SERVER_VERSION,
    title: "Modo Valle",
    description:
      "Read-only Spanish household electricity and gas tariffs and retailers (CC BY 4.0).",
    websiteUrl: "https://modovalle.app",
    remotes: [
      {
        type: "streamable-http",
        url: "https://mcp.modovalle.app",
        supportedProtocolVersions: ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"],
      },
    ],
    // Additional Modo Valle metadata.
    serverInfo: {
      name: SERVER_NAME,
      version: SERVER_VERSION,
      title: "Modo Valle",
      description:
        "Free public read-only MCP server over the Modo Valle open dataset (CC BY 4.0) of Spanish household electricity and natural gas retailers and tariffs.",
    },
    endpoint: "https://mcp.modovalle.app",
    transport: "streamable-http",
    authentication: { required: false },
    capabilities: { tools: true, prompts: true, resources: false },
    tools: TOOLS.map(([name, description]) => ({ name, description, readOnly: true })),
    prompts: [
      {
        name: "compare_electricity_tariffs",
        description: "Compare household electricity tariffs.",
      },
      { name: "compare_gas_tariffs", description: "Compare household natural gas tariffs." },
      {
        name: "compare_dual_tariffs",
        description: "Compare combined electricity and gas offers against separate tariffs.",
      },
    ],
    website: "https://modovalle.app",
    documentation: "https://modovalle.app/mcp/",
    llms_txt: "https://modovalle.app/llms.txt",
    license: "CC-BY-4.0",
  };
}

export function renderServerCardJson(): string {
  return JSON.stringify(buildServerCard(), null, 2) + "\n";
}

/** AI Catalog (MCP discovery) listing the Modo Valle server card. */
export function buildAiCatalog(): Record<string, unknown> {
  return {
    specVersion: "1.0",
    host: { identifier: "https://modovalle.app", displayName: "Modo Valle" },
    entries: [
      {
        identifier: "urn:air:modovalle.app:mcp:modovalle",
        type: "application/mcp-server-card+json",
        url: SERVER_CARD_URL,
        displayName: "Modo Valle",
        description:
          "Read-only Spanish household electricity and gas tariffs and retailers (CC BY 4.0).",
      },
    ],
  };
}

export function renderAiCatalogJson(): string {
  return JSON.stringify(buildAiCatalog(), null, 2) + "\n";
}
