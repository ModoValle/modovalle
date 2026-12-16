// Removes research-process wording from tariff notes so that the published data only
// describes what the retailer's website states. Published facts inside a process sentence
// are kept by rewriting the sentence; sentences that only describe how the data was
// collected are dropped.

type Rule = [RegExp, string];

/** Whole sentences (or " | " separated parts) that only describe the research process. */
const DROP: RegExp[] = [
  /^Read with a browser\b[^.]*\.?$/i,
  /^Confirmed read with a browser\b[^.]*\.?$/i,
  /^Prices (need|Needs) a browser visit\b.*$/i,
  /^Needs a browser visit\b.*$/i,
  /^Not read\b.*$/i,
  /^No retry\.?$/i,
  /^not retried\.?$/i,
  /^URL omitted because\b.*$/i,
  /^URLs omitted\b.*$/i,
  /^Links from the homepage to \/content\/ paths were not followed because robots\.txt disallows them\.?.*$/i,
  /^Source: read with a browser\b.*$/i,
  /^read from copy fetched\b.*$/i,
  /^later request returned \d{3}\.?$/i,
  /^Values taken from the page copy\b.*$/i,
  /^a later request\b.*$/i,
  /^earlier plain HTTP returned\b.*$/i,
  /^Prices read from this subpage with plain HTTP\.?$/i,
  /^General conditions PDF is disallowed by robots\.txt and was not used\.?$/i,
  /^The general conditions PDF could not be read as text\b.*$/i,
  /^promociones\.electricadecadiz\.es could not be read\b.*$/i,
  /^.*could not be read \(TLS error.*$/i,
  /^.*returned HTTP \d{3}.*$/i,
  /^.*return HTTP \d{3}\.?$/i,
  /^.*returns HTTP \d{3}\.?$/i,
  /^Prices stay not[_ ]published\.?$/i,
  /^Energy not published\.?$/i,
  /^Solar and Coche Eléctrico segments not opened\.?$/i,
  /^Source: read with a browser\b.*$/i,
  /^its page was not read\.?$/i,
  /^.*\bnot read\b.*$/i,
];

/** Rewrites that keep the published facts and drop the process wording. */
const REWRITE: Rule[] = [
  // Research wording -> what the page shows.
  [/\s*\(data-neto in the page HTML\)/g, ""],
  [/are not in the static HTML/g, "are not shown on the page"],
  [/not in the static HTML/g, "not shown on the page"],
  [/not shown in the static HTML/g, "not shown on the page"],
  [/in the static HTML/g, "on the page"],
  [/in the static text read/g, "on the page"],
  [/in the static text/g, "on the page"],
  [/in the static page/g, "on the page"],
  [/on the static page/g, "on the page"],
  [/The page HTML also contains/g, "The page also contains"],
  [/^Browser page /g, "Page "],
  [/^Browser shows /g, "The page shows "],
  [/^Browser: /g, ""],
  [/\bstatic text\b/g, "page text"],
  [/\bstatic page\b/g, "page"],
  // Column names used as prose.
  [
    /; fixed_fee not_published and the figure kept here/g,
    "; the billing period of the fee is not published, so the fee is not stored as a fee",
  ],
  [
    /; fixed_fee left not_published because it is not a single value/g,
    "; the fee is not a single value, so it is not stored as a fee",
  ],
  [
    /fee depends on membership, so fixed_fee is not_published/g,
    "fee depends on membership, so no single fee is published",
  ],
  [
    /; kept in notes as published, power_price_p2 not_published/g,
    "; kept here as published, and the P2 power price is not published",
  ],
  [/taxes_included set per the footnote/g, "the tax basis follows the footnote"],
  [/taxes_included not_published/g, "whether taxes are included is not published"],
  [/\bsells_gas=(true|false):\s*/g, ""],
  [/\bnot_published\b/g, "not published"],
  // Other process wording.
  [/\(margin recorded as 0\)/g, "(margin 0)"],
  [/, recorded as the daily fee/g, ", which is the daily fee"],
  [/; recorded as EUR\/kW\/day/g, ""],
  [/recorded as EUR\/kW\/day\.?/g, ""],
  [/, recorded as P1, P2, P3/g, ", stored as P1, P2, P3"],
  [/recorded as power/g, "stored as power"],
  [/Punta-Llano recorded as P1, Valle as P2/g, "Punta-Llano stored as P1, Valle as P2"],
  [/recorded the pair/g, "stored the pair"],
  [/the default prices are recorded/g, "the default prices are stored"],
  [/'Precio sin impuestos' recorded;/g, "'Precio sin impuestos' is the stored value;"],
  [/the figures without taxes are recorded:/g, "the stored figures are the ones without taxes:"],
  [/The values without taxes are recorded\./g, "The stored values are the ones without taxes."],
  [/is earlier than the reading date/g, "is earlier than the date the page was checked"],
  [
    /No household gas offer found on the pages read\./g,
    "No household gas offer found on the pages.",
  ],
  [
    /No household gas supply mentioned on the pages read\./g,
    "No household gas supply mentioned on the pages.",
  ],
  [/on the pages read\b/g, "on the pages"],
  // Research dates and read-method mentions inside otherwise useful sentences.
  [/\s*\(read \d{4}-\d{2}-\d{2} \d{2}:\d{2} CET\)/g, ""],
  [/\s*\(read with a browser \d{4}-\d{2}-\d{2}\)/g, ""],
  [/^Prices read on the home page,/g, "Prices are on the home page,"],
  [/^Monthly fee value read on the/g, "Monthly fee value shown on the"],
  [/^Period prices from the home page/g, "Period prices are on the home page"],
  [
    /^Read with a browser \d{4}-\d{2}-\d{2} \d{2}:\d{2} on https:\/\/cye-energia\.com\/tarifa-electricidad-20td\/, which shows 'Modalidad indexada'; /g,
    "",
  ],
  [/; the page read with the browser is the 2\.0TD page, which shows 'Modalidad indexada'/g, ""],
  [
    /^Tariff page re-read once on \d{4}-\d{2}-\d{2} \d{2}:\d{2} CET \(robots\.txt allows it\): still /g,
    "Tariff page still shows ",
  ],
  [
    /^Browser visits on \d{4}-\d{2}-\d{2} \d{2}:\d{2} \(tariffs index\) and \d{2}:\d{2} \(household calculator\) showed no prices for this tariff; /g,
    "No prices shown for this tariff; ",
  ],
  [
    /^Browser visits on \d{4}-\d{2}-\d{2} \d{2}:\d{2} of the tarifas-ciudadanas and tarifa-variable pages showed only 'Tarifa Variable'; prices of this tariff not published\.?$/g,
    "The tarifas-ciudadanas and tarifa-variable pages show only 'Tarifa Variable'; prices of this tariff are not published.",
  ],
  [
    /^Browser visits on \d{4}-\d{2}-\d{2} \d{2}:\d{2} \(tariffs index\) and \d{2}:\d{2} \(household calculator\) showed no prices for this tariff;?$/g,
    "No prices shown for this tariff.",
  ],
  [
    /^Browser visits on \d{4}-\d{2}-\d{2} \d{2}:\d{2} of the tarifas-ciudadanas and tarifa-variable pages showed only 'Tarifa Variable';?$/g,
    "The tarifas-ciudadanas and tarifa-variable pages show only 'Tarifa Variable'.",
  ],
  [/^Read with a browser \d{4}-\d{2}-\d{2} \d{2}:\d{2} on both \S+ and \S+: same figures\.?$/g, ""],
  [
    /^Prices read with a browser \d{4}-\d{2}-\d{2} \d{2}:\d{2} from the 'Ver precios' modal, 'Ver precios con impuestos' switch off \(without taxes\)\.?$/g,
    "Prices are shown in the 'Ver precios' modal, with the 'Ver precios con impuestos' switch off (without taxes).",
  ],
  [
    /^No separate conditions page for Pulso was read, so permanence is not published\.?$/g,
    "Permanence is not published.",
  ],
  [
    /^fixed_fee left not published because it is not a single value\.?$/g,
    "The fee is not a single value, so it is not stored as a fee.",
  ],
  [
    /^fixed_fee not published and the figure kept here\.?$/g,
    "The billing period of the fee is not published, so the fee is not stored as a fee.",
  ],
  [
    /kept in notes as published, power_price_p2 not published/g,
    "kept here as published, and the P2 power price is not published",
  ],
  [/values not in static HTML/g, "values not shown on the page"],
  [/listed without values in static HTML/g, "listed without values on the page"],
  [
    /Average prices are loaded by JavaScript and shown as 0 €\/kWh on the page\./g,
    "The page shows the average prices as 0 €/kWh.",
  ],
  [/\s*;?\s*2\.0TD indexed detail page not read in this batch\.?/g, ""],
  [
    /Read with a browser \d{4}-\d{2}-\d{2} \d{2}:\d{2}: no electricity prices published\.?/g,
    "No electricity prices are published for this pack.",
  ],
  [/value not identified in the page text read/g, "value not identified in the page text"],
  [
    /, so the Visalia household tariffs are recorded here too/g,
    ", so the Visalia household tariffs are listed for this retailer too",
  ],
  [/the same tariffs are recorded for both/g, "the same tariffs are listed for both"],
  [/the base price 0,147000 is recorded/g, "the base price 0,147000 is stored"],
  [/, left untouched, so the default prices are stored/g, ", so the default prices are stored"],
  [/, so no pack row\.?/g, "."],
  [
    /is earlier than the date the page was checked/g,
    "had already passed when the page was checked",
  ],
  [/\bthe census website\b/g, "the website"],
  [
    /^(Listed on the household tariffs page \([^)]*\)), but its detail page \S+ returns HTTP \d{3}\.?$/,
    "$1.",
  ],
  [/\bDomain check:\s*/g, ""],
  [
    /The fee is not a single value, so it is not stored as a fee/g,
    "the fee is not a single value, so it is not stored as a fee",
  ],
  [
    /The billing period of the fee is not published, so the fee is not stored as a fee/g,
    "the billing period of the fee is not published, so the fee is not stored as a fee",
  ],
  [/\bCensus website\b/g, "Website"],
  // INER: the page does not say whether the default prices include a discount.
  [
    /Unclear whether default prices \(toggle 'Ver precios con impuestos y descuentos' off\) include discounts; to be checked/g,
    "The page does not state whether the default prices include a discount.",
  ],
];

