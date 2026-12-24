import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildCatalogIndex,
  renderRetailerPage,
  renderTariffPage,
  type CatalogBundle,
} from "./catalog.js";
import { normalizeEmail, normalizeXHandle, resolveRetailerContact } from "./contact-links.js";
import { buildComparatorPayload, hydrateComparatorDataset } from "./comparator-catalog.js";
import { DEFAULT_STATE } from "./comparator-state.js";
import { renderComparatorApp } from "./comparator-render.js";

function ld(html: string): Record<string, unknown>[] {
  return [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(
    (m) => JSON.parse(m[1] ?? "null") as Record<string, unknown>,
  );
}

const elec = (retailer: string, id: string, brand?: string) => ({
  file: `electricity/${retailer}/${id}.json`,
  record: {
    retailer_id: retailer,
    tariff_id: id,
    name: `Tarifa ${id}`,
    ...(brand ? { brand } : {}),
    status: "active",
    pricing_type: "fixed",
    energy_periods: 1,
    energy_price_eur_kwh: { p1: 0.12, p2: null, p3: null },
    power_price: { p1: 30, p2: 10, unit: "eur_kw_year" },
    taxes: { prices_include_taxes: false },
    lock_in: { permanence: false, months: null },
  },
});

const retailer = (id: string, extra: Record<string, unknown>) => ({
  file: `${id}.json`,
  record: {
    id,
    name: `${id.toUpperCase()}, S.L.`,
    commercial_name: `Comercial ${id}`,
    tax_id: "B00000000",
    website: `https://${id}.example/`,
    electricity: { status: "active" },
    gas: { status: "active" },
    ...extra,
  },
});

const bundle: CatalogBundle = {
  generated_at: "2026-12-23T00:00:00.000Z",
  source: {
    repo: "ModoValle/data",
    ref: "main",
    commit: "0".repeat(40),
    commit_date: "2026-12-23",
  },
  retailers: [
    retailer("both", {
      contact: { email: " hola@both.example " },
      social: { x: "https://twitter.com/BothEnergia/" },
      brands: [{ name: "SubBrand", contact: { email: "sub@both.example" }, social: null }],
    }),
    retailer("mailonly", { contact: { email: "info@mail.example" }, social: { x: null } }),
    retailer("xonly", { contact: null, social: { x: "@XOnly_es" } }),
    retailer("none", {}),
  ],
  tariffs: [
    elec("both", "base"),
    elec("both", "sub", "SubBrand"),
    elec("mailonly", "a"),
    elec("xonly", "a"),
    elec("none", "a"),
  ],
  gas_tariffs: [
    {
      file: "gas/both/gas.json",
      record: {
        retailer_id: "both",
        tariff_id: "gas",
        name: "Gas Hogar",
        status: "active",
        pricing_type: "fixed",
        prices: [{ toll: "RL.1", fixed_eur_month: 5, energy_eur_kwh: 0.08 }],
        taxes: { prices_include_taxes: false },
        lock_in: { permanence: false, months: null },
      },
    },
    {
      file: "gas/none/gas.json",
      record: {
        retailer_id: "none",
        tariff_id: "gas",
        name: "Gas Hogar",
        status: "active",
        pricing_type: "fixed",
        prices: [{ toll: "RL.1", fixed_eur_month: 5, energy_eur_kwh: 0.08 }],
        taxes: { prices_include_taxes: false },
        lock_in: { permanence: false, months: null },
      },
    },
  ],
} as unknown as CatalogBundle;

describe("contact helpers", () => {
  it("normalizes X handles from handles and profile URLs", () => {
    expect(normalizeXHandle("@handle")).toBe("handle");
    expect(normalizeXHandle("handle")).toBe("handle");
    expect(normalizeXHandle("https://x.com/handle")).toBe("handle");
    expect(normalizeXHandle("https://twitter.com/handle/")).toBe("handle");
    expect(normalizeXHandle("x.com/Handle_1?lang=es")).toBe("Handle_1");
    for (const bad of [
      "",
      "  ",
      "@",
      "bad handle",
      "way_too_long_handle_x",
      "https://example.com/h",
      "a.b",
      null,
      5,
    ]) {
      expect(normalizeXHandle(bad)).toBeNull();
    }
  });

  it("trims and validates emails", () => {
    expect(normalizeEmail(" a@b.es ")).toBe("a@b.es");
    expect(normalizeEmail("nope")).toBeNull();
    expect(normalizeEmail(null)).toBeNull();
  });

  it("prefers sub-brand contact per field and falls back to the retailer", () => {
    const rec = bundle.retailers[0]!.record as Record<string, unknown>;
    expect(resolveRetailerContact(rec, "SubBrand")).toEqual({
      email: "sub@both.example",
      xHandle: "BothEnergia",
    });
    expect(resolveRetailerContact(rec)).toEqual({
      email: "hola@both.example",
      xHandle: "BothEnergia",
    });
  });
});

describe("contact links on catalog pages", () => {
  const idx = buildCatalogIndex(bundle);
  const get = (id: string) => idx.retailersById.get(id)!;

  it("renders retailer pages with both, email only, X only, and neither", () => {
    const es = renderRetailerPage(get("both"), "es", "");
    const en = renderRetailerPage(get("both"), "en", "");
    expect(es).toContain('Correo: <a href="mailto:hola@both.example">hola@both.example</a>');
    expect(es).toContain(
      'X: <a href="https://x.com/BothEnergia" target="_blank" rel="noopener noreferrer">@BothEnergia</a>',
    );
    expect(es).not.toContain("Email:");
    expect(en).toContain('Email: <a href="mailto:hola@both.example">');
    const org = ld(es).find((j) => j["@type"] === "Organization")!;
    expect(org.email).toBe("hola@both.example");
    expect(org.sameAs).toEqual(["https://x.com/BothEnergia"]);

    const mail = renderRetailerPage(get("mailonly"), "es", "");
    expect(mail).toContain("mailto:info@mail.example");
    const mailLine = /<p class="tariff-retailer contact-links">(.*?)<\/p>/.exec(mail)?.[1] ?? "";
    expect(mailLine).not.toContain("x.com/");
    expect(mailLine).not.toContain("·");

    const xo = renderRetailerPage(get("xonly"), "en", "");
    expect(xo).toContain("@XOnly_es");
    const xLine = /<p class="tariff-retailer contact-links">(.*?)<\/p>/.exec(xo)?.[1] ?? "";
    expect(xLine).toContain("@XOnly_es");
    expect(xLine).not.toContain("mailto:");

    const none = renderRetailerPage(get("none"), "es", "");
    expect(none).not.toContain("contact-links");
    const noneOrg = ld(none).find((j) => j["@type"] === "Organization")!;
    expect(noneOrg).not.toHaveProperty("email");
    expect(noneOrg).not.toHaveProperty("sameAs");
  });

  it("renders tariff pages (electricity & gas, ES & EN) with contact, sub-brand fallback, and without", () => {
    const both = get("both");
    const base = both.electricityTariffs.find((t) => t.tariffId === "base")!;
    const sub = both.electricityTariffs.find((t) => t.tariffId === "sub")!;
    const gas = both.gasTariffs[0]!;
    for (const locale of ["es", "en"] as const) {
      const html = renderTariffPage(base, idx, locale, "");
      expect(html).toContain("mailto:hola@both.example");
      expect(html).toContain("https://x.com/BothEnergia");
      const g = renderTariffPage(gas, idx, locale, "");
      expect(g).toContain("mailto:hola@both.example");
      expect(g).toContain("@BothEnergia");
    }
    expect(renderTariffPage(base, idx, "es", "")).toContain("Correo:");
    expect(renderTariffPage(base, idx, "en", "")).toContain("Email:");

    const subHtml = renderTariffPage(sub, idx, "es", "");
    expect(subHtml).toContain("mailto:sub@both.example");
    expect(subHtml).toContain("@BothEnergia");
    const svc = ld(subHtml).find((j) => j["@type"] === "Service")!;
    expect((svc.brand as Record<string, unknown>).email).toBe("sub@both.example");
    expect((svc.provider as Record<string, unknown>).email).toBe("hola@both.example");

    for (const t of [get("none").electricityTariffs[0]!, get("none").gasTariffs[0]!]) {
      const html = renderTariffPage(t, idx, "es", "");
      expect(html).not.toContain("contact-links");
      expect(html).not.toContain("mailto:");
      const s = ld(html).find((j) => j["@type"] === "Service")!;
      expect(s.provider).not.toHaveProperty("sameAs");
    }
  });

  it("keeps comparator cards free of email and X links", async () => {
    const raw = JSON.parse(
      await readFile(
        resolve(import.meta.dirname, "../../../mcp/generated/data-bundle.json"),
        "utf8",
      ),
    ) as Parameters<typeof buildComparatorPayload>[0];
    const h = hydrateComparatorDataset(buildComparatorPayload(raw));
    for (const mode of ["luz", "gas", "dual"] as const) {
      const html = renderComparatorApp({ ...DEFAULT_STATE, mode }, h, "es");
      expect(html).not.toContain("mailto:");
      expect(html).not.toContain("x.com/");
    }
  });
});
