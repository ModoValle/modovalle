import { execFile } from "node:child_process";
import { mkdtemp, mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";

import { describe, expect, it } from "vitest";

import { readSchemas } from "../../../mcp/scripts/bundle-data.js";
import { renderLlmsTxt, renderSchemasSection, type LlmsBundle } from "./llms.js";

const run = promisify(execFile);

const COMMIT = "8b69f62c788d88529f37319ef67b301a41839d13";

function bundle(
  schemas: { file: string; title: string | null }[] | undefined,
  commit: string | null = COMMIT,
): LlmsBundle {
  return {
    source: { repo: "ModoValle/data", ref: "main", commit, commit_date: "2026-12-16T14:33:28Z" },
    retailers: [
      { file: "a.json", record: { electricity: { status: "active" }, gas: null } },
      { file: "b.json", record: { electricity: { status: "deregistered" }, gas: null } },
    ],
    ...(schemas === undefined ? {} : { schemas }),
  };
}

const SCHEMA_FILE = /[A-Za-z0-9._-]+\.schema\.json/g;

/** Schema file names mentioned anywhere in llms.txt. */
function mentionedSchemas(text: string): string[] {
  return [...new Set(text.match(SCHEMA_FILE) ?? [])].sort();
}

function section(text: string, heading: string): string {
  const start = text.indexOf(heading);
  if (start < 0) throw new Error("Missing section " + heading);
  const end = text.indexOf("\n## ", start + heading.length);
  return text.slice(start, end < 0 ? undefined : end);
}

/** Returns problems: schema files mentioned but not bundled, and bundled ones not listed. */
function schemaProblems(text: string, schemas: { file: string }[]): string[] {
  const present = new Set(schemas.map((s) => s.file));
  const problems: string[] = [];
  for (const name of mentionedSchemas(text)) {
    if (!present.has(name)) problems.push("mentions missing schema " + name);
  }
  const listed = section(text, "## Schemas");
  for (const name of present) {
    if (!listed.includes("/schemas/" + name + ")")) {
      problems.push("does not list schema " + name);
    }
  }
  return problems;
}

describe("llms.txt schemas", () => {
  const schemas = [
    { file: "retailer.schema.json", title: "Modo Valle retailer" },
    { file: "electricity-tariff.schema.json", title: "Modo Valle electricity tariff" },
    { file: "gas-tariff.schema.json", title: "Modo Valle gas tariff" },
  ];

  it("lists every bundled schema with a link pinned to the bundled commit", () => {
    const text = renderLlmsTxt(bundle(schemas));
    expect(schemaProblems(text, schemas)).toEqual([]);
    expect(renderSchemasSection(bundle(schemas))).toContain(
      "https://github.com/ModoValle/data/blob/" +
        COMMIT +
        "/schemas/electricity-tariff.schema.json",
    );
  });

  it("does not mention a schema that is not in the bundle", () => {
    const only = [schemas[0]!];
    const text = renderLlmsTxt(bundle(only));
    expect(text).not.toContain("electricity-tariff.schema.json");
    expect(schemaProblems(text, only)).toEqual([]);
  });

  it("detects a stale mention of a schema file", () => {
    const stale = renderLlmsTxt(bundle(schemas)) + "\nSee tariff.schema.json.\n";
    expect(schemaProblems(stale, [schemas[0]!])).toContain(
      "mentions missing schema electricity-tariff.schema.json",
    );
  });

  it("makes no claim about schemas when the folder is empty or missing", () => {
    for (const value of [[], undefined]) {
      const text = renderLlmsTxt(bundle(value));
      expect(mentionedSchemas(text)).toEqual([]);
      expect(section(text, "## Schemas")).toContain("No JSON Schema files are published");
      expect(text).not.toMatch(/not published yet|will be published/);
    }
  });

  it("falls back to the data ref when the bundle has no commit", () => {
    expect(renderSchemasSection(bundle(schemas, null))).toContain("/blob/main/schemas/");
  });

  it("uses the generated counts and the exact MCP URL", () => {
    const text = renderLlmsTxt(bundle(schemas));
    expect(text).toContain("2 retailer records: 1 active and 1 deregistered");
    expect(text).toMatch(/MCP server: https:\/\/mcp\.modovalle\.app\n/);
    expect(text).not.toContain("mcp.modovalle.app/mcp");
  });
});

describe("readSchemas", () => {
  it("returns an empty list when schemas/ is missing or empty", async () => {
    const dir = await mkdtemp(join(tmpdir(), "modovalle-schemas-"));
    try {
      expect(await readSchemas(dir)).toEqual([]);
      await mkdir(join(dir, "schemas"));
      expect(await readSchemas(dir)).toEqual([]);
      await writeFile(
        join(dir, "schemas", "retailer.schema.json"),
        JSON.stringify({ title: "Modo Valle retailer" }),
      );
      await writeFile(join(dir, "schemas", "README.md"), "notes");
      expect(await readSchemas(dir)).toEqual([
        { file: "retailer.schema.json", title: "Modo Valle retailer" },
      ]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("built llms.txt", () => {
  it("matches the schema files in the bundled data", async () => {
    const webRoot = resolve(import.meta.dirname, "../..");
    const bundlePath = resolve(webRoot, "../mcp/generated/data-bundle.json");
    const bundled = JSON.parse(await readFile(bundlePath, "utf8")) as LlmsBundle;
    if (bundled.retailers.length === 0) return; // placeholder bundle: nothing was built from data
    await run("pnpm", ["exec", "vite", "build"], { cwd: webRoot });
    const dist = resolve(webRoot, "dist/llms.txt");
    await stat(dist);
    const text = await readFile(dist, "utf8");
    expect(bundled.schemas).toBeDefined();
    expect(schemaProblems(text, bundled.schemas ?? [])).toEqual([]);
    expect(text).not.toMatch(/not published yet/);
  }, 120_000);
});