/** Rewrites applied to the whole note before splitting, for phrases that span a ";" or contain parentheses. */
const WHOLE_TEXT: Rule[] = [
  [/\s*\(?not fetched again\)\.?\s*/g, " "],
  [/;\s*earlier plain HTTP returned HTTP \d{3} with no content\.?/g, "."],
  [
    /Read with a browser \d{4}-\d{2}-\d{2} \d{2}:\d{2} on https:\/\/cye-energia\.com\/tarifa-electricidad-20td\/, which shows 'Modalidad indexada'; /g,
    "",
  ],
  [/; the page read with the browser is the 2\.0TD page, which shows 'Modalidad indexada'/g, ""],
  [
    /The browser record does not state the tax basis of the displayed figures, and it differs from the earlier reading of the toggle default; taxes_included not_published\./g,
    "The page does not state clearly whether the displayed figures include taxes.",
  ],
  [
    /Read with a browser \d{4}-\d{2}-\d{2} \d{2}:\d{2}: no prices and no 'Potencia' tab; phone-only page\./g,
    "The page shows no prices and no 'Potencia' tab; prices are only given by phone.",
  ],
];

/** Splits a note into " | " chunks, each split into sentences, keeping quoted text together. */
function splitChunks(text: string): string[][] {
  return text.split(" | ").map((chunk) => {
    const parts: string[] = [];
    let current = "";
    let quote: string | null = null;
    for (let i = 0; i < chunk.length; i++) {
      const c = chunk[i]!;
      current += c;
      if (quote) {
        if (c === quote) quote = null;
        continue;
      }
      if (c === "'" || c === '"') {
        const prev = chunk[i - 1] ?? " ";
        if (!/[a-zà-ÿ]/i.test(prev)) quote = c;
        continue;
      }
      const next = chunk[i + 1] ?? "";
      // A sentence end is followed by a space, or by a capital letter when the space is missing.
      if ((c === "." || c === ";") && (/\s/.test(next) || /[A-Z]/.test(next))) {
        parts.push(current.trim());
        current = "";
      }
    }
    if (current.trim()) parts.push(current.trim());
    return parts;
  });
}

