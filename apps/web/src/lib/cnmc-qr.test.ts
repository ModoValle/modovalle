import { describe, expect, it } from "vitest";
import { formatCnmcQrError, parseCnmcQrUrl, territoryFromPostalCode } from "./cnmc-qr.js";

describe("CNMC QRE bill QR parser", () => {
  it("parses a full annual QRE URL with dots, commas, and discards cups", () => {
    const url =
      "https://comparador.cnmc.gob.es/comparador/QRE?cups=ES0021000000000000XX&cp=28001&pP1=4,600&pP2=3.45&caP1=900&caP2=1200&caP3=1900&cfP1=100&cfP2=100&cfP3=100&iniF=2026-01-01&finF=2026-01-31";
    const res = parseCnmcQrUrl(url);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data).toEqual({
      powerP1: 4.6,
      powerP2: 3.45,
      annualElecKwh: 4000,
      pctP1: 23,
      pctP2: 30,
      pctP3: 47,
      consumptionSource: "annual",
      annualized: false,
      billingDays: null,
      territory: "peninsula",
      territorySource: "cp",
      hasSurplusEur: false,
      surplusEur: null,
    });
    expect(JSON.stringify(res)).not.toContain("ES0021");
    expect(JSON.stringify(res)).not.toContain("cups");
    expect(JSON.stringify(res)).not.toContain("28001");
  });

  it("accepts missing protocol, http, lowercase keys/path, and trims whitespace", () => {
    const res = parseCnmcQrUrl(
      "  comparador.cnmc.gob.es/comparador/qre?pp1=5.75&pp2=5.75&cap1=500&cap2=1000&cap3=3500  ",
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data.powerP1).toBe(5.75);
    expect(res.data.annualElecKwh).toBe(5000);
    expect(res.data.pctP1 + res.data.pctP2 + res.data.pctP3).toBe(100);
    expect(res.data.territory).toBeNull();
    expect(res.data.territorySource).toBeNull();
  });

  it("annualizes billing-period consumption with YYYY-MM-DD and DD/MM/YYYY dates", () => {
    const iso = parseCnmcQrUrl(
      "https://comparador.cnmc.gob.es/comparador/QRE?pP1=4.6&pP2=4.6&cfP1=60&cfP2=90&cfP3=150&iniF=2026-01-01&finF=2026-01-31",
    );
    expect(iso.ok).toBe(true);
    if (!iso.ok) return;
    expect(iso.data.consumptionSource).toBe("annualized");
    expect(iso.data.annualized).toBe(true);
    expect(iso.data.billingDays).toBe(30);
    expect(iso.data.annualElecKwh).toBe(3650);
    expect([iso.data.pctP1, iso.data.pctP2, iso.data.pctP3]).toEqual([20, 30, 50]);

    const dmy = parseCnmcQrUrl(
      "https://comparador.cnmc.gob.es/comparador/QRE?pP1=3.45&cfP1=50&cfP2=50&cfP3=100&iniF=01/03/2026&finF=31/03/2026",
    );
    expect(dmy.ok).toBe(true);
    if (!dmy.ok) return;
    expect(dmy.data.billingDays).toBe(30);
    expect(dmy.data.annualElecKwh).toBe(Math.round((200 * 365) / 30));
    expect(dmy.data.powerP2).toBe(3.45);
  });

  it("maps Spanish postal codes to fiscal territory and ignores invalid ones", () => {
    expect(territoryFromPostalCode("28001")).toBe("peninsula");
    expect(territoryFromPostalCode("08010")).toBe("peninsula");
    expect(territoryFromPostalCode("35001")).toBe("canarias");
    expect(territoryFromPostalCode("38001")).toBe("canarias");
    expect(territoryFromPostalCode("51001")).toBe("ceuta_melilla");
    expect(territoryFromPostalCode("52001")).toBe("ceuta_melilla");
    expect(territoryFromPostalCode("00000")).toBeNull();
    expect(territoryFromPostalCode("53001")).toBeNull();
    expect(territoryFromPostalCode("2800")).toBeNull();
    expect(territoryFromPostalCode(undefined)).toBeNull();
  });

  it("flags surplus compensation in euros (exc) without inventing kWh", () => {
    const res = parseCnmcQrUrl(
      "https://comparador.cnmc.gob.es/comparador/QRE?cp=35001&pP1=4.6&pP2=4.6&caP1=500&caP2=1000&caP3=2000&exc=14,50",
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data.territory).toBe("canarias");
    expect(res.data.hasSurplusEur).toBe(true);
    expect(res.data.surplusEur).toBe(14.5);
    expect(res.data).not.toHaveProperty("surplusKwh");
  });

  it("rejects invalid URLs, non-CNMC hosts, gas QRG, missing power/consumption, and bad dates", () => {
    expect(parseCnmcQrUrl("   ")).toEqual({ ok: false, error: "empty" });
    expect(parseCnmcQrUrl("http://[::1")).toEqual({ ok: false, error: "invalid_url" });
    expect(parseCnmcQrUrl("https://example.com/comparador/QRE?pP1=4.6&caP1=100")).toEqual({
      ok: false,
      error: "not_cnmc",
    });
    expect(parseCnmcQrUrl("https://comparador.cnmc.gob.es/comparador/QRG?cp=28001")).toEqual({
      ok: false,
      error: "gas_qr",
    });
    expect(parseCnmcQrUrl("https://comparador.cnmc.gob.es/comparador/otra")).toEqual({
      ok: false,
      error: "not_qre",
    });
    expect(parseCnmcQrUrl("https://comparador.cnmc.gob.es/comparador/QRE?caP1=1000")).toEqual({
      ok: false,
      error: "missing_power",
    });
    expect(parseCnmcQrUrl("https://comparador.cnmc.gob.es/comparador/QRE?pP1=4.6")).toEqual({
      ok: false,
      error: "missing_consumption",
    });
    expect(
      parseCnmcQrUrl(
        "https://comparador.cnmc.gob.es/comparador/QRE?pP1=4.6&cfP1=100&iniF=2026-02-20&finF=2026-02-10",
      ),
    ).toEqual({ ok: false, error: "invalid_dates" });
    expect(
      parseCnmcQrUrl(
        "https://comparador.cnmc.gob.es/comparador/QRE?pP1=4.6&cfP1=100&iniF=2026-02-31&finF=2026-03-10",
      ),
    ).toEqual({ ok: false, error: "invalid_dates" });

    for (const code of [
      "empty",
      "invalid_url",
      "not_cnmc",
      "gas_qr",
      "not_qre",
      "missing_power",
      "missing_consumption",
      "invalid_dates",
    ] as const) {
      expect(formatCnmcQrError(code, "es").length).toBeGreaterThan(5);
      expect(formatCnmcQrError(code, "en").length).toBeGreaterThan(5);
    }
  });
});
