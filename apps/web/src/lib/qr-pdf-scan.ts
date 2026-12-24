/**
 * Pure multi-page PDF QR scanning helpers and localized ES/EN messages.
 * Kept free of pdfjs-dist imports so the initial comparator bundle never pulls in pdfjs.
 */
import { parseCnmcQrUrl } from "./cnmc-qr.js";
import type { Locale } from "./i18n.js";

export const MAX_PDF_PAGES = 15;

export type PdfQrErrorCode = "password_protected" | "invalid_pdf" | "no_qr_found";

export type PdfQrScanResult =
  | { ok: true; raw: string; page: number }
  | { ok: false; error: PdfQrErrorCode; nonCnmcRaw?: string };

export function isPdfFile(file: { type?: string; name?: string }): boolean {
  const mime = (file.type ?? "").toLowerCase();
  if (mime === "application/pdf" || mime === "application/x-pdf") return true;
  return /\.pdf$/i.test((file.name ?? "").trim());
}

/**
 * Returns 1-based page numbers to scan, prioritizing the end of the PDF where
 * Spanish electricity bills usually place the CNMC QR code.
 *
 * - If numPages <= maxPages: reverse order [numPages, ..., 1].
 * - If numPages > maxPages: last few pages first, then remaining pages down to 1,
 *   capped at maxPages unique pages.
 */
export function buildPdfScanOrder(numPages: number, maxPages = MAX_PDF_PAGES): number[] {
  if (!Number.isFinite(numPages) || numPages <= 0 || maxPages <= 0) return [];
  const total = Math.floor(numPages);
  const cap = Math.floor(maxPages);
  if (total <= cap) {
    const out: number[] = [];
    for (let p = total; p >= 1; p--) out.push(p);
    return out;
  }
  const tailCount = Math.min(5, cap);
  const headCount = cap - tailCount;
  const out: number[] = [];
  for (let p = total; p > total - tailCount; p--) out.push(p);
  for (let p = Math.min(headCount, total - tailCount); p >= 1; p--) out.push(p);
  return out;
}

export function classifyPdfError(err: unknown): PdfQrErrorCode {
  if (err && typeof err === "object") {
    const name = "name" in err && typeof err.name === "string" ? err.name : "";
    const msg = "message" in err && typeof err.message === "string" ? err.message : "";
    if (name === "PasswordException" || /password|encrypted/i.test(msg)) {
      return "password_protected";
    }
  }
  return "invalid_pdf";
}

/**
 * Scans PDF pages in reverse order using the provided page decoder.
 * Returns immediately on the first valid CNMC QRE QR code; skips non-CNMC QRs
 * (such as retailer app links) and reports them only if no CNMC QR exists in the PDF.
 */
export async function scanPdfPagesForCnmcQr(
  numPages: number,
  decodePage: (pageNumber: number) => Promise<string[]>,
  opts: {
    maxPages?: number;
    onProgress?: (pageNumber: number, totalPages: number) => void;
  } = {},
): Promise<PdfQrScanResult> {
  const order = buildPdfScanOrder(numPages, opts.maxPages ?? MAX_PDF_PAGES);
  let firstNonCnmc: string | undefined;

  for (const pageNumber of order) {
    opts.onProgress?.(pageNumber, numPages);
    const candidates = await decodePage(pageNumber);
    for (const raw of candidates) {
      const trimmed = raw.trim();
      if (!trimmed) continue;
      if (parseCnmcQrUrl(trimmed).ok) {
        return { ok: true, raw: trimmed, page: pageNumber };
      }
      if (firstNonCnmc === undefined) firstNonCnmc = trimmed;
    }
  }

  return firstNonCnmc !== undefined
    ? { ok: false, error: "no_qr_found", nonCnmcRaw: firstNonCnmc }
    : { ok: false, error: "no_qr_found" };
}

export function formatPdfScanProgress(
  locale: Locale,
  pageNumber?: number,
  totalPages?: number,
): string {
  const es = locale === "es";
  if (pageNumber !== undefined && totalPages !== undefined && totalPages > 0) {
    return es
      ? `Buscando QR en el PDF (pág. ${pageNumber} de ${totalPages})…`
      : `Searching PDF for QR (page ${pageNumber} of ${totalPages})…`;
  }
  return es ? "Buscando QR en el PDF…" : "Searching PDF for QR…";
}

export function formatPdfQrError(code: PdfQrErrorCode, locale: Locale): string {
  const es = locale === "es";
  switch (code) {
    case "password_protected":
      return es
        ? "Este PDF está protegido con contraseña y no se puede leer aquí. Sube una captura del QR o pega el enlace."
        : "This PDF is password-protected and cannot be read here. Upload a screenshot of the QR or paste the link.";
    case "invalid_pdf":
      return es
        ? "No se pudo abrir este PDF. Comprueba que el archivo no esté dañado o sube una captura del QR."
        : "Could not open this PDF. Check that the file is not corrupted or upload a screenshot of the QR.";
    case "no_qr_found":
      return es
        ? "No se encontró ningún código QR de la CNMC en este PDF. Sube una captura recortada del QR o pega el enlace."
        : "No CNMC QR code was found in this PDF. Upload a cropped screenshot of the QR or paste the link.";
  }
}
