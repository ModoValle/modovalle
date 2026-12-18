import { describe, expect, it } from "vitest";
import { countReviewed, normaliseRetailer } from "./retailers.js";

describe("normaliseRetailer", () => {
  it("rejects records without a name or id", () => {
    expect(normaliseRetailer({ scope: ["N"] })).toBeNull();
  });

  it("reads the census status from the electricity block and ignores gas-only retailers", () => {
    expect(
      normaliseRetailer({ id: "a", name: "A", electricity: { status: "active" }, gas: null })
        ?.status,
    ).toBe("active");
    expect(
      normaliseRetailer({ id: "b", name: "B", electricity: { status: "deregistered" }, gas: null })
        ?.status,
    ).toBe("deregistered");
    expect(
      normaliseRetailer({
        id: "g",
        name: "Gas Only",
        electricity: null,
        gas: { status: "active" },
      }),
    ).toBeNull();
    expect(normaliseRetailer({ id: "x", name: "X" })).toEqual({ id: "x", name: "X", status: null });
    expect(normaliseRetailer({ id: "y", name: "Y", status: "other" })?.status).toBeNull();
  });

  it("counts only active electricity retailers when status is present", () => {
    const retailers = [
      normaliseRetailer({ id: "a", name: "A", electricity: { status: "active" }, gas: null }),
      normaliseRetailer({ id: "b", name: "B", electricity: { status: "deregistered" }, gas: null }),
      normaliseRetailer({ id: "g", name: "G", electricity: null, gas: { status: "active" } }),
    ].filter((r) => r !== null);
    expect(countReviewed(retailers)).toEqual({ count: 1, activeOnly: true });
  });
});
