/**
 * End-to-end test: starts the local HTTP server and calls the three tools with
 * the MCP client SDK over Streamable HTTP.
 *
 * Set MCP_TRANSCRIPT=/path/to/file.md to save the JSON-RPC requests and responses.
 */
import { writeFile } from "node:fs/promises";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { startLocalServer } from "./local-server.js";

let baseUrl = "";
let close: () => Promise<void> = () => Promise.resolve();
const transcript: string[] = [];
const FENCE = "\u0060\u0060\u0060";

/** Records the JSON-RPC messages sent to and received from the server. */
const recordingFetch: typeof fetch = async (input, init) => {
  const response = await fetch(input, init);
  if (typeof init?.body === "string") {
    transcript.push("### Request\n\n" + FENCE + "json\n" + pretty(init.body) + "\n" + FENCE + "\n");
    const text = await response.clone().text();
    transcript.push(
      "### Response (HTTP " +
        response.status +
        ", " +
        (response.headers.get("content-type") ?? "") +
        ")\n\n" +
        FENCE +
        "json\n" +
        pretty(text) +
        "\n" +
        FENCE +
        "\n",
    );
  }
  return response;
};

function pretty(text: string): string {
  try {
    const parsed: unknown = JSON.parse(text);
    // Tool results carry the JSON payload as text; expand it for readability.
    const expand = (value: unknown): unknown => {
      if (Array.isArray(value)) return value.map(expand);
      if (typeof value === "object" && value !== null) {
        return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, expand(v)]));
      }
      if (typeof value === "string" && value.trimStart().startsWith("{")) {
        try {
          return JSON.parse(value) as unknown;
        } catch {
          return value;
        }
      }
      return value;
    };
    return JSON.stringify(expand(parsed), null, 2);
  } catch {
    return text;
  }
}

beforeAll(async () => {
  const { server, url } = await startLocalServer();
  baseUrl = url;
  close = () =>
    new Promise((resolve) => {
      server.close(() => resolve());
    });
});

afterAll(async () => {
  await close();
  const path = process.env.MCP_TRANSCRIPT;
  if (path) await writeFile(path, transcript.join("\n"));
});

function textOf(result: Awaited<ReturnType<Client["callTool"]>>): Record<string, unknown> {
  const content = result.content as { type: string; text: string }[];
  const first = content[0];
  if (!first || first.type !== "text") throw new Error("Expected text content");
  return JSON.parse(first.text) as Record<string, unknown>;
}

describe("MCP over Streamable HTTP (end to end)", () => {
  it("lists and calls the three tools", async () => {
    const client = new Client({ name: "e2e", version: "0.0.0" });
    const transport = new StreamableHTTPClientTransport(new URL(baseUrl + "/mcp"), {
      fetch: recordingFetch,
    });
    await client.connect(transport);

    const tools = await client.listTools();
    expect(tools.tools.map((t) => t.name).sort()).toEqual([
      "dataset_info",
      "get_retailer",
      "search_retailers",
    ]);
    for (const tool of tools.tools) {
      expect(tool.description ?? "").not.toBe("");
      expect(tool.annotations?.readOnlyHint).toBe(true);
    }

    const info = textOf(await client.callTool({ name: "dataset_info", arguments: {} }));
    expect(info.retailers).toBeGreaterThan(0);
    expect(info.license).toBe("CC BY 4.0");
    expect(info).toHaveProperty("data_commit");
    expect(info).toHaveProperty("data_date");

    const search = textOf(
      await client.callTool({
        name: "search_retailers",
        arguments: { query: "energia", status: "active", limit: 3 },
      }),
    );
    const results = search.results as { id: string; source_url: string }[];
    expect(results.length).toBeGreaterThan(0);
    expect(results.length).toBeLessThanOrEqual(3);
    for (const r of results) {
      expect(r.source_url).toMatch(/^https:\/\/github\.com\/ModoValle\/data\/blob\//);
      expect(r).toHaveProperty("checked_at");
    }

    const id = results[0]?.id ?? "";
    const got = textOf(await client.callTool({ name: "get_retailer", arguments: { id } }));
    expect(got.found).toBe(true);
    expect((got.retailer as { id: string }).id).toBe(id);

    const missing = await client.callTool({
      name: "get_retailer",
      arguments: { id: "no-such-id" },
    });
    expect(missing.isError).toBe(true);
    expect(textOf(missing).found).toBe(false);

    await client.close();
  });

  it("answers without a session id (stateless)", async () => {
    const response = await fetch(baseUrl + "/mcp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("mcp-session-id")).toBeNull();
  });

  it("serves 404 outside /mcp", async () => {
    const response = await fetch(baseUrl + "/elsewhere");
    expect(response.status).toBe(404);
  });
});
