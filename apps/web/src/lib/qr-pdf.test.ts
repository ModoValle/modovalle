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

import QRCode from "qrcode";
import jsQRImport from "jsqr";
import { PDF_RENDER_SCALES, buildScaleAttempts, decodeWithScaleFallback } from "./qr-pdf-scale.js";

type JsQrFn = (
  data: Uint8ClampedArray,
  width: number,
  height: number,
  options?: { inversionAttempts?: "dontInvert" | "onlyInvert" | "attemptBoth" | "invertFirst" },
) => { data: string } | null;
const jsQR: JsQrFn =
  typeof jsQRImport === "function"
    ? jsQRImport
    : (jsQRImport as unknown as { default: JsQrFn }).default;

const PT_PER_CM = 72 / 2.54;
const PAGE_W_PT = 595;
const PAGE_H_PT = 842;

/** Rasterizes a synthetic A4 page with a QR of the given physical size (cm) at a render scale. */
function renderSyntheticPage(
  url: string,
  sizeCm: number,
  scale: number,
): {
  data: Uint8ClampedArray;
  width: number;
  height: number;
} {
  const qr = QRCode.create(url, { errorCorrectionLevel: "M" });
  const n = qr.modules.size;
  const width = Math.round(PAGE_W_PT * scale);
  const height = Math.round(PAGE_H_PT * scale);
  const data = new Uint8ClampedArray(width * height * 4).fill(255);
  const side = sizeCm * PT_PER_CM * scale;
  const cell = side / n;
  const ox = width - side - 40 * scale;
  const oy = height - side - 40 * scale;
  for (let y = Math.floor(oy); y < Math.ceil(oy + side); y++) {
    for (let x = Math.floor(ox); x < Math.ceil(ox + side); x++) {
      const mx = Math.floor((x + 0.5 - ox) / cell);
      const my = Math.floor((y + 0.5 - oy) / cell);
      if (mx >= 0 && my >= 0 && mx < n && my < n && qr.modules.data[my * n + mx]) {
        const i = (y * width + x) * 4;
        data[i] = 0;
        data[i + 1] = 0;
        data[i + 2] = 0;
      }
    }
  }
  return { data, width, height };
}

function decodeSynthetic(url: string, sizeCm: number, scale: number): string | null {
  const img = renderSyntheticPage(url, sizeCm, scale);
  return jsQR(img.data, img.width, img.height, { inversionAttempts: "attemptBoth" })?.data ?? null;
}

describe("multi-scale PDF QR fallback", () => {
  it("orders attempts as base render, downscales, then native re-renders", () => {
    expect(buildScaleAttempts()).toEqual([
      { scale: 3, kind: "render" },
      { scale: 2.5, kind: "downscale" },
      { scale: 2, kind: "downscale" },
      { scale: 1.5, kind: "downscale" },
      { scale: 2.5, kind: "render" },
      { scale: 2, kind: "render" },
      { scale: 1.5, kind: "render" },
    ]);
    expect(PDF_RENDER_SCALES[0]).toBe(3);
  });

  it("stops at the first attempt that yields a CNMC QRE payload", async () => {
    const tried: string[] = [];
    const hits = await decodeWithScaleFallback((a) => {
      tried.push(a.kind + a.scale);
      if (a.kind === "downscale" && a.scale === 2) return Promise.resolve([VALID_QRE]);
      return Promise.resolve(a.scale === 3 ? ["https://example.com/app"] : []);
    });
    expect(hits).toContain(VALID_QRE);
    expect(tried).toEqual(["render3", "downscale2.5", "downscale2"]);
  });

  it("tries every attempt and keeps non-CNMC payloads when no CNMC QR is found", async () => {
    let count = 0;
    const hits = await decodeWithScaleFallback(() => {
      count++;
      return Promise.resolve(["https://example.com/app"]);
    });
    expect(count).toBe(7);
    expect(hits).toEqual(["https://example.com/app"]);
  });

  for (const cm of [1.5, 2, 2.5, 3]) {
    it(`decodes a synthetic ${cm} cm CNMC QR on A4 through the multi-scale attempts`, async () => {
      const decoded = await decodeWithScaleFallback(({ scale }) => {
        const hit = decodeSynthetic(VALID_QRE, cm, scale);
        return Promise.resolve(hit ? [hit] : []);
      });
      expect(decoded).toContain(VALID_QRE);
    });
  }

  it("finds the CNMC QR on page 5 of 5 when page 1 carries a non-CNMC QR", async () => {
    const visited: number[] = [];
    const res = await scanPdfPagesForCnmcQr(5, async (p) => {
      visited.push(p);
      if (p === 5) {
        return decodeWithScaleFallback(({ scale }) => {
          const hit = decodeSynthetic(VALID_QRE, 2.5, scale);
          return Promise.resolve(hit ? [hit] : []);
        });
      }
      if (p === 1) return ["https://example.com/download-app"];
      return [];
    });
    expect(res).toEqual({ ok: true, raw: VALID_QRE, page: 5 });
    expect(visited).toEqual([5]);
  });

  it("finds the CNMC QR on page 20 of a 20-page PDF with a non-CNMC QR on page 1", async () => {
    const visited: number[] = [];
    const res = await scanPdfPagesForCnmcQr(20, async (p) => {
      visited.push(p);
      if (p === 20) {
        return decodeWithScaleFallback(({ scale }) => {
          const hit = decodeSynthetic(VALID_QRE, 2.5, scale);
          return Promise.resolve(hit ? [hit] : []);
        });
      }
      return p === 1 ? ["https://example.com/download-app"] : [];
    });
    expect(res).toEqual({ ok: true, raw: VALID_QRE, page: 20 });
    expect(visited).toEqual([20]);
  });

  it("reports the non-CNMC QR only after scanning all pages without a CNMC QR", async () => {
    const visited: number[] = [];
    const res = await scanPdfPagesForCnmcQr(5, (p) => {
      visited.push(p);
      return Promise.resolve(p === 1 ? ["https://example.com/download-app"] : []);
    });
    expect(visited).toEqual([5, 4, 3, 2, 1]);
    expect(res).toEqual({
      ok: false,
      error: "no_qr_found",
      nonCnmcRaw: "https://example.com/download-app",
    });
  });
});
