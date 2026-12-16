import { describe, expect, it } from "vitest";
import { normaliseRetailer } from "./retailers.js";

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