/** Cleans one note. Returns the text unchanged when no rule applies, or null when nothing remains. */
export function cleanNote(text: string | null): string | null {
  if (text === null) return null;
  // Whole-text rewrites, before splitting into sentences.
  let rewritten = text.replace(
    /Unclear whether default prices \(toggle 'Ver precios con impuestos y descuentos' off\) include discounts; to be checked/g,
    "The page does not state whether the default prices include a discount.",
  );
  for (const [re, to] of WHOLE_TEXT) rewritten = rewritten.replace(re, to);
  const chunks: string[] = [];
  let changed = rewritten !== text;
  for (const parts of splitChunks(rewritten)) {
    const kept: string[] = [];
    let droppedAfter = false;
    for (let part of parts) {
      const before = part;
      for (const [re, to] of REWRITE) part = part.replace(re, to);
      part = part.trim();
      if (part !== before) changed = true;
      if (!part) {
        droppedAfter = true;
        continue;
      }
      if (DROP.some((re) => re.test(part))) {
        changed = true;
        droppedAfter = true;
        continue;
      }
      // A ";" left dangling by a dropped sentence that followed it ends the sentence.
      if (droppedAfter && /;$/.test(kept[kept.length - 1] ?? "") && /^[A-Z]/.test(part)) {
        kept[kept.length - 1] = kept[kept.length - 1]!.replace(/;$/, ".");
      }
      droppedAfter = false;
      kept.push(part);
    }
    if (kept.length === 0) continue;
    if (droppedAfter && /;$/.test(kept[kept.length - 1]!)) {
      kept[kept.length - 1] = kept[kept.length - 1]!.replace(/;$/, ".");
    }
    // Drop a sentence repeated later in the same chunk once process sentences between them are gone.
    const unique = kept.filter(
      (p, i) => !kept.slice(i + 1).some((q) => q.replace(/[.;]$/, "") === p.replace(/[.;]$/, "")),
    );
    if (unique.length !== kept.length) changed = true;
    let out = "";
    for (const p of unique) {
      if (!out) out = p;
      else out += (/[.;:!?]$/.test(out) ? " " : ". ") + p;
    }
    chunks.push(out);
  }
  if (!changed) return text;
  if (chunks.length === 0) return null;
  return chunks.map(capitalizeSentences).join(" | ");
}

