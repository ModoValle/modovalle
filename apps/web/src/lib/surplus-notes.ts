/**
 * Localizes the calculator's surplus_note (English sentences) for comparator cards.
 */
import type { Locale } from "./i18n.js";

const ES: Record<string, string> = {
  "Includes optional free solar add-on.":
    "Incluye el servicio opcional gratuito de compensación de excedentes.",
  "Surplus price applied before taxes (tax wording not stated by retailer).":
    "Excedentes aplicados antes de impuestos (la comercializadora no especifica fiscalidad).",
  "Surplus credit capped at the energy term.":
    "La compensación se limita al importe del término de energía.",
  "Surplus compensation not published; no credit applied.":
    "La compensación de excedentes no está publicada; no se descuenta nada.",
  "Surplus compensation needs a paid optional add-on; no credit applied.":
    "La compensación de excedentes requiere un servicio opcional de pago; no se descuenta nada.",
  "Surplus compensation is an optional add-on with unpublished cost; no credit applied.":
    "La compensación de excedentes es un servicio opcional con coste no publicado; no se descuenta nada.",
  "No surplus compensation; no credit applied.":
    "Esta tarifa no compensa excedentes; no se descuenta nada.",
  "Indexed surplus compensation not estimated; no credit applied.":
    "La compensación de excedentes es indexada y no se estima; no se descuenta nada.",
  "Surplus compensation price not published; no credit applied.":
    "El precio de la compensación de excedentes no está publicado; no se descuenta nada.",
  "Surplus price tax basis not stated as ex-tax; no credit applied.":
    "No consta si el precio de los excedentes incluye impuestos; no se descuenta nada.",
};

const CAP_RE = /^Published compensation cap is '(.+?)'; credit capped at the energy term\./;

/** Spanish text for each sentence of a surplus note; English is returned as is. */
export function localizeSurplusNote(note: string, locale: Locale): string {
  if (locale !== "es") return note;
  const out: string[] = [];
  let rest = note.trim();
  while (rest) {
    const known = Object.keys(ES).find((k) => rest.startsWith(k));
    if (known) {
      out.push(ES[known] ?? "");
      rest = rest.slice(known.length).trim();
      continue;
    }
    const cap = CAP_RE.exec(rest);
    if (cap) {
      out.push(
        `La tarifa publica un límite de compensación («${cap[1] ?? ""}»); se aplica hasta el término de energía.`,
      );
      rest = rest.slice(cap[0].length).trim();
      continue;
    }
    out.push("Revisa las condiciones de compensación de excedentes de la tarifa.");
    break;
  }
  return out.join(" ");
}
