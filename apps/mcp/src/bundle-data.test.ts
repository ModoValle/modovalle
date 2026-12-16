import { describe, expect, it } from "vitest";

import { dataRefFromEnv } from "../scripts/bundle-data.js";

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
