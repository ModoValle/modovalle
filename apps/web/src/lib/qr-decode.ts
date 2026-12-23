/**
 * Browser-only QR code decoder, dynamically imported only when the user triggers
 * camera scanning or image upload so the initial comparator bundle stays small.
 *
 * Prefers native BarcodeDetector when available and falls back to jsQR.
 */
import jsQRImport from "jsqr";

interface JsQrResult {
  data: string;
}
type JsQrFn = (
  data: Uint8ClampedArray,
  width: number,
  height: number,
  options?: { inversionAttempts?: "dontInvert" | "onlyInvert" | "attemptBoth" | "invertFirst" },
) => JsQrResult | null;

const runJsQr: JsQrFn =
  typeof jsQRImport === "function"
    ? jsQRImport
    : (jsQRImport as unknown as { default: JsQrFn }).default;

interface BarcodeDetectorLike {
  detect(source: ImageBitmapSource): Promise<{ rawValue?: string }[]>;
}

interface BarcodeDetectorCtor {
  new (options?: { formats?: string[] }): BarcodeDetectorLike;
}

function getNativeDetector(): BarcodeDetectorLike | null {
  const ctor = (globalThis as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector;
  if (typeof ctor !== "function") return null;
  try {
    return new ctor({ formats: ["qr_code"] });
  } catch {
    return null;
  }
}

const nativeDetector = getNativeDetector();

export async function decodeQrFromImageData(imageData: ImageData): Promise<string | null> {
  if (nativeDetector) {
    try {
      const hits = await nativeDetector.detect(imageData);
      const val = hits.find(
        (h) => typeof h.rawValue === "string" && h.rawValue.trim() !== "",
      )?.rawValue;
      if (val) return val;
    } catch {
      // Fall through to jsQR.
    }
  }
  const hit = runJsQr(imageData.data, imageData.width, imageData.height, {
    inversionAttempts: "attemptBoth",
  });
  return hit?.data ?? null;
}

export async function decodeQrFromVideo(
  video: HTMLVideoElement,
  canvas: HTMLCanvasElement,
): Promise<string | null> {
  const w = video.videoWidth;
  const h = video.videoHeight;
  if (w === 0 || h === 0) return null;

  if (nativeDetector) {
    try {
      const hits = await nativeDetector.detect(video);
      const val = hits.find(
        (h) => typeof h.rawValue === "string" && h.rawValue.trim() !== "",
      )?.rawValue;
      if (val) return val;
    } catch {
      // Fall through to canvas + jsQR.
    }
  }

  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(video, 0, 0, w, h);
  const imageData = ctx.getImageData(0, 0, w, h);
  const hit = runJsQr(imageData.data, w, h, { inversionAttempts: "attemptBoth" });
  return hit?.data ?? null;
}

export async function decodeQrFromFile(file: File): Promise<string | null> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("image_load_failed"));
      el.src = url;
    });

    if (nativeDetector) {
      try {
        const hits = await nativeDetector.detect(img);
        const val = hits.find(
          (h) => typeof h.rawValue === "string" && h.rawValue.trim() !== "",
        )?.rawValue;
        if (val) return val;
      } catch {
        // Fall through to canvas + jsQR.
      }
    }

    // Scale down huge photos to keep decoding fast while preserving QR detail.
    const maxDim = 1600;
    const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight, 1));
    const w = Math.max(1, Math.round(img.naturalWidth * scale));
    const h = Math.max(1, Math.round(img.naturalHeight * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, w, h);
    const imageData = ctx.getImageData(0, 0, w, h);
    const hit = runJsQr(imageData.data, w, h, { inversionAttempts: "attemptBoth" });
    return hit?.data ?? null;
  } finally {
    URL.revokeObjectURL(url);
  }
}
