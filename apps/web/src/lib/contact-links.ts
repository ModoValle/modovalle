/** Retailer contact email and X profile helpers for catalog pages. */
import { escapeHtml } from "./html.js";
import type { Locale } from "./i18n.js";

type Rec = Record<string, unknown>;

export interface RetailerContact {
  email: string | null;
  xHandle: string | null;
}

const HANDLE_RE = /^[A-Za-z0-9_]{1,15}$/;
const EMAIL_RE = /^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+$/;

/**
 * Normalizes "@handle", "handle", or an x.com / twitter.com profile URL to a bare
 * handle (without "@"). Returns null for anything that is not a valid X handle.
 */
export function normalizeXHandle(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  let v = raw.trim();
  if (!v) return null;
  const url =
    /^(?:https?:\/\/)?(?:www\.|mobile\.)?(?:x|twitter)\.com\/([^/?#]+)\/?(?:[?#].*)?$/i.exec(v);
  if (url) v = url[1] ?? "";
  else if (/[/:.]/.test(v)) return null;
  if (v.startsWith("@")) v = v.slice(1);
  return HANDLE_RE.test(v) ? v : null;
}

export function normalizeEmail(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const v = raw.trim();
  return EMAIL_RE.test(v) ? v : null;
}

function asRec(v: unknown): Rec | null {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Rec) : null;
}

function fieldsOf(rec: Rec | null): RetailerContact {
  return {
    email: normalizeEmail(asRec(rec?.contact)?.email),
    xHandle: normalizeXHandle(asRec(rec?.social)?.x),
  };
}

/**
 * Resolves contact fields for a retailer, preferring a matching sub-brand entry
 * (retailer.brands[].name === brand) per field and falling back to the retailer.
 */
export function resolveRetailerContact(
  retailer: Rec | null | undefined,
  brand?: string | null,
): RetailerContact {
  const base = fieldsOf(retailer ?? null);
  if (!brand || !retailer || !Array.isArray(retailer.brands)) return base;
  const key = brand.trim().toLowerCase();
  const match = retailer.brands
    .map(asRec)
    .find((b) => typeof b?.name === "string" && b.name.trim().toLowerCase() === key);
  if (!match) return base;
  const own = fieldsOf(match);
  return { email: own.email ?? base.email, xHandle: own.xHandle ?? base.xHandle };
}

export function xProfileUrl(handle: string): string {
  return `https://x.com/${handle}`;
}

/** Inline contact links ("Email: a@b · X: @h"); empty string when nothing is known. */
export function renderContactLinks(c: RetailerContact, locale: Locale): string {
  const parts: string[] = [];
  if (c.email) {
    const e = escapeHtml(c.email);
    parts.push(`${locale === "es" ? "Correo" : "Email"}: <a href="mailto:${e}">${e}</a>`);
  }
  if (c.xHandle) {
    const h = escapeHtml(c.xHandle);
    parts.push(
      `X: <a href="${xProfileUrl(h)}" target="_blank" rel="noopener noreferrer">@${h}</a>`,
    );
  }
  return parts.join(" · ");
}

/** schema.org Organization fields (email, sameAs) to merge; empty when absent. */
export function contactJsonLd(c: RetailerContact): Rec {
  return {
    ...(c.email ? { email: c.email } : {}),
    ...(c.xHandle ? { sameAs: [xProfileUrl(c.xHandle)] } : {}),
  };
}
