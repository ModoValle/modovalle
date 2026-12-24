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
import { PDF_RENDER_SCALES, buildScaleAttempts, decodeWithScaleFallback } from "./qr-pdf-scale.js";
import {
  MAX_PDF_PAGES,
  classifyPdfError,
  scanPdfPagesForCnmcQr,
  type PdfQrScanResult,
} from "./qr-pdf-scan.js";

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
  const scaled = document.createElement("canvas");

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
          const cap = MAX_CANVAS_DIM / maxSide;
          const scales = PDF_RENDER_SCALES.map((s) => Math.min(s, cap));
          const isCnmc = (raw: string) => parseCnmcQrUrl(raw).ok;
          let baseRendered = false;

          const renderInto = async (target: HTMLCanvasElement, scale: number) => {
            const viewport = page.getViewport({ scale });
            target.width = Math.max(1, Math.round(viewport.width));
            target.height = Math.max(1, Math.round(viewport.height));
            const ctx = target.getContext("2d", { willReadFrequently: true });
            if (!ctx) return false;
            ctx.fillStyle = "#ffffff";
            ctx.fillRect(0, 0, target.width, target.height);
            await page.render({ canvas: target, canvasContext: ctx, viewport }).promise;
            return true;
          };

          return await decodeWithScaleFallback(async ({ scale, kind }) => {
            if (kind === "render") {
              if (!(await renderInto(canvas, scale))) return [];
              if (scale === scales[0]) baseRendered = true;
              return decodeAllQrsFromCanvas(canvas, isCnmc);
            }
            if (!baseRendered || scale >= (scales[0] ?? scale)) return [];
            const ratio = scale / (scales[0] ?? 1);
            scaled.width = Math.max(1, Math.round(canvas.width * ratio));
            scaled.height = Math.max(1, Math.round(canvas.height * ratio));
            const ctx = scaled.getContext("2d", { willReadFrequently: true });
            if (!ctx) return [];
            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = "high";
            ctx.fillStyle = "#ffffff";
            ctx.fillRect(0, 0, scaled.width, scaled.height);
            ctx.drawImage(canvas, 0, 0, scaled.width, scaled.height);
            return decodeAllQrsFromCanvas(scaled, isCnmc);
          }, buildScaleAttempts(scales));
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
    scaled.width = 0;
    scaled.height = 0;
    if (task) {
      await Promise.resolve(task.destroy()).catch(() => undefined);
    }
  }
}
