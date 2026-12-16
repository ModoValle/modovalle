/**
 * Routing of the Vercel Build Output.
 *
 * - On host mcp.modovalle.app, the root path `/` is rewritten to the MCP function.
 * - On every other host (modovalle.app, www, modovalle.vercel.app, previews), `/`
 *   keeps serving the static website.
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
    { handle: "filesystem" },
  ],
};
