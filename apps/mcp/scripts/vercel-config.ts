/**
 * Routing of the Vercel Build Output.
 *
 * - The MCP function lives at /_mcp, which does not clash with the website.
 * - On host mcp.modovalle.app, the root path / and /mcp (with or without a
 *   trailing slash) are rewritten to the MCP function.
 * - On every other host (modovalle.app, www, modovalle.vercel.app, previews), /
 *   keeps serving the static website, /mcp/ and /en/mcp/ serve the static
 *   instructions pages, and /mcp redirects to /mcp/.
 * - On host mcp.modovalle.app, /robots.txt is rewritten to the static /mcp-robots.txt.
 */
export const MCP_HOST = "mcp.modovalle.app";
/** Internal path of the MCP function in the Vercel Build Output. */
export const MCP_FUNCTION_PATH = "/_mcp";

export interface VercelOutputConfig {
  version: 3;
  routes: Record<string, unknown>[];
}

export const vercelOutputConfig: VercelOutputConfig = {
  version: 3,
  routes: [
    {
      src: "^/(?:mcp/?)?$",
      has: [{ type: "host", value: MCP_HOST }],
      dest: MCP_FUNCTION_PATH,
    },
    {
      src: "^/mcp$",
      status: 308,
      headers: { Location: "/mcp/" },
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
      src: "^/[.]well-known/mcp-registry-auth$",
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
      },
      continue: true,
    },
    { handle: "filesystem" },
  ],
};
