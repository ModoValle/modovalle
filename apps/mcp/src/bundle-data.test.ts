import { afterEach, describe, expect, it, vi } from "vitest";

import { createBundle, dataRefFromEnv, githubApiHeaders } from "../scripts/bundle-data.js";

// Adapted from the tests added in #5 for the website loader, which the build-time
// bundle has replaced.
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
});

describe("GitHub authentication while bundling data", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  async function requestHeaders(token: string | undefined): Promise<Headers> {
    vi.stubEnv("MODOVALLE_DATA_DIR", "");
    vi.stubEnv("MODOVALLE_DATA_REF", "main");
    vi.stubEnv("GITHUB_TOKEN", token);
    const fetchMock = vi.fn<typeof fetch>(() =>
      Promise.resolve(new Response(null, { status: 404 })),
    );
    vi.stubGlobal("fetch", fetchMock);
    await expect(createBundle()).rejects.toThrow("HTTP 404");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe("https://api.github.com/repos/ModoValle/data/commits/main");
    return new Headers(init?.headers);
  }

  it("sends a Bearer token when GITHUB_TOKEN is set", async () => {
    const headers = await requestHeaders("test-token");
    expect(headers.get("Authorization")).toBe("Bearer test-token");
  });

  it.each([undefined, "", "  "])(
    "sends no Authorization header when GITHUB_TOKEN is %j",
    async (token) => {
      const headers = await requestHeaders(token);
      expect(headers.has("Authorization")).toBe(false);
      expect(headers.get("Accept")).toBe("application/vnd.github+json");
      expect(
        githubApiHeaders(token === undefined ? {} : { GITHUB_TOKEN: token }),
      ).not.toHaveProperty("Authorization");
    },
  );
});
