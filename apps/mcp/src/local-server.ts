/**
 * Local HTTP server for development and the end-to-end test.
 * Serves the MCP endpoint at /mcp (and at / when the Host header is mcp.modovalle.app),
 * and optionally the built website from a directory.
 *
 * Usage: tsx src/local-server.ts [--port 8787] [--static ../web/dist]
 */
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { extname, join, normalize, resolve } from "node:path";

import handler, { MCP_HOST } from "./http.js";

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml",
  ".ico": "image/x-icon",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".json": "application/json",
};

export function startLocalServer(options: { port?: number; staticDir?: string } = {}): Promise<{
  server: Server;
  url: string;
}> {
  const staticDir = options.staticDir ? resolve(options.staticDir) : undefined;
  const server = createServer((req, res) => {
    const path = new URL(req.url ?? "/", "http://localhost").pathname;
    // Without a static site, /mcp serves MCP on every host for local development.
    // With a static site, mirrors Vercel: only the MCP host serves MCP at / and /mcp.
    const host = (req.headers.host ?? "").split(":")[0]?.toLowerCase();
    const mcpHostRoot = host === MCP_HOST && (path === "/" || path === "");
    const mcpPath = path === "/mcp" || path === "/mcp/";
    if (
      mcpHostRoot ||
      (mcpPath && (!staticDir || host === MCP_HOST)) ||
      (staticDir && path === "/_mcp")
    ) {
      void handler(req, res);
      return;
    }
    if (staticDir && path === "/mcp") {
      res.statusCode = 308;
      res.setHeader("Location", "/mcp/");
      res.end();
      return;
    }
    // Mirrors the Vercel rewrite of /robots.txt to /mcp-robots.txt on host mcp.modovalle.app.
    const mcpHostRobots = host === MCP_HOST && path === "/robots.txt";
    if (!staticDir) {
      res.statusCode = 404;
      res.end("Not found");
      return;
    }
    void (async () => {
      const requested = mcpHostRobots ? "/mcp-robots.txt" : path;
      let file = join(
        staticDir,
        normalize(decodeURIComponent(requested)).replace(/^(\.\.[/\\])+/, ""),
      );
      try {
        if ((await stat(file)).isDirectory()) file = join(file, "index.html");
        res.setHeader("Content-Type", TYPES[extname(file)] ?? "application/octet-stream");
        createReadStream(file).pipe(res);
      } catch {
        res.statusCode = 404;
        res.end("Not found");
      }
    })();
  });
  return new Promise((resolvePromise) => {
    server.listen(options.port ?? 0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address !== null ? address.port : 0;
      resolvePromise({ server, url: `http://127.0.0.1:${port}` });
    });
  });
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) {
  const args = process.argv.slice(2);
  const value = (flag: string): string | undefined => {
    const i = args.indexOf(flag);
    return i >= 0 ? args[i + 1] : undefined;
  };
  const port = Number(value("--port") ?? process.env.PORT ?? 8787);
  const staticDir = value("--static");
  const { url } = await startLocalServer({ port, ...(staticDir ? { staticDir } : {}) });
  console.log(`MCP endpoint: ${url}/mcp`);
}
