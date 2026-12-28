/**
 * Build-time data bundling for the website and the MCP server.
 *
 * Resolves the data commit (MODOVALLE_DATA_REF when set, otherwise the latest commit of
 * ModoValle/data main), downloads the repository at
 * exactly that commit, and writes one bundle with every retailer record plus the
 * commit SHA and its commit date, plus the list of JSON Schema files in `schemas/` and every electricity tariff file in
 * `tariffs/electricity/<retailer_id>/<tariff_id>.json`.
 * The website count and the MCP server both read
 * this bundle, so a build always ships one consistent snapshot of the latest data.
 *
 * This runs only at build time. Nothing at request time reads these files or
 * contacts GitHub.
 */
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);

export const DATA_REPO = "ModoValle/data";
export const DATA_REF = "main";

/** Where the bundle is written, relative to this package. */
export const BUNDLE_PATH = resolve(import.meta.dirname, "../generated/data-bundle.json");

export interface BundledRetailer {
  /** File name inside retailers/, e.g. "iberdrola.json". */
  file: string;
  /** The record exactly as published. */
  record: Record<string, unknown>;
}

export interface BundledSchema {
  /** File name inside schemas/, e.g. "retailer.schema.json". */
  file: string;
  /** The schema title, when it has one. */
  title: string | null;
}

export interface BundledTariff {
  /** Path inside tariffs/, e.g. "electricity/iberdrola/plan-estable.json". */
  file: string;
  /** The record exactly as published. */
  record: Record<string, unknown>;
}

export interface DataBundle {
  source: {
    repo: string;
    ref: string;
    /** Full SHA of the bundled commit. Null only for local fixture bundles. */
    commit: string | null;
    /** Committer date of the bundled commit, ISO 8601. Null only for fixtures. */
    commit_date: string | null;
  };
  retailers: BundledRetailer[];
  /** JSON Schema files in schemas/ at the bundled commit. Empty when the folder is missing. */
  schemas: BundledSchema[];
  /** Electricity tariff files in tariffs/electricity/<retailer_id>/. Empty when the folder is missing. */
  tariffs: BundledTariff[];
  /** Gas tariff files in tariffs/gas/<retailer_id>/. Empty when the folder is missing. */
  gas_tariffs: BundledTariff[];
}

const headers = {
  Accept: "application/vnd.github+json",
  "User-Agent": "modovalle-build",
  "X-GitHub-Api-Version": "2022-11-28",
};

/** GitHub API headers, authenticated when GITHUB_TOKEN is set (raises the rate limit in CI). */
export function githubApiHeaders(
  env: Record<string, string | undefined> = process.env,
): Record<string, string> {
  const token = env.GITHUB_TOKEN?.trim() ?? "";
  return token ? { ...headers, Authorization: "Bearer " + token } : { ...headers };
}

/** fetch with a timeout, retried a few times on network errors and 5xx responses. */
async function fetchWithRetry(
  url: string,
  init: RequestInit = {},
  attempts = 3,
): Promise<Response> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const response = await fetch(url, { ...init, signal: AbortSignal.timeout(30_000) });
      if (response.status < 500 || attempt === attempts) return response;
      lastError = new Error(`HTTP ${response.status}`);
    } catch (error) {
      lastError = error;
      if (attempt === attempts) break;
    }
    console.warn(`[modovalle] data: attempt ${attempt} for ${url} failed; retrying`);
    await new Promise((r) => setTimeout(r, 1000 * attempt));
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

/**
 * Data ref to bundle: `MODOVALLE_DATA_REF` when set (the deploy workflow sets it to the
 * latest commit SHA of ModoValle/data main, resolved with the GitHub API), otherwise
 * `main`, which resolves to the latest commit of main. Invalid values fall back to `main`.
 */
export function dataRefFromEnv(env: Record<string, string | undefined> = process.env): string {
  const value = env.MODOVALLE_DATA_REF?.trim() ?? "";
  return /^[A-Za-z0-9._/-]+$/.test(value) && !value.includes("..") ? value : DATA_REF;
}

async function resolveCommit(ref: string): Promise<{ commit: string; commit_date: string }> {
  const url = `https://api.github.com/repos/${DATA_REPO}/commits/${encodeURIComponent(ref)}`;
  const response = await fetchWithRetry(url, { headers: githubApiHeaders() });
  if (!response.ok) {
    throw new Error(`Could not resolve ${DATA_REPO}@${ref}: HTTP ${response.status}`);
  }
  const body = (await response.json()) as {
    sha?: unknown;
    commit?: { committer?: { date?: unknown } };
  };
  const commit = body.sha;
  const date = body.commit?.committer?.date;
  if (typeof commit !== "string" || !/^[0-9a-f]{40}$/.test(commit)) {
    throw new Error(`Unexpected commit SHA from ${url}`);
  }
  if (typeof date !== "string" || Number.isNaN(Date.parse(date))) {
    throw new Error(`Unexpected commit date from ${url}`);
  }
  return { commit, commit_date: date };
}

async function readRetailers(dir: string): Promise<BundledRetailer[]> {
  const files = (await readdir(join(dir, "retailers"))).filter((f) => f.endsWith(".json")).sort();
  const retailers: BundledRetailer[] = [];
  for (const file of files) {
    const parsed: unknown = JSON.parse(await readFile(join(dir, "retailers", file), "utf8"));
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      throw new Error(`retailers/${file} is not a JSON object`);
    }
    retailers.push({ file, record: parsed as Record<string, unknown> });
  }
  if (retailers.length === 0) throw new Error("No retailer files found in retailers/");
  return retailers;
}

