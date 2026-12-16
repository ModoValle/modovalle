import { describe, expect, it } from "vitest";

import { MCP_HOST, vercelOutputConfig } from "../scripts/vercel-config.js";

type Route = {
  src?: string;
  dest?: string;
  has?: { type: string; value: string }[];
  handle?: string;
};

/** Minimal simulation of the output routes for a host and path, before the filesystem. */
function routeBeforeFilesystem(host: string, path: string): string | null {
  for (const route of vercelOutputConfig.routes as Route[]) {
    if (route.handle === "filesystem") return null;
    if (route.src === undefined || !new RegExp(route.src).test(path)) continue;
    if (route.has?.some((h) => h.type === "host" && h.value !== host)) continue;
    return route.dest ?? null;
  }
  return null;
}

describe("Vercel output routing", () => {
  it("serves the MCP function at / on mcp.modovalle.app", () => {
    expect(MCP_HOST).toBe("mcp.modovalle.app");
    expect(routeBeforeFilesystem("mcp.modovalle.app", "/")).toBe("/mcp");
  });

  it("keeps the website at / on the other hosts", () => {
    for (const host of [
      "modovalle.app",
      "www.modovalle.app",
      "modovalle.vercel.app",
      "modovalle-abc123-xavi-jam.vercel.app",
    ]) {
      expect(routeBeforeFilesystem(host, "/")).toBeNull();
    }
  });

  it("does not rewrite other paths on the MCP host", () => {
    expect(routeBeforeFilesystem("mcp.modovalle.app", "/en/")).toBeNull();
    expect(routeBeforeFilesystem("mcp.modovalle.app", "/llms.txt")).toBeNull();
  });

  it("checks the host routes before the filesystem", () => {
    const routes = vercelOutputConfig.routes as Route[];
    const fs = routes.findIndex((r) => r.handle === "filesystem");
    const host = routes.findIndex((r) => r.has?.some((h) => h.type === "host"));
    expect(host).toBeGreaterThanOrEqual(0);
    expect(host).toBeLessThan(fs);
  });

  it("serves the MCP robots.txt on the MCP host only", () => {
    expect(routeBeforeFilesystem("mcp.modovalle.app", "/robots.txt")).toBe("/mcp-robots.txt");
    for (const host of ["modovalle.app", "www.modovalle.app", "modovalle.vercel.app"]) {
      expect(routeBeforeFilesystem(host, "/robots.txt")).toBeNull();
    }
  });
});
