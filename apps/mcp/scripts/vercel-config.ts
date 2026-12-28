/**
 * Routing of the Vercel Build Output.
 *
 * - On host mcp.modovalle.app, the root path `/` is rewritten to the MCP function.
 * - On every other host (modovalle.app, www, modovalle.vercel.app, previews), `/`
 *   keeps serving the static website.
 * - On host mcp.modovalle.app, `/robots.txt` is rewritten to the static `/mcp-robots.txt`.
 * - `/mcp` reaches the MCP function on every host as an internal fallback; it is
 *   not advertised.
 */
export const MCP_HOST = "mcp.modovalle.app";

export interface VercelOutputConfig {
  version: 3;
  routes: Record<string, unknown>[];
}

export const vercelOutputConfig: VercelOutputConfig = {
  version: 3,
  routes: [
    {
      src: "^/$",
      has: [{ type: "host", value: MCP_HOST }],
      dest: "/mcp",
    },
    // The MCP host serves its own robots.txt (allow all, no sitemap) instead of the website's.
    {
      src: "^/robots[.]txt$",
      has: [{ type: "host", value: MCP_HOST }],
      dest: "/mcp-robots.txt",
    },
    {
      src: "^/\\.well-known/mcp/server-card\\.json$",
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Content-Type": "application/json; charset=utf-8",
      },
      continue: true,
    },
    {
      src: "^/\\.well-known/ai-catalog\\.json$",
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Content-Type": "application/ai-catalog+json",
      },
      continue: true,
    },
    {
      src: "^/\.well-known/mcp-registry-auth$",
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
      },
      continue: true,
    },
    { handle: "filesystem" },
  ],
};
