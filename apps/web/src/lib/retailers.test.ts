import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { dataRefFromEnv, loadRetailers, normaliseRetailer, type RawRetailer } from "./retailers.js";

const fixtureUrl = new URL("../test/fixtures/retailers.example.json", import.meta.url);

async function fixture(): Promise<RawRetailer[]> {
  return JSON.parse(await readFile(fixtureUrl, "utf8")) as RawRetailer[];
}

type Route = (url: string) => Response | Promise<Response>;

function fakeFetch(route: Route): typeof fetch {
  return (input: string | URL | Request) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    return Promise.resolve(route(url));
  };
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

const silent = (): void => undefined;

describe("loadRetailers", () => {
  it("returns the empty state when retailers/ does not exist (404)", async () => {
    const logs: string[] = [];
    const result = await loadRetailers({
      fetchImpl: fakeFetch(() => json({ message: "Not Found" }, 404)),
      log: (m) => logs.push(m),
    });
    expect(result.status).toBe("empty");
    expect(result.retailers).toEqual([]);
    expect(logs.join("\n")).toContain("404");
  });

  it("returns the empty state when retailers/ has no JSON files", async () => {
    const result = await loadRetailers({
      fetchImpl: fakeFetch(() => json([{ name: "README.md", type: "file", download_url: "x" }])),
      log: silent,
    });
    expect(result.status).toBe("empty");
    expect(result.retailers).toEqual([]);
  });

  it("does not fail on network errors or timeouts", async () => {
    const network = await loadRetailers({
      fetchImpl: () => Promise.reject(new TypeError("fetch failed")),
      log: silent,
    });
    expect(network.status).toBe("unavailable");

    const timeout = await loadRetailers({
      fetchImpl: ((_url: string, init?: RequestInit) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () =>
            reject(new DOMException("timed out", "TimeoutError")),
          );
        })) as typeof fetch,
      timeoutMs: 20,
      log: silent,
    });
    expect(timeout.status).toBe("unavailable");
    expect(timeout.message).toContain("timeout");
  });

  it("does not fail on HTTP errors such as rate limiting", async () => {
    const result = await loadRetailers({
      fetchImpl: fakeFetch(() => json({ message: "rate limited" }, 403)),
      log: silent,
    });
    expect(result.status).toBe("unavailable");
    expect(result.retailers).toEqual([]);
  });

  it("loads and normalises every JSON file, sorted by name", async () => {
    const data = await fixture();
    const listing = data.map((r, i) => ({
      name: `${String(r.id)}.json`,
      type: "file",
      download_url: `https://raw.example/${i}.json`,
    }));
    const result = await loadRetailers({
      fetchImpl: fakeFetch((url) => {
        if (url.includes("/contents/retailers")) {
          return json([...listing, { name: "notes.txt", type: "file", download_url: "n" }]);
        }
        const index = Number(/(\d+)\.json$/.exec(url)?.[1]);
        return json(data[index]);
      }),
      log: silent,
    });
    expect(result.status).toBe("ok");
    expect(result.retailers.map((r) => r.name)).toEqual([
      "Demo Luz <script>",
      "Example Cooperative",
      "Example Energy",
      "Placeholder Electric",
      "Sample Power",
    ]);
  });

  it("skips files that fail to download", async () => {
    const data = await fixture();
    const result = await loadRetailers({
      fetchImpl: fakeFetch((url) => {
        if (url.includes("/contents/retailers")) {
          return json([
            { name: "a.json", type: "file", download_url: "https://raw.example/a.json" },
            { name: "b.json", type: "file", download_url: "https://raw.example/b.json" },
          ]);
        }
        return url.endsWith("a.json") ? json(data[0]) : json({}, 500);
      }),
      log: silent,
    });
    expect(result.status).toBe("ok");
    expect(result.retailers).toHaveLength(1);
    expect(result.message).toContain("1 file(s) skipped");
  });
});

describe("normaliseRetailer", () => {
  it("rejects records without a name or id", () => {
    expect(normaliseRetailer({ scope: ["N"] })).toBeNull();
  });

  it("reads the census status and keeps a missing status as null", () => {
    expect(normaliseRetailer({ id: "a", name: "A", status: "active" })?.status).toBe("active");
    expect(normaliseRetailer({ id: "b", name: "B", status: "deregistered" })?.status).toBe(
      "deregistered",
    );
    expect(normaliseRetailer({ id: "x", name: "X" })).toEqual({ id: "x", name: "X", status: null });
    expect(normaliseRetailer({ id: "y", name: "Y", status: "other" })?.status).toBeNull();
  });
});

describe("dataRefFromEnv", () => {
  it("defaults to main when MODOVALLE_DATA_REF is unset or empty", () => {
    expect(dataRefFromEnv({})).toBe("main");
    expect(dataRefFromEnv({ MODOVALLE_DATA_REF: "  " })).toBe("main");
  });

  it("uses the commit SHA passed by the deploy workflow", () => {
    const sha = "0b6ec1d4af8a68a805611b2db451e2860462e001";
    expect(dataRefFromEnv({ MODOVALLE_DATA_REF: sha })).toBe(sha);
  });

  it("falls back to main for invalid values", () => {
    expect(dataRefFromEnv({ MODOVALLE_DATA_REF: "main&x=1" })).toBe("main");
    expect(dataRefFromEnv({ MODOVALLE_DATA_REF: "../evil" })).toBe("main");
  });

  it("lists retailers at the ref from MODOVALLE_DATA_REF", async () => {
    const sha = "0b6ec1d4af8a68a805611b2db451e2860462e001";
    const previous = process.env.MODOVALLE_DATA_REF;
    process.env.MODOVALLE_DATA_REF = sha;
    const urls: string[] = [];
    try {
      await loadRetailers({
        fetchImpl: fakeFetch((url) => {
          urls.push(url);
          return json({ message: "Not Found" }, 404);
        }),
        log: silent,
      });
    } finally {
      if (previous === undefined) delete process.env.MODOVALLE_DATA_REF;
      else process.env.MODOVALLE_DATA_REF = previous;
    }
    expect(urls).toHaveLength(1);
    expect(urls[0]).toContain("ref=" + sha);
  });
});
