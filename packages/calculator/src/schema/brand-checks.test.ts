import { describe, expect, it, vi } from "vitest";

import { checkBrands } from "./brand-checks.js";

const retailer = (id: string, brands?: unknown) => ({
  name: `retailers/${id}.json`,
  data: { id, ...(brands === undefined ? {} : { brands }) },
});
const tariff = (retailerId: string, tariffId: string, brand?: unknown) => ({
  name: `tariffs/electricity/${retailerId}/${tariffId}.json`,
  data: { retailer_id: retailerId, tariff_id: tariffId, ...(brand === undefined ? {} : { brand }) },
});

describe("brand cross-checks", () => {
  it("passes a multi-brand retailer with tariffs that name one of its brands, null or no brand", () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(
      checkBrands(
        [retailer("alpha", [{ name: "Alpha" }, { name: "Chippio" }]), retailer("beta")],
        [
          tariff("alpha", "one", "Chippio"),
          tariff("alpha", "two", null),
          tariff("alpha", "three"),
          tariff("beta", "basic"),
        ],
      ),
    ).toBe(0);
    expect(errors).not.toHaveBeenCalled();
    errors.mockRestore();
  });

  it("fails on duplicate brand names within a retailer, ignoring case and surrounding spaces", () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(checkBrands([retailer("alpha", [{ name: "Chippio" }, { name: " chippio " }])], [])).toBe(
      1,
    );
    expect(errors.mock.calls[0]?.[0]).toMatch(/duplicate brand name/);
    errors.mockRestore();
  });

  it("fails when a tariff brand is not one of the retailer's brands", () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(
      checkBrands([retailer("alpha", [{ name: "Chippio" }])], [tariff("alpha", "one", "Chipio")]),
    ).toBe(1);
    expect(errors.mock.calls[0]?.[0]).toMatch(/is not one of the brands/);
    errors.mockRestore();
  });

  it("matches the brand name exactly, including case", () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(
      checkBrands([retailer("alpha", [{ name: "Chippio" }])], [tariff("alpha", "one", "chippio")]),
    ).toBe(1);
    errors.mockRestore();
  });

  it("fails when a tariff has a brand but its retailer lists no brands", () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(checkBrands([retailer("beta")], [tariff("beta", "one", "Chippio")])).toBe(1);
    expect(errors.mock.calls[0]?.[0]).toMatch(/lists no brands/);
    errors.mockRestore();
  });
});
