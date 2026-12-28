/**
 * Stateless Streamable HTTP endpoint for the MCP server.
 *
 * Each request gets a fresh server and transport (no sessions). The dataset is
 * loaded from the bundle compiled into this module, once per instance.
 */
import type { IncomingMessage, ServerResponse } from "node:http";
import { Readable } from "node:stream";

import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";

import { createServer } from "./server.js";
import { analyticsEnabled, trackMcpRequest } from "./analytics.js";

/**
 * MCP responses depend on the request (method, Accept) and must never be cached
 * by a CDN or shared cache: a cached browser GET was served to MCP clients.
 */
const NO_STORE_HEADERS: Record<string, string> = {
  "Cache-Control": "no-store",
  Vary: "Accept",
};

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers":
    "Content-Type, Accept, Authorization, Mcp-Session-Id, Mcp-Protocol-Version, Last-Event-ID",
  "Access-Control-Expose-Headers": "Mcp-Session-Id, Mcp-Protocol-Version",
};

async function readBody(req: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of req as AsyncIterable<Buffer | string>) {
    chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
  }
  return Buffer.concat(chunks);
}

/** Converts a Node request into a Web Request. */
export async function toWebRequest(req: IncomingMessage): Promise<Request> {
  const host = req.headers.host ?? "localhost";
  const proto = (req.headers["x-forwarded-proto"] as string | undefined) ?? "http";
  const url = new URL(req.url ?? "/mcp", `${proto}://${host}`);
  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers)) {
    if (value === undefined) continue;
    if (Array.isArray(value)) for (const v of value) headers.append(key, v);
    else headers.set(key, value);
  }
  const method = req.method ?? "GET";
  const init: RequestInit = { method, headers };
  if (method !== "GET" && method !== "HEAD") {
    // Vercel parses JSON bodies into req.body before the handler runs.
    const parsed = (req as IncomingMessage & { body?: unknown }).body;
    if (parsed !== undefined) {
      init.body =
        typeof parsed === "string" || Buffer.isBuffer(parsed) ? parsed : JSON.stringify(parsed);
    } else {
      const body = await readBody(req);
      if (body.length > 0) init.body = body;
    }
  }
  return new Request(url, init);
}

export const MCP_PUBLIC_URL = "https://mcp.modovalle.app";
/** Host on which the MCP endpoint is served at the root path. */
export const MCP_HOST = "mcp.modovalle.app";

/**
 * A GET from a plain browser (Accept includes text/html) gets a short description
 * instead of the transport's error. MCP clients open GET streams with
 * Accept: text/event-stream. This server is stateless and never sends
 * server-initiated messages, so it does not offer that stream: every other GET,
 * and every HEAD that is not a browser navigation, is answered with 405 before
 * reaching the transport (allowed by the Streamable HTTP specification).
 * Otherwise a GET stream would stay open until the hosting platform stops the
 * invocation at its time limit.
 */
export function isBrowserNavigation(request: Request): boolean {
  if (request.method !== "GET" && request.method !== "HEAD") return false;
  const accept = request.headers.get("accept") ?? "";
  return accept.includes("text/html") && !accept.includes("text/event-stream");
}

export function browserInfoResponse(request: Request): Response {
  const body = {
    name: "modovalle MCP server",
    endpoint: MCP_PUBLIC_URL,
    transport: "Streamable HTTP",
    message:
      "This is a Model Context Protocol (MCP) endpoint using the Streamable HTTP transport. Send MCP requests with POST. It is read-only and needs no authentication.",
    website: "https://modovalle.app",
    llms_txt: "https://modovalle.app/llms.txt",
  };
  return new Response(request.method === "HEAD" ? null : JSON.stringify(body, null, 2) + "\n", {
    status: 200,
    headers: {
      ...CORS_HEADERS,
      "Content-Type": "application/json; charset=utf-8",
      ...NO_STORE_HEADERS,
    },
  });
}

/** 405 response for GET and HEAD requests, which this stateless server does not serve. */
export function sseStreamNotAllowedResponse(): Response {
  return new Response(
    JSON.stringify(
      {
        jsonrpc: "2.0",
        error: {
          code: -32000,
          message:
            "Method Not Allowed: this server does not offer a GET SSE stream. Send MCP requests with POST.",
        },
        id: null,
      },
      null,
      2,
    ) + "\n",
    {
      status: 405,
      headers: {
        ...CORS_HEADERS,
        Allow: "POST, OPTIONS",
        "Content-Type": "application/json; charset=utf-8",
        ...NO_STORE_HEADERS,
      },
    },
  );
}

/** Handles one MCP request given as a Web Request. */
export async function handleMcpRequest(request: Request): Promise<Response> {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: { ...CORS_HEADERS, ...NO_STORE_HEADERS } });
  }
  if (isBrowserNavigation(request)) {
    return browserInfoResponse(request);
  }
  if (request.method === "GET" || request.method === "HEAD") {
    return sseStreamNotAllowedResponse();
  }
  const server = createServer();
  const transport = new WebStandardStreamableHTTPServerTransport({
    enableJsonResponse: true,
  });
  await server.connect(transport);
  const response = await transport.handleRequest(request);
  const headers = new Headers(response.headers);
  for (const [k, v] of Object.entries(CORS_HEADERS)) headers.set(k, v);
  for (const [k, v] of Object.entries(NO_STORE_HEADERS)) headers.set(k, v);
  return new Response(response.body, { status: response.status, headers });
}

function sendWebResponse(res: ServerResponse, response: Response): void {
  res.statusCode = response.status;
  response.headers.forEach((value, key) => res.setHeader(key, value));
  // Send headers right away, so SSE streams that start empty still deliver them.
  res.flushHeaders();
  if (response.body === null) {
    res.end();
    return;
  }
  Readable.fromWeb(response.body).pipe(res);
}

/** Node.js (req, res) handler, used by the Vercel function and the local server. */
export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  try {
    const request = await toWebRequest(req);
    // Metadata-only analytics copy; only read when analytics is enabled.
    const analyticsBody =
      request.method === "POST" && analyticsEnabled()
        ? await request
            .clone()
            .text()
            .catch(() => null)
        : null;
    const startedAt = Date.now();
    const response = await handleMcpRequest(request);
    if (analyticsBody !== null) {
      trackMcpRequest(
        analyticsBody,
        request.headers.get("user-agent"),
        response.status,
        Date.now() - startedAt,
      );
    }
    sendWebResponse(res, response);
  } catch (error) {
    console.error("[modovalle-mcp] request failed", error);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader("Content-Type", "application/json");
      for (const [k, v] of Object.entries(NO_STORE_HEADERS)) res.setHeader(k, v);
    }
    res.end(
      JSON.stringify({
        jsonrpc: "2.0",
        error: { code: -32603, message: "Internal server error" },
        id: null,
      }),
    );
  }
}
