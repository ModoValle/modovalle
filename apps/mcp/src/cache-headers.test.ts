/**
 * Every response from the MCP endpoint must be uncacheable by CDNs and shared
 * caches, and must vary on Accept, because the response depends on the method
 * and the Accept header.
 */
import http from "node:http";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { startLocalServer } from "./local-server.js";

let baseUrl = "";
let close: () => Promise<void> = () => Promise.resolve();

beforeAll(async () => {
  const { server, url } = await startLocalServer();
  baseUrl = url;
  close = () =>
    new Promise((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections();
    });
});

afterAll(async () => {
  await close();
});

interface Result {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: string;
}

/** Sends a request and resolves as soon as the response headers arrive (SSE streams stay open). */
function send(
  path: string,
  options: { method?: string; host?: string; accept?: string; body?: string } = {},
): Promise<Result> {
  return new Promise((resolve, reject) => {
    const target = new URL(baseUrl + path);
    const req = http.request(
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
        // Headers have arrived. Resolve now: SSE streams stay open.
        let body = "";
        res.setEncoding("utf8");
        res.on("data", (chunk: string) => (body += chunk));
        setTimeout(() => {
          resolve({ status: res.statusCode ?? 0, headers: res.headers, body });
          res.destroy();
        }, 100);
      },
    );
    req.on("error", reject);
    if (options.body) req.write(options.body);
    req.end();
  });
}

function expectNoStore(res: Result): void {
  expect(res.headers["cache-control"]).toBe("no-store");
  expect(
    String(res.headers.vary ?? "")
      .toLowerCase()
      .split(/\s*,\s*/),
  ).toContain("accept");
}

const BROWSER_ACCEPT = "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8";
const MCP_ACCEPT = "application/json, text/event-stream";

function rpc(method: string, params?: unknown): string {
  return JSON.stringify({ jsonrpc: "2.0", id: 1, method, ...(params ? { params } : {}) });
}

describe("cache headers on the MCP endpoint", () => {
  it("sets no-store and Vary: Accept on the browser GET at / on the MCP host", async () => {
    const res = await send("/", { host: "mcp.modovalle.app", accept: BROWSER_ACCEPT });
    expect(res.status).toBe(200);
    expect(res.body).toContain("modovalle MCP server");
    expectNoStore(res);
  });

  it("sets no-store and Vary: Accept on the browser GET at /mcp", async () => {
    const res = await send("/mcp", { accept: BROWSER_ACCEPT });
    expect(res.status).toBe(200);
    expectNoStore(res);
  });

  it("sets no-store and Vary: Accept on a browser HEAD", async () => {
    const res = await send("/mcp", { method: "HEAD", accept: BROWSER_ACCEPT });
    expect(res.status).toBe(200);
    expectNoStore(res);
  });

  it("sets no-store and Vary: Accept on MCP POST responses", async () => {
    for (const body of [
      rpc("initialize", {
        protocolVersion: "2025-06-18",
        capabilities: {},
        clientInfo: { name: "t", version: "0" },
      }),
      rpc("tools/list"),
      rpc("tools/call", { name: "dataset_info", arguments: {} }),
    ]) {
      const res = await send("/mcp", { method: "POST", accept: MCP_ACCEPT, body });
      expect(res.status).toBe(200);
      expectNoStore(res);
    }
  });

  it("sets no-store and Vary: Accept on MCP POST at / on the MCP host", async () => {
    const res = await send("/", {
      method: "POST",
      host: "mcp.modovalle.app",
      accept: MCP_ACCEPT,
      body: rpc("tools/call", { name: "dataset_info", arguments: {} }),
    });
    expect(res.status).toBe(200);
    expectNoStore(res);
  });

  it("sets no-store and Vary: Accept on the 406 GET path", async () => {
    const res = await send("/mcp", { accept: "*/*" });
    expect(res.status).toBe(406);
    expectNoStore(res);
  });

  it("sets no-store and Vary: Accept on the SSE GET path", async () => {
    const res = await send("/mcp", { accept: "text/event-stream" });
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toContain("text/event-stream");
    expectNoStore(res);
  });

  it("sets no-store and Vary: Accept on OPTIONS and DELETE", async () => {
    const options = await send("/mcp", { method: "OPTIONS" });
    expect(options.status).toBe(204);
    expectNoStore(options);
    const del = await send("/mcp", { method: "DELETE", accept: MCP_ACCEPT });
    expectNoStore(del);
  });

  it("sets no-store and Vary: Accept on error responses to invalid POST bodies", async () => {
    const res = await send("/mcp", { method: "POST", accept: MCP_ACCEPT, body: "{not json" });
    expect(res.status).toBeGreaterThanOrEqual(400);
    expectNoStore(res);
  });
});
