import { existsSync, readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import { MCP_FUNCTION_PATH, MCP_HOST, vercelOutputConfig } from "../scripts/vercel-config.js";

type Route = {
  src?: string;
  dest?: string;
  has?: { type: string; value: string }[];
  handle?: string;
  continue?: boolean;
  status?: number;
  headers?: Record<string, string>;
};

/** Minimal simulation of the output routes for a host and path, before the filesystem. */
function routeBeforeFilesystem(host: string, path: string): string | null {
  for (const route of vercelOutputConfig.routes as Route[]) {
    if (route.handle === "filesystem") return null;
    if (route.src === undefined || !new RegExp(route.src).test(path)) continue;
    if (route.has?.some((h) => h.type === "host" && h.value !== host)) continue;
    if (route.continue) continue;
    return route.dest ?? null;
  }
  return null;
}

describe("Vercel output routing", () => {
  it("serves the MCP function at / on mcp.modovalle.app", () => {
    expect(MCP_HOST).toBe("mcp.modovalle.app");
    expect(routeBeforeFilesystem("mcp.modovalle.app", "/")).toBe("/_mcp");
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

const output = resolve(import.meta.dirname, "../../web/.vercel/output");

/** Simulates the routes followed by the filesystem, including the deployed function location. */
function serve(host: string, path: string): string {
  const routes = vercelOutputConfig.routes as Route[];
  for (const route of routes) {
    if (route.handle === "filesystem") break;
    if (route.src === undefined || !new RegExp(route.src).test(path)) continue;
    if (route.has?.some((h) => h.type === "host" && h.value !== host)) continue;
    if (route.status !== undefined && route.headers?.Location) {
      return route.status + " -> " + route.headers.Location;
    }
    if (route.dest !== undefined) {
      path = route.dest;
      break;
    }
  }
  const functions = existsSync(resolve(output, "functions"))
    ? readdirSync(resolve(output, "functions")).map((f) => "/" + f.replace(/[.]func$/, ""))
    : [MCP_FUNCTION_PATH];
  if (functions.includes(path) || functions.includes(path.replace(/[/]$/, ""))) {
    return "function " + path.replace(/[/]$/, "");
  }
  return "static " + (path.endsWith("/") ? path + "index.html" : path);
}

describe("MCP endpoint and instructions pages", () => {
  it.each(["/", "/mcp", "/mcp/"])("routes mcp.modovalle.app%s to the MCP function", (path) => {
    expect(serve("mcp.modovalle.app", path)).toBe("function /_mcp");
  });

  const webHosts = [
    "modovalle.app",
    "www.modovalle.app",
    "modovalle.vercel.app",
    "modovalle-abc123-xavi-jam.vercel.app",
  ];

  it.each(webHosts)("serves the static instructions pages on %s", (host) => {
    expect(serve(host, "/mcp/")).toBe("static /mcp/index.html");
    expect(serve(host, "/en/mcp/")).toBe("static /en/mcp/index.html");
    expect(serve(host, "/mcp")).toBe("308 -> /mcp/");
    expect(serve(host, "/_mcp")).toBe("function /_mcp");
  });

  it("builds the function away from the website pages", () => {
    const build = readFileSync(
      resolve(import.meta.dirname, "../scripts/build-vercel-output.ts"),
      "utf8",
    );
    expect(MCP_FUNCTION_PATH).toBe("/_mcp");
    expect(build).toContain('"functions" + MCP_FUNCTION_PATH + ".func"');
    expect(build).not.toContain("functions/mcp.func");
    if (existsSync(resolve(output, "functions"))) {
      expect(readdirSync(resolve(output, "functions"))).toEqual(["_mcp.func"]);
      for (const page of ["mcp/index.html", "en/mcp/index.html"]) {
        expect(readFileSync(resolve(output, "static", page), "utf8")).toMatch(/<!doctype html>/i);
      }
    }
  });
});

describe("MCP Registry domain verification routing", () => {
  const path = "/.well-known/mcp-registry-auth";
  it.each([
    "modovalle.app",
    "www.modovalle.app",
    "modovalle.vercel.app",
    "modovalle-abc123-xavi-jam.vercel.app",
    "mcp.modovalle.app",
  ])("serves the static verification file directly on %s", (host) => {
    expect(serve(host, path)).toBe("static " + path);
    expect(routeBeforeFilesystem(host, path)).toBeNull();

    const matching: Route[] = [];
    for (const route of vercelOutputConfig.routes as Route[]) {
      if (route.handle === "filesystem") break;
      if (route.src === undefined || !new RegExp(route.src).test(path)) continue;
      if (route.has?.some((h) => h.type === "host" && h.value !== host)) continue;
      matching.push(route);
    }
    expect(matching).toHaveLength(1);
    expect(matching[0]?.headers?.["Content-Type"]).toBe("text/plain; charset=utf-8");
    expect(matching[0]?.continue).toBe(true);
    expect(matching[0]?.dest).toBeUndefined();
    expect(matching[0]?.status).toBeUndefined();
    expect(new RegExp(matching[0]?.src ?? "").test("/xwell-known/mcp-registry-auth")).toBe(false);
  });
});
