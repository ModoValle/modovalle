import { describe, expect, it } from "vitest";
import {
  buildPdfScanOrder,
  classifyPdfError,
  formatPdfQrError,
  formatPdfScanProgress,
  isPdfFile,
  scanPdfPagesForCnmcQr,
} from "./qr-pdf-scan.js";

const VALID_QRE =
  "https://comparador.cnmc.gob.es/comparador/QRE?cp=28001&pP1=4.6&pP2=3.45&caP1=900&caP2=1200&caP3=1900";

describe("PDF bill QR scanner", () => {
  it("detects PDF files by MIME type or extension", () => {
    expect(isPdfFile({ type: "application/pdf", name: "bill" })).toBe(true);
    expect(isPdfFile({ type: "", name: "factura.PDF" })).toBe(true);
    expect(isPdfFile({ type: "image/png", name: "qr.png" })).toBe(false);
  });

  it("scans pages in reverse order and checks the last pages first when capped", () => {
    expect(buildPdfScanOrder(5)).toEqual([5, 4, 3, 2, 1]);
    const capped = buildPdfScanOrder(20, 15);
    expect(capped).toHaveLength(15);
    expect(capped.slice(0, 5)).toEqual([20, 19, 18, 17, 16]);
    expect(capped[capped.length - 1]).toBe(1);
    expect(new Set(capped).size).toBe(15);
  });

  it("exits early as soon as a CNMC QRE QR is found on a later page (e.g. page 5 of 5)", async () => {
    const visited: number[] = [];
    const progress: [number, number][] = [];
    const res = await scanPdfPagesForCnmcQr(
      5,
      (p) => {
        visited.push(p);
        return Promise.resolve(p === 5 ? [VALID_QRE] : []);
      },
      { onProgress: (p, t) => progress.push([p, t]) },
    );
    expect(res).toEqual({ ok: true, raw: VALID_QRE, page: 5 });
    expect(visited).toEqual([5]);
    expect(progress).toEqual([[5, 5]]);
  });

  it("skips a non-CNMC QR on one page and finds the valid CNMC QRE QR on another page", async () => {
    const visited: number[] = [];
    const res = await scanPdfPagesForCnmcQr(4, (p) => {
      visited.push(p);
      if (p === 4) return Promise.resolve(["https://example.com/download-app"]);
      if (p === 3) return Promise.resolve(["https://example.com/promo", VALID_QRE]);
      return Promise.resolve([]);
    });
    expect(res).toEqual({ ok: true, raw: VALID_QRE, page: 3 });
    expect(visited).toEqual([4, 3]);
  });

  it("returns no_qr_found with nonCnmcRaw when only non-CNMC QRs exist, or without when none exist", async () => {
    const onlyOther = await scanPdfPagesForCnmcQr(2, (p) =>
      Promise.resolve(p === 2 ? ["https://example.com/app"] : []),
    );
    expect(onlyOther).toEqual({
      ok: false,
      error: "no_qr_found",
      nonCnmcRaw: "https://example.com/app",
    });

    const empty = await scanPdfPagesForCnmcQr(3, () => Promise.resolve([]));
    expect(empty).toEqual({ ok: false, error: "no_qr_found" });
  });

  it("classifies password-protected and corrupted PDF errors cleanly", () => {
    expect(classifyPdfError({ name: "PasswordException", message: "No password given" })).toBe(
      "password_protected",
    );
    expect(
      classifyPdfError({ name: "InvalidPDFException", message: "Invalid PDF structure" }),
    ).toBe("invalid_pdf");
    expect(classifyPdfError(new Error("Corrupt stream"))).toBe("invalid_pdf");
  });

  it("provides localized ES and EN progress and error messages with no English leaking into ES", () => {
    expect(formatPdfScanProgress("es")).toContain("Buscando QR en el PDF");
    expect(formatPdfScanProgress("es", 4, 5)).toContain("pág. 4 de 5");
    expect(formatPdfScanProgress("es", 4, 5)).not.toContain("page");
    expect(formatPdfScanProgress("en", 4, 5)).toContain("page 4 of 5");

    for (const code of ["password_protected", "invalid_pdf", "no_qr_found"] as const) {
      const es = formatPdfQrError(code, "es");
      const en = formatPdfQrError(code, "en");
      expect(es.length).toBeGreaterThan(15);
      expect(en.length).toBeGreaterThan(15);
      expect(es).not.toMatch(/\b(password|corrupted|found|upload)\b/i);
    }
  });
});
