import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { Ajv } from "ajv";
import { describe, expect, it } from "vitest";

import { vercelOutputConfig } from "../scripts/vercel-config.js";
import { buildServerCard } from "./server-card.js";
import { SERVER_VERSION } from "./server.js";

const root = resolve(import.meta.dirname, "../../..");
const authPath = "/.well-known/mcp-registry-auth";
const expectedAuth = "v=MCPv1; k=ed25519; p=3PcKhxivWAVpCYiY38gk/OuCaErK9hyCK5wMYP/frN8=\n";

async function json(path: string): Promise<Record<string, unknown>> {
  return JSON.parse(await readFile(resolve(root, path), "utf8")) as Record<string, unknown>;
}

describe("Official MCP Registry", () => {
  it("has a server.json that matches the official schema and the server card", async () => {
    const manifest = await json("server.json");
    const schema = await json("apps/mcp/src/test-fixtures/mcp-registry-server.schema.json");
    const ajv = new Ajv({ strict: false, validateSchema: false });
    const validate = ajv.compile(schema);
    expect(validate(manifest), JSON.stringify(validate.errors)).toBe(true);
    expect(manifest.$schema).toBe(
      "https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json",
    );
    expect(manifest.name).toBe("app.modovalle/modovalle");
    expect(manifest.name).toBe(buildServerCard().name);
    expect(manifest.version).toBe(SERVER_VERSION);
    expect(manifest.remotes).toEqual([
      { type: "streamable-http", url: "https://mcp.modovalle.app" },
    ]);
    expect(validate({ ...manifest, name: "invalid" })).toBe(false);
  });

  it("publishes the exact public verification key", async () => {
    const files = ["apps/web/public" + authPath];
    for (const dir of ["apps/web/dist", "apps/web/.vercel/output/static"]) {
      if (existsSync(resolve(root, dir))) files.push(dir + authPath);
    }
    for (const file of files) {
      expect(await readFile(resolve(root, file), "utf8"), file).toBe(expectedAuth);
    }
  });

  it("serves the verification file as plain text on every host without redirecting", () => {
    const routes = vercelOutputConfig.routes as {
      src?: string;
      dest?: string;
      has?: unknown;
      handle?: string;
      headers?: Record<string, string>;
      continue?: boolean;
    }[];
    const index = routes.findIndex((r) => r.src !== undefined && new RegExp(r.src).test(authPath));
    expect(index).toBeGreaterThanOrEqual(0);
    const route = routes[index];
    expect(route?.headers?.["Content-Type"]).toBe("text/plain; charset=utf-8");
    expect(route?.has).toBeUndefined();
    expect(route?.dest).toBeUndefined();
    expect(route?.continue).toBe(true);
    expect(index).toBeLessThan(routes.findIndex((r) => r.handle === "filesystem"));
  });
});
