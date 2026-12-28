import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { startLocalServer } from "./local-server.js";
import {
  AI_CATALOG_PATH,
  SERVER_CARD_PATH,
  SERVER_CARD_URL,
  buildAiCatalog,
  buildServerCard,
} from "./server-card.js";

let baseUrl = "";
let close: () => Promise<void> = () => Promise.resolve();

beforeAll(async () => {
  const started = await startLocalServer();
  baseUrl = started.url;
  close = () =>
    new Promise((resolve) => {
      started.server.close(() => resolve());
    });
});

afterAll(async () => {
  await close();
});

describe("server card", () => {
  it("lives at the well-known path and satisfies the SEP-2127 required fields", () => {
    expect(SERVER_CARD_PATH).toBe("/.well-known/mcp/server-card.json");
    const card = buildServerCard();
    expect(card.$schema).toBe(
      "https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json",
    );
    expect(card.name).toMatch(/^[a-zA-Z0-9.-]+\/[a-zA-Z0-9._-]+$/);
    expect(typeof card.version).toBe("string");
    const description = card.description as string;
    expect(description.length).toBeGreaterThan(0);
    expect(description.length).toBeLessThanOrEqual(100);
    expect(card.remotes).toEqual([
      expect.objectContaining({ type: "streamable-http", url: "https://mcp.modovalle.app" }),
    ]);
  });

  it("keeps the Modo Valle metadata and lists 10 read-only tools and 3 prompts", () => {
    const card = buildServerCard() as {
      endpoint: string;
      transport: string;
      authentication: { required: boolean };
      tools: { name: string; readOnly: boolean }[];
      prompts: { name: string }[];
      license: string;
    };
    expect(card.endpoint).toBe("https://mcp.modovalle.app");
    expect(card.transport).toBe("streamable-http");
    expect(card.authentication.required).toBe(false);
    expect(card.tools).toHaveLength(10);
    expect(card.tools.every((t) => t.readOnly)).toBe(true);
    expect(card.prompts.map((p) => p.name)).toEqual([
      "compare_electricity_tariffs",
      "compare_gas_tariffs",
      "compare_dual_tariffs",
    ]);
    expect(card.license).toBe("CC-BY-4.0");
  });
});

describe("AI catalog", () => {
  it("points to the server card on modovalle.app", () => {
    expect(AI_CATALOG_PATH).toBe("/.well-known/ai-catalog.json");
    const catalog = buildAiCatalog() as {
      specVersion: string;
      entries: { identifier: string; type: string; url?: string; data?: unknown }[];
    };
    expect(catalog.specVersion).toBe("1.0");
    expect(catalog.entries).toHaveLength(1);
    const [entry] = catalog.entries;
    expect(entry?.identifier).toBe("urn:air:modovalle.app:mcp:modovalle");
    expect(entry?.type).toBe("application/mcp-server-card+json");
    expect(entry?.url).toBe("https://modovalle.app/.well-known/mcp/server-card.json");
    expect(entry?.url).toBe(SERVER_CARD_URL);
    expect(entry?.data).toBeUndefined();
  });
});

describe("MCP annotations and prompts", () => {
  it("marks all tools read-only and exposes the three prompts", async () => {
    const client = new Client({ name: "card-test", version: "0.0.0" });
    await client.connect(new StreamableHTTPClientTransport(new URL(baseUrl + "/mcp")));
    const { tools } = await client.listTools();
    expect(tools).toHaveLength(10);
    for (const tool of tools) {
      expect(tool.annotations).toMatchObject({
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      });
    }
    const { prompts } = await client.listPrompts();
    expect(prompts.map((p) => p.name).sort()).toEqual([
      "compare_dual_tariffs",
      "compare_electricity_tariffs",
      "compare_gas_tariffs",
    ]);
    const got = await client.getPrompt({
      name: "compare_electricity_tariffs",
      arguments: { power_kw: "4.6", annual_kwh: "3000" },
    });
    const text = (got.messages[0]?.content as { text: string }).text;
    expect(text).toContain("estimate_annual_electricity_cost");
    expect(text).toContain("4.6");
    await client.close();
  });
});
