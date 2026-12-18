/** Helpers for the tariff bundle field (bundle.kind), shared by the cost estimators. */
type Rec = Record<string, unknown>;

export const DUAL_BUNDLE_KIND = "electricity_gas";

export const DUAL_BUNDLE_WARNING =
  "Dual electricity+gas bundle: requires contracting both supplies with the same retailer.";

/** The stored bundle object of a tariff record, or null. */
export function bundleOf(record: Rec): Rec | null {
  const b = record.bundle;
  return typeof b === "object" && b !== null && !Array.isArray(b) ? (b as Rec) : null;
}

/** true when the tariff is a dual electricity+gas bundle variant. */
export function isDualBundle(bundle: unknown): boolean {
  return typeof bundle === "object" && bundle !== null && (bundle as Rec).kind === DUAL_BUNDLE_KIND;
}

/** bundle.price_note when it is a non-empty string, else null. */
export function bundlePriceNote(bundle: unknown): string | null {
  if (typeof bundle !== "object" || bundle === null) return null;
  const note = (bundle as Rec).price_note;
  return typeof note === "string" && note.trim() !== "" ? note : null;
}
