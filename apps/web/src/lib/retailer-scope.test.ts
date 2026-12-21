import { describe, expect, it } from "vitest";
import {
  classifyRetailerScope,
  isRegionalOrLocal,
  requiresMembership,
  retailerBadges,
} from "./retailer-scope.js";

describe("retailer scope", () => {
  it("treats peninsular or national scope as national", () => {
    expect(classifyRetailerScope({ electricity: { scope: ["P"] } })).toEqual({ kind: "national" });
    expect(classifyRetailerScope({ electricity: { scope: ["N"] } })).toEqual({ kind: "national" });
    expect(classifyRetailerScope({ electricity: { scope: ["p"] } })).toEqual({ kind: "national" });
    expect(classifyRetailerScope({})).toEqual({ kind: "national" });
    expect(
      classifyRetailerScope({
        service_area: ["todo el territorio peninsular"],
        electricity: { scope: ["P"] },
      }),
    ).toEqual({ kind: "national" });
    expect(classifyRetailerScope({ electricity: { scope: ["INT FR"] } })).toEqual({
      kind: "national",
    });
  });

  it("detects regions from CNMC codes and service_area", () => {
    expect(
      classifyRetailerScope({
        service_area: ["Comunidad Valenciana"],
        electricity: { scope: ["V"] },
      }),
    ).toEqual({ kind: "regional", region: "valencia" });
    expect(
      classifyRetailerScope({ electricity: { scope: ["GC", "FL", "PA", "HI", "TG"] } }),
    ).toEqual({ kind: "regional", region: "canarias" });
    expect(classifyRetailerScope({ electricity: { scope: ["SB"] } })).toEqual({
      kind: "regional",
      region: "baleares",
    });
    expect(classifyRetailerScope({ electricity: { scope: ["AR"] } })).toEqual({
      kind: "regional",
      region: "aragon",
    });
    expect(classifyRetailerScope({ electricity: { scope: ["CE"] } })).toEqual({
      kind: "regional",
      region: "ceuta",
    });
  });

  it("detects local coverage", () => {
    expect(
      classifyRetailerScope({
        service_area: ["término municipal de Sudanell"],
        electricity: { scope: ["P"] },
      }),
    ).toEqual({ kind: "local" });
    expect(classifyRetailerScope({ electricity: { scope: ["CAMPRODON LLANARS (GE)"] } })).toEqual({
      kind: "local",
    });
    expect(isRegionalOrLocal({ service_area: ["Oñati"] })).toBe(true);
  });

  it("reads membership in both data-repo and compact form", () => {
    expect(requiresMembership({ membership_required: { required: true, fee: 100 } })).toBe(true);
    expect(requiresMembership({ membership_required: true })).toBe(true);
    expect(requiresMembership({ membership_required: { required: false } })).toBe(false);
    expect(requiresMembership({ membership_required: null })).toBe(false);
  });

  it("builds localized badges", () => {
    const rec = { service_area: ["Comunidad Valenciana"], membership_required: true };
    expect(retailerBadges(rec, "es")).toEqual(["Solo Comunidad Valenciana", "Requiere socio"]);
    expect(retailerBadges(rec, "en")).toEqual(["Valencian Community only", "Membership required"]);
    expect(retailerBadges({ service_area: ["Oñati"] }, "es")).toEqual(["Ámbito local"]);
    expect(retailerBadges({ service_area: ["Oñati"] }, "en")).toEqual(["Local only"]);
    expect(retailerBadges({ electricity: { scope: ["P"] } }, "es")).toEqual([]);
  });
});