/**
 * Reads every tariffs/electricity/<retailer_id>/<tariff_id>.json file. A missing folder
 * gives an empty list. Files are sorted by path, so the bundle is deterministic.
 */
export async function readTariffsFor(
  dir: string,
  supply: "electricity" | "gas",
): Promise<BundledTariff[]> {
  const baseDir = join(dir, "tariffs", supply);
  let retailerDirs: string[];
  try {
    retailerDirs = (await readdir(baseDir, { withFileTypes: true }))
      .filter((e) => e.isDirectory())
      .map((e) => e.name)
      .sort();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
  const tariffs: BundledTariff[] = [];
  for (const retailerDir of retailerDirs) {
    const files = (await readdir(join(baseDir, retailerDir)))
      .filter((f) => f.endsWith(".json") && !f.startsWith("."))
      .sort();
    for (const name of files) {
      const file = `${supply}/${retailerDir}/${name}`;
      const parsed: unknown = JSON.parse(await readFile(join(baseDir, retailerDir, name), "utf8"));
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
        throw new Error(`tariffs/${file} is not a JSON object`);
      }
      tariffs.push({ file, record: parsed as Record<string, unknown> });
    }
  }
  return tariffs;
}

async function readTariffs(dir: string): Promise<BundledTariff[]> {
  return readTariffsFor(dir, "electricity");
}

async function readGasTariffs(dir: string): Promise<BundledTariff[]> {
  return readTariffsFor(dir, "gas");
}

/** Lists the JSON Schema files in schemas/. A missing folder gives an empty list. */
export async function readSchemas(dir: string): Promise<BundledSchema[]> {
  let files: string[];
  try {
    files = (await readdir(join(dir, "schemas")))
      .filter((f) => f.endsWith(".json") && !f.startsWith("."))
      .sort();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
  const schemas: BundledSchema[] = [];
  for (const file of files) {
    let title: string | null = null;
    try {
      const parsed: unknown = JSON.parse(await readFile(join(dir, "schemas", file), "utf8"));
      if (typeof parsed === "object" && parsed !== null) {
        const value = (parsed as { title?: unknown }).title;
        if (typeof value === "string" && value.trim() !== "") title = value.trim();
      }
    } catch {
      // An unreadable schema is still listed, without a title.
    }
    schemas.push({ file, title });
  }
  return schemas;
}

interface DownloadedData {
  retailers: BundledRetailer[];
  schemas: BundledSchema[];
  tariffs: BundledTariff[];
  gas_tariffs: BundledTariff[];
}

async function downloadAtCommit(commit: string): Promise<DownloadedData> {
  const tmp = await mkdtemp(join(tmpdir(), "modovalle-data-"));
  try {
    const archive = join(tmp, "data.tar.gz");
    const url = `https://codeload.github.com/${DATA_REPO}/tar.gz/${commit}`;
    const response = await fetchWithRetry(url);
    if (!response.ok) throw new Error(`Could not download ${url}: HTTP ${response.status}`);
    await writeFile(archive, Buffer.from(await response.arrayBuffer()));
    await run("tar", ["-xzf", archive, "-C", tmp]);
    const entries = await readdir(tmp, { withFileTypes: true });
    const root = entries.find((e) => e.isDirectory());
    if (!root) throw new Error("Downloaded archive has no root directory");
    const rootDir = join(tmp, root.name);
    return {
      retailers: await readRetailers(rootDir),
      schemas: await readSchemas(rootDir),
      tariffs: await readTariffs(rootDir),
      gas_tariffs: await readGasTariffs(rootDir),
    };
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
}

async function localCommitInfo(
  dir: string,
): Promise<{ commit: string | null; commit_date: string | null }> {
  try {
    const { stdout } = await run("git", ["-C", dir, "log", "-1", "--format=%H %cI"]);
    const [commit, date] = stdout.trim().split(" ");
    return { commit: commit ?? null, commit_date: date ?? null };
  } catch {
    return { commit: null, commit_date: null };
  }
}

export async function createBundle(): Promise<DataBundle> {
  const local = process.env.MODOVALLE_DATA_DIR;
  if (local) {
    const dir = resolve(local);
    const info = await localCommitInfo(dir);
    console.log(`[modovalle] data: using local directory ${dir} (${info.commit ?? "no commit"})`);
    return {
      source: { repo: DATA_REPO, ref: DATA_REF, ...info },
      retailers: await readRetailers(dir),
      schemas: await readSchemas(dir),
      tariffs: await readTariffs(dir),
      gas_tariffs: await readGasTariffs(dir),
    };
  }
  const ref = dataRefFromEnv();
  const { commit, commit_date } = await resolveCommit(ref);
  if (/^[0-9a-f]{40}$/.test(ref) && ref !== commit) {
    throw new Error(`Requested data commit ${ref} but GitHub returned ${commit}`);
  }
  const { retailers, schemas, tariffs, gas_tariffs } = await downloadAtCommit(commit);
  console.log(
    `[modovalle] data: bundled ${retailers.length} retailer file(s), ${schemas.length} schema file(s), ${tariffs.length} electricity tariff file(s) and ${gas_tariffs.length} gas tariff file(s) from ${DATA_REPO}@${ref} ${commit} (${commit_date})`,
  );
  return {
    source: { repo: DATA_REPO, ref: DATA_REF, commit, commit_date },
    retailers,
    schemas,
    tariffs,
    gas_tariffs,
  };
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) {
  const bundle = await createBundle();
  await mkdir(dirname(BUNDLE_PATH), { recursive: true });
  await writeFile(BUNDLE_PATH, JSON.stringify(bundle));
  console.log(`[modovalle] data: wrote ${BUNDLE_PATH}`);
}
