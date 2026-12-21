import { describe, expect, it } from "vitest";
import { localizeSurplusNote } from "./surplus-notes.js";

describe("surplus note localization", () => {
  it("translates every calculator note to Spanish and keeps English", () => {
    const notes = [
      "Includes optional free solar add-on.",
      "Surplus credit capped at the energy term.",
      "Surplus price applied before taxes (tax wording not stated by retailer).",
      "Surplus compensation not published; no credit applied.",
      "Surplus compensation needs a paid optional add-on; no credit applied.",
      "Surplus compensation is an optional add-on with unpublished cost; no credit applied.",
      "No surplus compensation; no credit applied.",
      "Indexed surplus compensation not estimated; no credit applied.",
      "Surplus compensation price not published; no credit applied.",
      "Surplus price tax basis not stated as ex-tax; no credit applied.",
      "Published compensation cap is 'monthly_bill'; credit capped at the energy term.",
    ];
    for (const n of notes) {
      const es = localizeSurplusNote(n, "es");
      expect(es).not.toMatch(/credit|surplus|add-on|Revisa/i);
      expect(localizeSurplusNote(n, "en")).toBe(n);
    }
  });

  it("translates combined notes sentence by sentence", () => {
    expect(
      localizeSurplusNote(
        "Includes optional free solar add-on. Surplus credit capped at the energy term.",
        "es",
      ),
    ).toBe(
      "Incluye el servicio opcional gratuito de compensación de excedentes. La compensación se limita al importe del término de energía.",
    );
  });
});

describe("surplus note localization: tax wording not stated", () => {
  it("uses the exact Spanish wording, alone and combined", () => {
    const en = "Surplus price applied before taxes (tax wording not stated by retailer).";
    const es =
      "Excedentes aplicados antes de impuestos (la comercializadora no especifica fiscalidad).";
    expect(localizeSurplusNote(en, "es")).toBe(es);
    expect(
      localizeSurplusNote(
        "Includes optional free solar add-on. " + en + " Surplus credit capped at the energy term.",
        "es",
      ),
    ).toBe(
      "Incluye el servicio opcional gratuito de compensación de excedentes. " +
        es +
        " La compensación se limita al importe del término de energía.",
    );
  });
});
