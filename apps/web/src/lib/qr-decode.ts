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

export async function decodeQrFromCanvas(canvas: HTMLCanvasElement): Promise<string | null> {
  const w = canvas.width;
  const h = canvas.height;
  if (w === 0 || h === 0) return null;
  if (nativeDetector) {
    try {
      const hits = await nativeDetector.detect(canvas);
      const val = hits.find(
        (x) => typeof x.rawValue === "string" && x.rawValue.trim() !== "",
      )?.rawValue;
      if (val) return val;
    } catch {
      // Fall through to jsQR.
    }
  }
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  const imageData = ctx.getImageData(0, 0, w, h);
  const hit = runJsQr(imageData.data, w, h, { inversionAttempts: "attemptBoth" });
  return hit?.data ?? null;
}

/**
 * Extracts all QR payloads found on a rendered canvas. Uses native BarcodeDetector
 * (which can return multiple codes per page) plus jsQR full-page and overlapping
 * quadrant passes so small (~2-3 cm) or secondary CNMC QRs are not missed.
 */
export async function decodeAllQrsFromCanvas(
  canvas: HTMLCanvasElement,
  stopIf?: (raw: string) => boolean,
): Promise<string[]> {
  const found: string[] = [];
  const seen = new Set<string>();
  const add = (raw: string | null | undefined): boolean => {
    if (!raw) return false;
    const trimmed = raw.trim();
    if (!trimmed || seen.has(trimmed)) return false;
    seen.add(trimmed);
    found.push(trimmed);
    return stopIf ? stopIf(trimmed) : false;
  };

  const w = canvas.width;
  const h = canvas.height;
  if (w === 0 || h === 0) return found;

  if (nativeDetector) {
    try {
      const hits = await nativeDetector.detect(canvas);
      for (const hit of hits) {
        if (add(hit.rawValue)) return found;
      }
    } catch {
      // Fall through to jsQR.
    }
  }

  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return found;

  const full = ctx.getImageData(0, 0, w, h);
  const fullHit = runJsQr(full.data, w, h, { inversionAttempts: "attemptBoth" });
  if (add(fullHit?.data)) return found;

  // Overlapping quadrants + bottom half catch small QRs or pages with a second QR.
  const hw = Math.ceil(w * 0.55);
  const hh = Math.ceil(h * 0.55);
  const rx = Math.max(0, w - hw);
  const by = Math.max(0, h - hh);
  const regions: [number, number, number, number][] = [
    [0, by, w, hh], // bottom half (common CNMC QR placement)
    [0, by, hw, hh], // bottom-left
    [rx, by, hw, hh], // bottom-right
    [0, 0, hw, hh], // top-left
    [rx, 0, hw, hh], // top-right
  ];
  for (const [x, y, rw, rh] of regions) {
    if (rw <= 0 || rh <= 0) continue;
    const regionData = ctx.getImageData(x, y, rw, rh);
    const hit = runJsQr(regionData.data, rw, rh, { inversionAttempts: "attemptBoth" });
    if (add(hit?.data)) return found;
  }

  return found;
}
