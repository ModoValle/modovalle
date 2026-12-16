import { describe, expect, it } from "vitest";

import { VERSION } from "./index.js";

describe("@modovalle/calculator", () => {
  it("exports a version", () => {
    expect(VERSION).toBe("0.0.0");
  });
});
