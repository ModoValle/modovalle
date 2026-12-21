/**
 * Cached Spanish translation lookup for free-text fields from ModoValle/data.
 *
 * ModoValle/data stays 100% English. For ES pages (/tarifas/...), free-text
 * notes are looked up by a deterministic 16-char SHA-256 hash in
 * src/i18n/tariff-notes.es.json, falling back safely to the source text if a
 * new string has not been translated yet.
 */
import { createHash } from "node:crypto";

import tariffNotesEs from "../i18n/tariff-notes.es.json" with { type: "json" };
import type { Locale } from "./i18n.js";

const notesMap: Record<string, string> = tariffNotesEs;

export function normaliseNoteText(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

export function hashNoteText(text: string): string {
  return createHash("sha256").update(normaliseNoteText(text)).digest("hex").slice(0, 16);
}

export function translateNote(text: string, locale: Locale): string {
  const norm = normaliseNoteText(text);
  if (!norm || locale === "en") return norm;
  const hit = notesMap[hashNoteText(norm)];
  return typeof hit === "string" && hit.trim() !== "" ? hit : norm;
}

type Rec = Record<string, unknown>;

function obj(v: unknown): Rec | null {
  return typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Rec) : null;
}

/**
 * Extracts every unique translatable free-text string rendered on tariff pages
 * from a bundle's electricity and gas tariff records.
 */
export function extractTranslatableStrings(records: readonly Rec[]): Map<string, string> {
  const out = new Map<string, string>();
  const add = (val: unknown) => {
    if (typeof val !== "string") return;
    const norm = normaliseNoteText(val);
    if (!norm || norm.toLowerCase() === "not published") return;
    const h = hashNoteText(norm);
    if (!out.has(h)) out.set(h, norm);
  };

  for (const t of records) {
    add(t.conditions);
    add(t.unusual_reason);
    const indexed = obj(t.indexed);
    if (indexed) add(indexed.formula_text);
    const intro = obj(t.intro_offer);
    if (intro) add(intro.conditions);
    const bundle = obj(t.bundle);
    if (bundle) add(bundle.price_note);
    const sc = obj(t.surplus_compensation);
    if (sc) {
      add(sc.conditions);
      const vb = obj(sc.virtual_battery);
      if (vb) {
        add(vb.conditions);
        add(vb.expiry);
        const vbCost = obj(vb.cost);
        if (vbCost) add(vbCost.text);
      }
    }
    if (Array.isArray(t.fees)) {
      for (const item of t.fees) {
        const f = obj(item);
        if (!f) continue;
        add(f.name);
        add(f.condition);
      }
    }
    if (Array.isArray(t.extras)) {
      for (const item of t.extras) {
        const ex = obj(item);
        if (!ex) continue;
        add(ex.name);
        add(ex.condition);
        const exCost = obj(ex.cost);
        if (exCost) add(exCost.text);
      }
    }
    if (Array.isArray(t.price_notes)) {
      for (const item of t.price_notes) {
        const pn = obj(item);
        if (pn) add(pn.text);
      }
    }
  }
  return out;
}

export function findUntranslatedStrings(records: readonly Rec[]): { hash: string; text: string }[] {
  const all = extractTranslatableStrings(records);
  const missing: { hash: string; text: string }[] = [];
  for (const [hash, text] of all) {
    if (!notesMap[hash] || notesMap[hash].trim() === "") {
      missing.push({ hash, text });
    }
  }
  return missing;
}
