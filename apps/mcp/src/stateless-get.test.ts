/**
 * The stateless MCP endpoint does not offer the standalone GET SSE stream.
 * A GET with Accept: text/event-stream must be answered immediately with
 * 405 Method Not Allowed instead of opening a stream that stays open until the
 * hosting platform stops the invocation at its time limit.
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
  ms: number;
}

/** Sends a request and resolves only when the response has fully ended. */
function send(
  path: string,
  options: { method?: string; host?: string; accept?: string; body?: string } = {},
): Promise<Result> {
  return new Promise((resolve, reject) => {
    const started = Date.now();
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
        let body = "";
        res.setEncoding("utf8");
        res.on("data", (chunk: string) => (body += chunk));
        res.on("end", () =>
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body,
            ms: Date.now() - started,
          }),
        );
      },
    );
    req.on("error", reject);
    req.setTimeout(5000, () => req.destroy(new Error("response did not end within 5 seconds")));
    if (options.body) req.write(options.body);
    req.end();
  });
}

const MCP_ACCEPT = "application/json, text/event-stream";
const BROWSER_ACCEPT = "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8";

describe("stateless GET SSE stream", () => {
  const cases: { name: string; path: string; host?: string; accept: string }[] = [
    {
      name: "GET / on mcp.modovalle.app",
      path: "/",
      host: "mcp.modovalle.app",
      accept: "text/event-stream",
    },
    { name: "GET /mcp", path: "/mcp", accept: "text/event-stream" },
    { name: "GET /mcp with the MCP Accept header", path: "/mcp", accept: MCP_ACCEPT },
    {
      name: "GET / on mcp.modovalle.app from a browser that also accepts event streams",
      path: "/",
      host: "mcp.modovalle.app",
      accept: "text/html, text/event-stream",
    },
  ];

  for (const c of cases) {
    it("answers " + c.name + " immediately with 405 and Allow: POST, OPTIONS", async () => {
      const res = await send(c.path, {
        ...(c.host === undefined ? {} : { host: c.host }),
        accept: c.accept,
      });
      expect(res.status).toBe(405);
      expect(res.headers.allow).toBe("POST, OPTIONS");
      expect(res.headers["content-type"]).toContain("application/json");
      expect(res.headers["cache-control"]).toBe("no-store");
      expect(res.headers["access-control-allow-origin"]).toBe("*");
      expect(res.body).not.toContain("text/event-stream\n");
      const body = JSON.parse(res.body) as { error: { message: string } };
      expect(body.error.message).toContain("POST");
      expect(res.ms).toBeLessThan(2000);
    });
  }

  it("still answers a plain browser GET with the JSON description", async () => {
    const res = await send("/", { host: "mcp.modovalle.app", accept: BROWSER_ACCEPT });
    expect(res.status).toBe(200);
    expect(res.body).toContain("modovalle MCP server");
  });

  it("answers a GET without text/event-stream with 405 and Allow: POST, OPTIONS", async () => {
    const res = await send("/mcp", { accept: "*/*" });
    expect(res.status).toBe(405);
    expect(res.headers.allow).toBe("POST, OPTIONS");
  });

  for (const c of [
    { name: "HEAD /mcp", path: "/mcp" },
    { name: "HEAD / on mcp.modovalle.app", path: "/", host: "mcp.modovalle.app" },
  ] as { name: string; path: string; host?: string }[]) {
    it("answers " + c.name + " immediately with 405 and Allow: POST, OPTIONS", async () => {
      const res = await send(c.path, {
        method: "HEAD",
        ...(c.host === undefined ? {} : { host: c.host }),
        accept: MCP_ACCEPT,
      });
      expect(res.status).toBe(405);
      expect(res.headers.allow).toBe("POST, OPTIONS");
      expect(res.ms).toBeLessThan(2000);
    });
  }

  it("still answers a browser HEAD with the JSON description status", async () => {
    const res = await send("/mcp", { method: "HEAD", accept: BROWSER_ACCEPT });
    expect(res.status).toBe(200);
  });

  it("answers MCP POST requests and notifications promptly and closes the response", async () => {
    const calls = [
      {
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2025-06-18",
          capabilities: {},
          clientInfo: { name: "t", version: "0" },
        },
      },
      { jsonrpc: "2.0", id: 2, method: "tools/list" },
      {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "dataset_info", arguments: {} },
      },
    ];
    for (const call of calls) {
      const res = await send("/", {
        method: "POST",
        host: "mcp.modovalle.app",
        accept: MCP_ACCEPT,
        body: JSON.stringify(call),
      });
      expect(res.status).toBe(200);
      expect(res.ms).toBeLessThan(2000);
    }
    const notification = await send("/mcp", {
      method: "POST",
      accept: MCP_ACCEPT,
      body: JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }),
    });
    expect(notification.status).toBe(202);
  });

  it("answers DELETE promptly", async () => {
    const res = await send("/mcp", { method: "DELETE", accept: MCP_ACCEPT });
    expect(res.status).toBeLessThan(500);
    expect(res.ms).toBeLessThan(2000);
  });
});
