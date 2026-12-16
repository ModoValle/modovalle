import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  convertCsv,
  convertRow,
  EXPECTED_COLUMNS,
  parseCsv,
  parseExtras,
  parseNumber,
} from "../tariffs-csv.js";
import { cleanNote, dedupeReasons } from "../notes-clean.js";
import { Tariff } from "./tariff.js";
import { getTaxRates } from "./tax-rates.js";

// Snapshot of the research CSV rows for Naturgy, Repsol Energía Digital and Octopus Energy.
const samplePath = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "test-fixtures",
  "tariffs-raw.sample.csv",
);
const sample = readFileSync(samplePath, "utf8");

type Out = Tariff;

function row(overrides: Record<string, string>): Record<string, string> {
  const base = Object.fromEntries(EXPECTED_COLUMNS.map((c) => [c, ""]));
  return {
    ...base,
    retailer_id: "example-energia",
    tariff_name: "Example tariff",
    tariff_url: "https://example.com/t",
    tariff_type: "fixed",
    pack: "none",
    energy_periods: "single",
    energy_price_unit: "EUR/kWh",
    checked_at: "2026-12-16T10:00:00+01:00",
    evidence_url: "https://example.com/t",
    ...overrides,
  };
}

describe("CSV converter on the real sample rows", () => {
  const result = convertCsv(sample);

  it("recognises the real header", () => {
    expect(result.missing_columns).toEqual([]);
    expect(result.unexpected_columns).toEqual([]);
  });

  it("converts every tariff row and skips the 'no tariff published' row", () => {
    expect(result.results).toHaveLength(13);
    expect(result.results.filter((r) => r.ok)).toHaveLength(12);
    expect(result.results.filter((r) => r.skipped)).toHaveLength(1);
    expect(result.results.filter((r) => !r.ok && !r.skipped)).toHaveLength(0);
    for (const r of result.results.filter((r) => r.ok)) {
      expect(Tariff.safeParse(r.output).success).toBe(true);
    }
  });

  it("reports retailer-level columns without storing them", () => {
    expect(result.retailer_level["naturgy"]?.sells_gas).toBe("true");
    const out = result.results.find((r) => r.ok)!.output as Record<string, unknown>;
    expect(out).not.toHaveProperty("sells_gas");
  });

  it("maps a fixed tariff with surplus compensation and virtual battery", () => {
    const t = result.results.find((r) => r.tariff_id === "tarifa-por-uso-luz")!.output as Out;
    expect(t.pricing_type).toBe("fixed");
    expect(t.energy_periods).toBe("single");
    expect(t.energy_price_eur_kwh).toEqual({ p1: 0.148, p2: null, p3: null });
    expect(t.power_price).toEqual({ unit: "eur_kw_day", p1: 0.12303, p2: 0.061562 });
    expect(t.taxes.prices_include_taxes).toBe("both");
    expect(t.taxes.ex_tax?.energy_price_eur_kwh.p1).toBe(0.148);
    expect(t.taxes.derived).toBe(false);
    expect(t.surplus_compensation.type).toBe("fixed");
    expect(t.surplus_compensation.price?.value).toBe(0.06);
    expect(t.surplus_compensation.virtual_battery.offered).toBe(true);
    expect(t.not_published).toContain("/surplus_compensation/virtual_battery/expiry");
    const solar = t.evidence.find((e) => e.url === "https://www.naturgy.es/hogar/solar");
    expect(solar?.fields).toEqual([
      "/surplus_compensation/price",
      "/surplus_compensation/virtual_battery",
    ]);
  });

  it("maps a flat fee tariff", () => {
    const t = result.results.find((r) => r.tariff_id === "tarifa-plana-luz")!.output as Out;
    expect(t.pricing_type).toBe("flat_fee");
    expect(t.flat_fee).toEqual({
      monthly_fee: null,
      includes_taxes: false,
      included: "fixed_fee: personalised",
    });
    expect(t.surplus_compensation.type).toBe("none");
    expect(t.unusual).toBe(true);
  });

  it("keeps indexed margins that are not per kWh as text", () => {
    const t = result.results.find((r) => r.tariff_id === "octopus-flexi")!.output as Out;
    expect(t.pricing_type).toBe("indexed");
    expect(t.indexed?.margin_eur_kwh).toBeNull();
    expect(t.fees[0]?.amount).toBe(0.123);
    expect(t.fees[0]?.unit).toBe("eur_day");
    expect(t.taxes.prices_include_taxes).toBeNull();
    expect(t.taxes.ex_tax).toBeNull();
    expect(t.not_published).toContain("/taxes/prices_include_taxes");
  });
});

