/**
 * End-to-end test: starts the local HTTP server and calls the tools with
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
  it("lists and calls all ten tools", async () => {
    const client = new Client({ name: "e2e", version: "0.0.0" });
    const transport = new StreamableHTTPClientTransport(new URL(baseUrl + "/mcp"), {
      fetch: recordingFetch,
    });
    await client.connect(transport);

    const tools = await client.listTools();
    const names = tools.tools.map((t) => t.name).sort();
    expect(names).toEqual([
      "dataset_info",
      "estimate_annual_dual_cost",
      "estimate_annual_electricity_cost",
      "estimate_annual_gas_cost",
      "get_electricity_tariff",
      "get_gas_tariff",
      "get_retailer",
      "search_electricity_tariffs",
      "search_gas_tariffs",
      "search_retailers",
    ]);
    expect(names).not.toContain("search_tariffs");
    expect(names).not.toContain("get_tariff");
    expect(names).not.toContain("estimate_annual_cost");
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

    expect(Array.isArray(got.electricity_tariffs)).toBe(true);
    expect(Array.isArray(got.gas_tariffs)).toBe(true);
    expect(info).toHaveProperty("electricity_tariffs");
    expect(info).toHaveProperty("gas_tariffs");
    expect(info).toHaveProperty("gas_tariffs_by_pricing_type");

    const tariffSearch = textOf(
      await client.callTool({ name: "search_electricity_tariffs", arguments: { limit: 3 } }),
    );
    const tariffs = tariffSearch.results as { retailer_id: string; tariff_id: string }[];
    expect(tariffSearch.total_matches).toBeGreaterThan(0);
    expect(tariffs.length).toBeLessThanOrEqual(3);
    const first = tariffs[0];
    if (!first) throw new Error("Expected at least one tariff");
    const tariff = textOf(
      await client.callTool({
        name: "get_electricity_tariff",
        arguments: { retailer_id: first.retailer_id, tariff_id: first.tariff_id },
      }),
    );
    expect(tariff.found).toBe(true);
    expect((tariff.tariff as { tariff_id: string }).tariff_id).toBe(first.tariff_id);
    expect(tariff).toHaveProperty("evidence");
    expect(tariff).toHaveProperty("checked_at");

    for (const t of tariffs as Record<string, unknown>[]) {
      for (const key of [
        "prices_ex_tax",
        "energy_price_eur_kwh_ex_tax",
        "power_price_eur_kw_day_ex_tax",
        "mandatory_fees_eur_month_ex_tax",
        "surplus_compensation",
        "permanence",
        "permanence_months",
        "service_area",
      ]) {
        expect(t).toHaveProperty(key);
      }
      expect(typeof t.prices_ex_tax).toBe("boolean");
    }
    const listedTariffs = (await client.listTools()).tools.find(
      (t) => t.name === "search_electricity_tariffs",
    );
    const filterNames = Object.keys(listedTariffs?.inputSchema.properties ?? {});
    for (const f of ["permanence", "has_surplus_compensation", "surplus_type"]) {
      expect(filterNames).toContain(f);
    }
    const noLockIn = textOf(
      await client.callTool({
        name: "search_electricity_tariffs",
        arguments: { permanence: false, limit: 100 },
      }),
    );
    expect(noLockIn.total_matches).toBeGreaterThan(0);
    for (const t of noLockIn.results as { permanence: boolean | null }[]) {
      expect(t.permanence).toBe(false);
    }
    const fixedSurplus = textOf(
      await client.callTool({
        name: "search_electricity_tariffs",
        arguments: { surplus_type: "fixed", has_surplus_compensation: true, limit: 100 },
      }),
    );
    for (const t of fixedSurplus.results as {
      surplus_compensation: { type: string } | null;
    }[]) {
      expect(t.surplus_compensation?.type).toBe("fixed");
    }

    const estimate = textOf(
      await client.callTool({
        name: "estimate_annual_electricity_cost",
        arguments: {
          power_p1_kw: 4.6,
          power_p2_kw: 4.6,
          energy_p1_kwh: 1000,
          energy_p2_kwh: 1000,
          energy_p3_kwh: 1500,
          include_taxes: true,
          territory: "peninsula_balears",
          limit: 5,
        },
      }),
    );
    expect(estimate.error).toBe(false);
    expect(estimate.comparable_count).toBeGreaterThan(0);
    const ranked = estimate.results as { breakdown: { total_annual_eur: number } }[];
    expect(ranked.length).toBeLessThanOrEqual(5);
    for (let i = 1; i < ranked.length; i++) {
      expect(ranked[i]!.breakdown.total_annual_eur).toBeGreaterThanOrEqual(
        ranked[i - 1]!.breakdown.total_annual_eur,
      );
    }
    expect((estimate.taxes as { applied: boolean }).applied).toBe(true);
    const badEstimate = await client.callTool({
      name: "estimate_annual_electricity_cost",
      arguments: { power_p1_kw: 4.6 },
    });
    expect(badEstimate.isError).toBe(true);

    const missingTariff = await client.callTool({
      name: "get_electricity_tariff",
      arguments: { retailer_id: first.retailer_id, tariff_id: "no-such-tariff" },
    });
    expect(missingTariff.isError).toBe(true);
    expect(textOf(missingTariff).found).toBe(false);

    const missing = await client.callTool({
      name: "get_retailer",
      arguments: { id: "no-such-id" },
    });
    expect(missing.isError).toBe(true);
    expect(textOf(missing).found).toBe(false);

    // Brand fields: the bundled data may or may not use brands yet, but the
    // fields and the brand filter are always part of the tool contract.
    for (const r of results as Record<string, unknown>[]) expect(r).toHaveProperty("brands");
    for (const t of tariffs as Record<string, unknown>[]) expect(t).toHaveProperty("brand");
    for (const t of got.electricity_tariffs as Record<string, unknown>[])
      expect(t).toHaveProperty("brand");
    for (const t of got.gas_tariffs as Record<string, unknown>[]) expect(t).toHaveProperty("brand");
    expect(tariff).toHaveProperty("brand_details");
    const listed = await client.listTools();
    const searchTariffsTool = listed.tools.find((t) => t.name === "search_electricity_tariffs");
    expect(Object.keys(searchTariffsTool?.inputSchema.properties ?? {})).toContain("brand");
    const byBrand = textOf(
      await client.callTool({
        name: "search_electricity_tariffs",
        arguments: { brand: "no-such-brand-for-this-test" },
      }),
    );
    expect(byBrand.total_matches).toBe(0);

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

async function rawRequest(
  url: string,
  options: { method?: string; host?: string; accept?: string; body?: string } = {},
): Promise<{ status: number; contentType: string; body: string }> {
  const { request } = await import("node:http");
  return new Promise((resolve, reject) => {
    const target = new URL(url);
    const req = request(
      {
        hostname: target.hostname,
        port: target.port,
        path: target.pathname,
        method: options.method ?? "GET",
        headers: {
          ...(options.host ? { host: options.host } : {}),
          ...(options.accept ? { accept: options.accept } : {}),
          ...(options.body ? { "content-type": "application/json" } : {}),
        },
      },
      (res) => {
        let body = "";
        res.setEncoding("utf8");
        res.on("data", (chunk: string) => (body += chunk));
        res.on("end", () =>
          resolve({
            status: res.statusCode ?? 0,
            contentType: String(res.headers["content-type"] ?? ""),
            body,
          }),
        );
      },
    );
    req.on("error", reject);
    if (options.body) req.write(options.body);
    req.end();
  });
}

const BROWSER_ACCEPT = "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8";

describe("host routing and browser GET (local server mirrors Vercel routing)", () => {
  it("answers a browser GET on mcp.modovalle.app/ with a JSON description", async () => {
    const res = await rawRequest(baseUrl + "/", {
      host: "mcp.modovalle.app",
      accept: BROWSER_ACCEPT,
    });
    expect(res.status).toBe(200);
    expect(res.contentType).toContain("application/json");
    const body = JSON.parse(res.body) as Record<string, unknown>;
    expect(body.endpoint).toBe("https://mcp.modovalle.app");
    expect(body.website).toBe("https://modovalle.app");
    expect(String(body.transport)).toContain("Streamable HTTP");
  });

  it("answers a browser GET on /mcp with the same description", async () => {
    const res = await rawRequest(baseUrl + "/mcp", { accept: BROWSER_ACCEPT });
    expect(res.status).toBe(200);
    expect((JSON.parse(res.body) as { endpoint: string }).endpoint).toBe(
      "https://mcp.modovalle.app",
    );
  });

  it("serves MCP POST on mcp.modovalle.app/", async () => {
    const res = await rawRequest(baseUrl + "/", {
      method: "POST",
      host: "mcp.modovalle.app",
      accept: "application/json, text/event-stream",
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "dataset_info", arguments: {} },
      }),
    });
    expect(res.status).toBe(200);
    expect(res.body).toContain("data_commit");
  });

  it("does not serve MCP POST at / on other hosts", async () => {
    const res = await rawRequest(baseUrl + "/", {
      method: "POST",
      host: "modovalle.app",
      accept: "application/json, text/event-stream",
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    expect(res.status).toBe(404);
  });
});
