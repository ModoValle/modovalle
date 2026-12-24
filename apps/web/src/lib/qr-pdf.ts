/**
 * Browser-only PDF bill QR scanner, dynamically imported only when the user selects
 * a PDF file so pdfjs-dist never enters the initial comparator bundle.
 *
 * Uses a local Vite-bundled pdfjs worker (?url) — zero uploads, zero external CDNs.
 */
import { GlobalWorkerOptions, getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import pdfWorkerUrl from "pdfjs-dist/legacy/build/pdf.worker.min.mjs?url";
import { parseCnmcQrUrl } from "./cnmc-qr.js";
import { decodeAllQrsFromCanvas } from "./qr-decode.js";
import {
  MAX_PDF_PAGES,
  classifyPdfError,
  scanPdfPagesForCnmcQr,
  type PdfQrScanResult,
} from "./qr-pdf-scan.js";

const TARGET_RENDER_SCALE = 3.0;
const MAX_CANVAS_DIM = 3000;

GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export async function decodeCnmcQrFromPdfFile(
  file: File,
  onProgress?: (pageNumber: number, totalPages: number) => void,
): Promise<PdfQrScanResult> {
  let bytes: ArrayBuffer;
  try {
    bytes = await file.arrayBuffer();
  } catch (err: unknown) {
    return { ok: false, error: classifyPdfError(err) };
  }

  let task: ReturnType<typeof getDocument> | null = null;
  const canvas = document.createElement("canvas");

  try {
    task = getDocument({ data: new Uint8Array(bytes) });
    const doc = await task.promise;

    return await scanPdfPagesForCnmcQr(
      doc.numPages,
      async (pageNumber) => {
        const page = await doc.getPage(pageNumber);
        try {
          const base = page.getViewport({ scale: 1 });
          const maxSide = Math.max(base.width, base.height, 1);
          const scale = Math.min(TARGET_RENDER_SCALE, MAX_CANVAS_DIM / maxSide);
          const viewport = page.getViewport({ scale });
          canvas.width = Math.max(1, Math.round(viewport.width));
          canvas.height = Math.max(1, Math.round(viewport.height));
          const ctx = canvas.getContext("2d", { willReadFrequently: true });
          if (!ctx) return [];
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          await page.render({ canvas, canvasContext: ctx, viewport }).promise;
          return await decodeAllQrsFromCanvas(canvas, (raw) => parseCnmcQrUrl(raw).ok);
        } finally {
          page.cleanup();
        }
      },
      { maxPages: MAX_PDF_PAGES, ...(onProgress ? { onProgress } : {}) },
    );
  } catch (err: unknown) {
    return { ok: false, error: classifyPdfError(err) };
  } finally {
    canvas.width = 0;
    canvas.height = 0;
    if (task) {
      await Promise.resolve(task.destroy()).catch(() => undefined);
    }
  }
}