/** Uppercases the first letter of the text and of each sentence, ignoring text inside quotes. */
function capitalizeSentences(text: string): string {
  let out = "";
  let quote: string | null = null;
  let sentenceStart = true;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quote) {
      if (c === quote) quote = null;
      out += c;
      sentenceStart = false;
      continue;
    }
    if ((c === "'" || c === '"') && !/[\p{L}\p{N}]/u.test(text[i - 1] ?? " ")) {
      quote = c;
      out += c;
      sentenceStart = false;
      continue;
    }
    if (sentenceStart && /[a-z]/.test(c) && !/^(https?:|www\.)/.test(text.slice(i))) {
      out += c.toUpperCase();
      sentenceStart = false;
      continue;
    }
    out += c;
    // A dot inside a domain or abbreviation ("endesa.com", "0.15") is not a sentence end.
    if (/[.!?]/.test(c) && (i + 1 === text.length || /\s/.test(text[i + 1]!))) sentenceStart = true;
    else if (!/\s/.test(c)) sentenceStart = false;
  }
  return out;
}

/** True when an unusual reason says the power unit has no period, in any wording. */
export function isNoPeriodReason(reason: string): boolean {
  return /no (time )?(period|unit)|without a time period/i.test(reason) && /power|kw/i.test(reason);
}

/** Removes duplicate reasons (case-insensitive) and merges differently worded "no period" reasons. */
export function dedupeReasons(reason: string | null): string | null {
  if (reason === null) return null;
  const out: string[] = [];
  const seen = new Set<string>();
  let noPeriod = false;
  for (const raw of reason.split(";")) {
    const part = raw.trim();
    if (!part) continue;
    const key = part.toLowerCase().replace(/[.\s]+$/, "");
    if (isNoPeriodReason(part)) {
      if (noPeriod) continue;
      noPeriod = true;
    } else if (seen.has(key)) continue;
    seen.add(key);
    out.push(part);
  }
  return out.length ? out.join("; ") : null;
}
