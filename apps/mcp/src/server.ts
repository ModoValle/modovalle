/** MCP server definition: three read-only tools over the bundled retailer data. */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

import {
  datasetInfo,
  getRetailer,
  getRetailerInput,
  searchInput,
  searchRetailers,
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
        "Read-only data on Spanish electricity retailers from the open Modo Valle dataset (ModoValle/data, CC BY 4.0). Use search_retailers to find retailers by name or tax id, get_retailer to read one full record, and dataset_info for counts, the data commit and the licence. Cite the source_url and checked_at of each record. Data is provided for information only.",
    },
  );

  server.registerTool(
    "search_retailers",
    {
      title: "Search retailers",
      description:
        "Search Spanish electricity retailers by name or tax id (NIF/CIF), case- and accent-insensitive. Optional filters: sells_to_households (yes, no_public_prices, no, unclear) and status (active, deregistered). Returns a page of matches with id, name, tax_id, status, sells_to_households, website, the GitHub source_url of the retailer file, its evidence_urls and checked_at. Use the id with get_retailer for the full record.",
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
        "Return the full published record of one retailer by its id (slug), exactly as stored in ModoValle/data, together with the GitHub source_url of the file, its evidence_urls and checked_at. Unknown values are null. Returns found=false when no retailer matches.",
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
        "Describe the bundled dataset: number of retailers, counts by census status (active, deregistered) and by sells_to_households, the data commit (data_commit, data_date and its GitHub URL), the CC BY 4.0 licence and the disclaimer. The data is a snapshot bundled at deploy time.",
      annotations: READ_ONLY,
    },
    () => json(datasetInfo()),
  );

  return server;
}
