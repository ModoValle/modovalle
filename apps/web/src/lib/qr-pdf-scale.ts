/**
 * Multi-scale PDF QR scan strategy (pure, no DOM or pdfjs dependency).
 *
 * jsQR is sensitive to the pixel size of QR modules, so a QR that fails to decode
 * at one render scale often decodes at another. Each page is rendered once at the
 * highest scale; cheaper canvas downscales are tried first, and native pdf.js
 * re-renders at fallback scales are used when downscaling still finds no CNMC QR.
 */
import { parseCnmcQrUrl } from "./cnmc-qr.js";

export const PDF_RENDER_SCALES: readonly number[] = [3, 2.5, 2, 1.5];

export interface ScaleAttempt {
  scale: number;
  /** "render" = native pdf.js render at this scale; "downscale" = downscaled from the base render. */
  kind: "render" | "downscale";
}

/** Ordered attempts: base render, downscales from it, then native re-renders. */
export function buildScaleAttempts(scales: readonly number[] = PDF_RENDER_SCALES): ScaleAttempt[] {
  const [base, ...rest] = scales;
  if (base === undefined) return [];
  return [
    { scale: base, kind: "render" },
    ...rest.map((scale): ScaleAttempt => ({ scale, kind: "downscale" })),
    ...rest.map((scale): ScaleAttempt => ({ scale, kind: "render" })),
  ];
}

export function hasCnmcQr(candidates: readonly string[]): boolean {
  return candidates.some((raw) => parseCnmcQrUrl(raw.trim()).ok);
}

/**
 * Runs scale attempts in order until one yields a valid CNMC QRE payload.
 * Returns the union of all decoded payloads (deduplicated) so non-CNMC QRs are
 * still reported when no CNMC QR exists.
 */
export async function decodeWithScaleFallback(
  attempt: (a: ScaleAttempt) => Promise<string[]>,
  attempts: readonly ScaleAttempt[] = buildScaleAttempts(),
): Promise<string[]> {
  const found: string[] = [];
  const seen = new Set<string>();
  for (const a of attempts) {
    const hits = await attempt(a);
    for (const raw of hits) {
      const t = raw.trim();
      if (t && !seen.has(t)) {
        seen.add(t);
        found.push(t);
      }
    }
    if (hasCnmcQr(hits)) break;
  }
  return found;
}