describe("CSV converter rules", () => {
  it("derives ex-tax prices with the versioned rates when prices include taxes", () => {
    const r = convertRow(
      row({
        energy_price_single: "0.121",
        power_price_p1: "0.1",
        power_price_p2: "0.05",
        power_price_unit: "EUR/kW/day",
        taxes_included: "true",
      }),
      2,
    );
    expect(r.errors).toEqual([]);
    const t = r.output as Out;
    const rates = getTaxRates(null)!;
    const div = (1 + rates.electricity_tax) * (1 + rates.vat);
    expect(t.taxes.derived).toBe(true);
    expect(t.taxes.rates_version).toBe("2026-06");
    expect(t.taxes.ex_tax?.energy_price_eur_kwh.p1).toBeCloseTo(0.121 / div, 6);
    expect(t.energy_price_eur_kwh.p1).toBe(0.121);
  });

  it("does not treat 'desde' prices or ranges as prices", () => {
    expect(parseNumber("desde 0.12").note).toBe("from_price");
    expect(parseNumber("0.10 - 0.12").note).toBe("range");
    const r = convertRow(row({ energy_price_single: "desde 0.12" }), 2);
    const t = r.output as Out;
    expect(t.energy_price_eur_kwh.p1).toBeNull();
    expect(t.price_notes[0]?.kind).toBe("from_price");
  });

  it("parses extras with their mode", () => {
    const w: string[] = [];
    const extras = parseExtras(
      "discount:10% on energy for 12 months|conditional:new contracts|free; service:App|included|free; ev:Charger|addon|1690 EUR; other:Wallet|only_certain_tariffs:Solar|not_published",
      w,
    );
    expect(extras.map((x) => x.mode)).toEqual([
      "conditional",
      "included",
      "optional_addon",
      "restricted_to_tariffs",
    ]);
    expect(extras[0]?.condition).toBe("new contracts");
    expect(extras[2]?.cost?.amount).toBe(1690);
    expect(extras[3]?.restricted_to_tariffs).toEqual(["Solar"]);
    expect(extras[3]?.cost?.text).toBe("not_published");
  });

  it("fills intro_offer from a discount with percentage and duration", () => {
    const r = convertRow(
      row({ extras: "discount:10% on energy for 12 months|conditional:new contracts|free" }),
      2,
    );
    const t = r.output as Out;
    expect(t.intro_offer).toEqual({
      months: 12,
      discount_percent: 10,
      energy_price_eur_kwh: null,
      applies_to: "energy",
      conditions: "new contracts",
    });
    expect(t.extras).toHaveLength(1);
  });

  it("maps bundle rows", () => {
    const r = convertRow(row({ pack: "electricity_gas", pack_base_tariff: "Base" }), 2);
    const t = r.output as Out;
    expect(t.bundle).toEqual({
      kind: "electricity_gas",
      base_tariff_name: "Base",
      price_note: null,
    });
    expect(t.tariff_id).toBe("example-tariff-electricity-gas");
  });

  it("parses quoted CSV fields", () => {
    const { rows } = parseCsv('a,b\n"x, y","he said ""hi"""\n');
    expect(rows[0]).toEqual({ a: "x, y", b: 'he said "hi"' });
  });

  it("uses eur_kw_no_period and flags the tariff unusual, appending to an existing reason", () => {
    const a = convertRow(
      row({
        power_price_p1: "0.142",
        power_price_unit: "EUR/kW (no time unit published)",
        unusual: "false",
      }),
      2,
    ).output as Out;
    expect(a.power_price.unit).toBe("eur_kw_no_period");
    expect(a.unusual).toBe(true);
    expect(a.unusual_reason).toBe("Power price published in EUR/kW without a time period");
    const b = convertRow(
      row({
        power_price_p1: "0.142",
        power_price_unit: "EUR/kW (no time unit published)",
        unusual: "true",
        unusual_reason: "EV-oriented tariff",
      }),
      2,
    ).output as Out;
    expect(b.unusual_reason).toBe(
      "EV-oriented tariff; Power price published in EUR/kW without a time period",
    );
  });

  it("keeps the conditional extra condition verbatim", () => {
    const w: string[] = [];
    const extras = parseExtras(
      "discount:5%|conditional:Domiciliación bancaria y factura-e|free",
      w,
    );
    expect(extras[0]?.mode).toBe("conditional");
    expect(extras[0]?.condition).toBe("Domiciliación bancaria y factura-e");
  });

  it("does not add the pack suffix when the name already says it is the pack", () => {
    const pack = convertRow(
      row({
        tariff_name: "Plan Ahora (Luz + Gas)",
        pack: "electricity_gas",
        pack_base_tariff: "Plan Ahora",
      }),
      2,
    );
    expect(pack.tariff_id).toBe("plan-ahora-luz-gas");
    const plain = convertRow(row({ tariff_name: "Plan Ahora Dual", pack: "electricity_gas" }), 2);
    expect(plain.tariff_id).toBe("plan-ahora-dual-electricity-gas");
  });

  it("keeps tariff ids unique per retailer, adding the pack suffix on collision", () => {
    const header = EXPECTED_COLUMNS.join(",");
    const line = (name: string, pack: string) =>
      EXPECTED_COLUMNS.map((c) =>
        c === "retailer_id"
          ? "example-energia"
          : c === "tariff_name"
            ? name
            : c === "pack"
              ? pack
              : c === "tariff_type"
                ? "fixed"
                : c === "checked_at"
                  ? "2026-12-16T10:00:00+01:00"
                  : "",
      ).join(",");
    const csv = [
      header,
      line("Plan Luz Gas", "none"),
      line("Plan Luz Gas", "electricity_gas"),
    ].join("\n");
    const r = convertCsv(csv);
    const ids = r.results.map((x) => x.tariff_id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(r.results.every((x) => x.ok)).toBe(true);
  });

  it("converted sample output has unique tariff ids per retailer", () => {
    const r = convertCsv(sample);
    const keys = r.results.filter((x) => x.ok).map((x) => x.retailer_id + "/" + x.tariff_id);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("status is unknown unless an optional status column says otherwise", () => {
    expect((convertRow(row({}), 2).output as Out).status).toBe("unknown");
    expect((convertRow(row({ status: "active" }), 2).output as Out).status).toBe("active");
    expect((convertRow(row({ status: "unknown" }), 2).output as Out).status).toBe("unknown");
    const withStatus = convertCsv(sample.trimEnd().split("\n")[0] + ",status\n");
    expect(withStatus.unexpected_columns).toEqual([]);
    expect(withStatus.missing_columns).toEqual([]);
  });
});

describe("CSV converter: approved mapping rules", () => {
  const out = (o: Record<string, string>) => {
    const r = convertRow(row(o), 2);
    expect(r.errors).toEqual([]);
    return r.output as Out;
  };
  const header = EXPECTED_COLUMNS.join(",");
  const csvLine = (o: Record<string, string>) =>
    EXPECTED_COLUMNS.map((c) => {
      const v = row(o)[c] ?? "";
      return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
    }).join(",");

  it("stores taxes_included selectable as selectable", () => {
    const t = out({ taxes_included: "selectable" });
    expect(t.taxes.prices_include_taxes).toBe("selectable");
    expect(t.taxes.ex_tax).toBeNull();
  });

  it("maps regulated_passthrough power to power_pass_through true with null prices", () => {
    const r = convertRow(
      row({
        power_price_p1: "regulated_passthrough",
        power_price_p2: "regulated_passthrough",
        power_price_unit: "not_published",
      }),
      2,
    );
    const t = r.output as Out;
    expect(r.ok).toBe(true);
    expect(t.power_pass_through).toBe(true);
    expect(t.power_price.p1).toBeNull();
    expect(t.power_price.p2).toBeNull();
    expect(t.price_notes.some((n) => n.text === "regulated_passthrough")).toBe(false);
    expect(out({ power_price_p1: "0.1" }).power_pass_through).toBeNull();
  });

  it("stores a published 0 as null with the note 'published as 0'", () => {
    const t = out({
      power_price_p1: "40.15",
      power_price_p2: "0.000000",
      power_price_unit: "EUR/kW/year",
    });
    expect(t.power_price.p2).toBeNull();
    expect(t.price_notes).toContainEqual(
      expect.objectContaining({ field: "/power_price/p2", text: "published as 0" }),
    );
  });

  it("stores a fee whose unit is not published with unit unknown", () => {
    const t = out({ fixed_fee: "3.5", fixed_fee_unit: "not_published", tariff_type: "indexed" });
    expect(t.fees[0]?.unit).toBe("unknown");
    expect(t.fees[0]?.amount).toBe(3.5);
  });

  it("divides prices published in cents by 100 and notes it", () => {
    const t = out({
      tariff_type: "time_of_use",
      energy_periods: "P1P2P3",
      energy_price_p1: "32.3823",
      energy_price_p2: "22.8968",
      energy_price_p3: "25.3866",
      energy_price_unit: "c.EUR/kWh",
      power_price_p1: "7.5903",
      power_price_p2: "0.1987",
      power_price_unit: "c.EUR/kW",
      power_price_period: "not_published",
      unusual: "true",
      unusual_reason: "reference prices",
    });
    expect(t.energy_price_eur_kwh).toEqual({ p1: 0.323823, p2: 0.228968, p3: 0.253866 });
    expect(t.energy_price_unit).toBe("eur_kwh");
    expect(t.power_price).toEqual({ unit: "eur_kw_no_period", p1: 0.075903, p2: 0.001987 });
    expect(t.price_notes.map((n) => n.text)).toContain(
      'Energy prices published in cents ("c.EUR/kWh"); divided by 100 and stored in EUR/kWh.',
    );
    expect(t.price_notes.map((n) => n.text)).toContain(
      'Power prices published in cents ("c.EUR/kW"); divided by 100 and stored in EUR.',
    );
  });

  it("maps field_evidence status=URL to /status", () => {
    const t = out({ field_evidence: "status=https://example.com/s" });
    expect(
      t.evidence.some((e) => e.url === "https://example.com/s" && e.fields.includes("/status")),
    ).toBe(true);
  });

  it("never maps 'EUR/kW/30 days' to eur_kw_day and stores it as unknown, unusual, with the literal unit", () => {
    const t = out({
      power_price_p1: "2.28",
      power_price_p2: "0.06",
      power_price_unit: "EUR/kW/30 days",
      power_price_period: "not_published",
      unusual: "false",
    });
    expect(t.power_price.unit).toBe("unknown");
    expect(t.power_price.p1).toBe(2.28);
    expect(t.unusual).toBe(true);
    expect(t.unusual_reason).toContain("EUR/kW/30 days");
    expect(t.price_notes).toContainEqual(
      expect.objectContaining({
        field: "/power_price/unit",
        text: 'Power price unit as published: "EUR/kW/30 days"; stored as unknown, values not converted.',
      }),
    );
    expect(
      out({ power_price_unit: "EUR/kW/day", power_price_period: "day" }).power_price.unit,
    ).toBe("eur_kw_day");
  });

  it("stores a power unit EUR/kWh as unknown, unusual, with the literal unit", () => {
    const t = out({
      power_price_p1: "29.7",
      power_price_unit: "EUR/kWh",
      power_price_period: "not_published",
      unusual: "true",
      unusual_reason: "doubtful power unit",
    });
    expect(t.power_price.unit).toBe("unknown");
    expect(t.unusual_reason).toBe(
      'doubtful power unit; Power price unit as published ("EUR/kWh") is not a known power unit; stored as unknown',
    );
  });

  it("stores an energy unit that is not EUR/kWh as unknown, unusual, values not converted", () => {
    const t = out({ energy_price_single: "0.217466", energy_price_unit: "EUR/kW (as published)" });
    expect(t.energy_price_unit).toBe("unknown");
    expect(t.energy_price_eur_kwh.p1).toBe(0.217466);
    expect(t.unusual).toBe(true);
    expect(t.unusual_reason).toContain("EUR/kW (as published)");
    expect(t.price_notes.some((n) => n.field === "/energy_price_unit")).toBe(true);
    expect(out({ energy_price_unit: "EUR/kWh" }).energy_price_unit).toBe("eur_kwh");
    const np = out({ energy_price_unit: "not_published" });
    expect(np.energy_price_unit).toBeNull();
    expect(np.not_published).toContain("/energy_price_unit");
  });

  it("stores a fixed tariff with P1P2P3 energy prices as time_of_use with a note, without flagging it unusual", () => {
    const t = out({
      tariff_type: "fixed",
      energy_periods: "P1P2P3",
      energy_price_p1: "0.2",
      energy_price_p2: "0.12",
      energy_price_p3: "0.09",
      unusual: "false",
    });
    expect(t.pricing_type).toBe("time_of_use");
    expect(t.unusual).toBe(false);
    expect(t.price_notes).toContainEqual(
      expect.objectContaining({
        field: "/pricing_type",
        text: 'Published as "fixed", meaning not indexed, but it lists per-period (P1/P2/P3) energy prices; stored as time_of_use.',
      }),
    );
    expect(out({ tariff_type: "fixed" }).pricing_type).toBe("fixed");
  });

  it("skips unnamed rows without tariff data and keeps unnamed rows with data, name null, id unnamed", () => {
    const empty = convertRow(
      row({
        tariff_name: "not_published",
        tariff_type: "not_published",
        energy_periods: "not_published",
        energy_price_unit: "not_published",
        notes: "No household tariff published.",
      }),
      2,
    );
    expect(empty.skipped).toBe(true);
    const kept = convertRow(
      row({
        tariff_name: "not_published",
        tariff_type: "indexed",
        energy_periods: "not_published",
        margin: "0.008 EUR/kWh",
      }),
      3,
    );
    expect(kept.ok).toBe(true);
    const t = kept.output as Out;
    expect(t.name).toBeNull();
    expect(t.tariff_id).toBe("unnamed");
    expect(t.not_published).toContain("/name");
  });

  it("keeps unnamed tariff ids unique per retailer with a numeric suffix", () => {
    const unnamed = {
      tariff_name: "not_published",
      tariff_type: "indexed",
      margin: "0.008 EUR/kWh",
    };
    const csv = [
      header,
      csvLine(unnamed),
      csvLine(unnamed),
      csvLine({ ...unnamed, retailer_id: "other" }),
    ].join("\n");
    const r = convertCsv(csv);
    expect(r.results.map((x) => x.ok)).toEqual([true, true, true]);
    expect(r.results.map((x) => x.tariff_id)).toEqual(["unnamed", "unnamed-2", "unnamed"]);
  });
});

describe("CSV converter: review fixes", () => {
  it("removes research-process sentences and keeps the published facts", () => {
    expect(
      cleanNote(
        "Read with a browser 2026-12-16 16:11. The page https://cye-energia.com/tarifa-electricidad-20td/ shows 'Modalidad fija' and 'Modalidad indexada'; earlier plain HTTP returned HTTP 202 with no content. Columns 'Sin impuestos' and 'Con impuestos'.",
      ),
    ).toBe(
      "The page https://cye-energia.com/tarifa-electricidad-20td/ shows 'Modalidad fija' and 'Modalidad indexada'. Columns 'Sin impuestos' and 'Con impuestos'.",
    );
    expect(
      cleanNote(
        "Named among the four household tariffs on the tariffs page, but its prices are not in the static HTML: the household calculator only contains the 'Hogar 24h' panel. Prices need a browser visit. Crypto 24h is the tariff that allows paying with cryptocurrencies (FAQ). Browser visits on 2026-12-16 16:10 (tariffs index) and 16:13 (household calculator) showed no prices for this tariff; only 'Hogar 24h' was offered in 'Elige tu tarifa'. Prices stay not_published.",
      ),
    ).toBe(
      "Named among the four household tariffs on the tariffs page, but its prices are not shown on the page: the household calculator only contains the 'Hogar 24h' panel. Crypto 24h is the tariff that allows paying with cryptocurrencies (FAQ). No prices shown for this tariff. Only 'Hogar 24h' was offered in 'Elige tu tarifa'.",
    );
    expect(
      cleanNote(
        "Links from the homepage to /content/ paths were not followed because robots.txt disallows them.Personalised monthly fee, amount not published.",
      ),
    ).toBe("Personalised monthly fee, amount not published.");
    expect(
      cleanNote(
        "Second power figure 0,0767 EUR/kW día is labelled 'P3', not P2; kept in notes as published, power_price_p2 not_published.",
      ),
    ).toBe(
      "Second power figure 0,0767 EUR/kW día is labelled 'P3', not P2; kept here as published, and the P2 power price is not published.",
    );
    expect(
      cleanNote(
        "Base electricity tariff of the pack not stated. Read with a browser 2026-12-16 16:16: no electricity prices published.",
      ),
    ).toBe(
      "Base electricity tariff of the pack not stated. No electricity prices are published for this pack.",
    );
  });

  it("leaves notes without process wording unchanged, including ' | ' separators and quotes", () => {
    const t =
      "Fecha de validez: hasta el 30 de abril de 2027. | Service area: 'España peninsular'. Site endesa.com is shared.";
    expect(cleanNote(t)).toBe(t);
    expect(cleanNote(null)).toBeNull();
    expect(
      cleanNote(
        "Site electricadealginet.com is the census website of both 'A, S.L' and 'B S.Coop V.'; the same tariffs are recorded for both.",
      ),
    ).toBe(
      "Site electricadealginet.com is the website of both 'A, S.L' and 'B S.Coop V.'; the same tariffs are listed for both.",
    );
  });

  it("rewrites 'to be checked' and flags the tariff unusual", () => {
    const out = convertRow(
      row({
        notes:
          "Unclear whether default prices (toggle 'Ver precios con impuestos y descuentos' off) include discounts; to be checked",
        unusual: "false",
      }),
      2,
    ).output as Out;
    expect(out.conditions).toBe(
      "The page does not state whether the default prices include a discount.",
    );
    expect(out.unusual).toBe(true);
    expect(out.unusual_reason).toBe(
      "The page does not state whether the default prices include a discount.",
    );
  });

  it("does not flag EUR/kW without a time period when no power price is published", () => {
    const out = convertRow(
      row({
        power_price_p1: "not_published",
        power_price_p2: "not_published",
        power_price_unit: "EUR/kW",
        unusual: "false",
      }),
      2,
    ).output as Out;
    expect(out.power_price.unit).toBeNull();
    expect(out.unusual).toBe(false);
    expect(out.unusual_reason).toBeNull();
  });

  it("dedupes unusual reasons, including the two wordings of the missing power period", () => {
    expect(
      dedupeReasons(
        "power in EUR/kW with no period published; Power price published in EUR/kW without a time period",
      ),
    ).toBe("power in EUR/kW with no period published");
    expect(dedupeReasons("Reference prices only; reference prices only.")).toBe(
      "Reference prices only",
    );
    const out = convertRow(
      row({
        power_price_p1: "0.142",
        power_price_p2: "0.086",
        power_price_unit: "EUR/kW (no time unit published)",
        unusual: "true",
        unusual_reason: "power in EUR/kW with no period published",
      }),
      2,
    ).output as Out;
    expect(out.unusual_reason).toBe("power in EUR/kW with no period published");
  });

  it("stores an explicit published margin of 0 as the number 0", () => {
    const out = convertRow(
      row({
        tariff_type: "indexed",
        margin: "0",
        notes:
          "'Sin márgenes en el kWh: Pagas el consumo a precio de coste real' (margin recorded as 0).",
      }),
      2,
    ).output as Out;
    expect(out.indexed?.margin_eur_kwh).toBe(0);
    expect(out.indexed?.formula_text ?? "").not.toContain("margin: 0");
    expect(out.conditions).toContain(
      "'Sin márgenes en el kWh: Pagas el consumo a precio de coste real'",
    );
  });
});
