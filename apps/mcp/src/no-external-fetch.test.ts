/**
 * Rule: the data is bundled at build time and loaded into memory once
 * per instance. No request may ever reach GitHub, a retailer website or any
 * other external source; the data only refreshes with a new deploy.
 *
 * This test makes every network primitive throw, then calls all three tools over
 * Streamable HTTP and checks that none of them was used.
 */
import http from "node:http";
import https from "node:https";
import net from "node:net";
import tls from "node:tls";
import dns from "node:dns";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { startLocalServer } from "./local-server.js";

const attempts: string[] = [];

const LOOPBACK = new Set(["127.0.0.1", "::1", "localhost"]);

function blocked(name: string) {
  return () => {
    attempts.push(name);
    throw new Error(`Network access blocked in test: ${name}`);
  };
}

/**
 * Wraps a socket connector (net.connect, tls.connect). Connections to the local
 * test server are allowed; any other target is recorded and refused.
 */
function localOnlyConnect<T extends (...args: never[]) => unknown>(name: string, original: T): T {
  return function (this: unknown, ...args: unknown[]) {
    const [first, second] = args;
    let host: string | undefined;
    if (typeof first === "object" && first !== null) {
      const o = first as { host?: string; hostname?: string; path?: string };
      host = o.path !== undefined ? "localhost" : (o.host ?? o.hostname ?? "localhost");
    } else if (typeof first === "number") {
      host = typeof second === "string" ? second : "localhost";
    } else if (typeof first === "string") {
      host = "localhost"; // Unix socket path
    }
    if (host === undefined || !LOOPBACK.has(host)) {
      attempts.push(`${name} ${String(host)}`);
      throw new Error(`External connection blocked in test: ${name} ${String(host)}`);
    }
    return (original as unknown as (...a: unknown[]) => unknown).apply(this, args);
  } as unknown as T;
}

const realNetConnect = net.connect;
const realTlsConnect = tls.connect;

let baseUrl = "";
let close: () => Promise<void> = () => Promise.resolve();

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
  vi.restoreAllMocks();
});

describe("no external fetch at request time", () => {
  it("serves all six tools, including the estimate tool, without any network call", async () => {
    const realFetch = globalThis.fetch;
    const spies = [
      vi.spyOn(globalThis, "fetch").mockImplementation(blocked("fetch")),
      vi.spyOn(http, "request").mockImplementation(blocked("http.request")),
      vi.spyOn(http, "get").mockImplementation(blocked("http.get")),
      vi.spyOn(https, "request").mockImplementation(blocked("https.request")),
      vi.spyOn(https, "get").mockImplementation(blocked("https.get")),
      vi
        .spyOn(net, "connect")
        .mockImplementation(localOnlyConnect<typeof net.connect>("net.connect", realNetConnect)),
      vi
        .spyOn(tls, "connect")
        .mockImplementation(localOnlyConnect<typeof tls.connect>("tls.connect", realTlsConnect)),
      vi.spyOn(dns, "lookup").mockImplementation(blocked("dns.lookup")),
    ];

    // The MCP client itself must talk to the local server, so give it a fetch that
    // only allows 127.0.0.1 and records anything else as an external attempt.
    const localOnlyFetch: typeof fetch = (input, init) => {
      const target = new URL(
        typeof input === "string" ? input : input instanceof URL ? input : input.url,
      );
      if (target.hostname !== "127.0.0.1") {
        attempts.push(`fetch ${target.href}`);
        throw new Error(`External fetch blocked: ${target.href}`);
      }
      return realFetch(input, init);
    };
    spies[0]?.mockImplementation(localOnlyFetch as never);

    try {
      const client = new Client({ name: "no-fetch-test", version: "0.0.0" });
      await client.connect(
        new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp`), { fetch: localOnlyFetch }),
      );
      const calls = [
        { name: "dataset_info", arguments: {} },
        { name: "search_retailers", arguments: { query: "energia", limit: 5 } },
        { name: "get_retailer", arguments: { id: "electra-norte" } },
        {
          name: "search_electricity_tariffs",
          arguments: { retailer_id: "a-tu-lado-energia", limit: 5 },
        },
        {
          name: "estimate_annual_electricity_cost",
          arguments: { power_p1_kw: 4.6, annual_kwh: 3000, surplus_kwh: 500, include_taxes: true },
        },
        {
          name: "get_electricity_tariff",
          arguments: { retailer_id: "a-tu-lado-energia", tariff_id: "discriminacion-horaria" },
        },
      ];
      for (const call of calls) {
        const result = await client.callTool(call);
        expect(result.isError ?? false).toBe(false);
      }
      await client.close();
    } finally {
      for (const spy of spies) spy.mockRestore();
    }
    expect(attempts).toEqual([]);
  });
});
