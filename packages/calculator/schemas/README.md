# Modo Valle data schemas

JSON Schema (draft 2020-12) files for the `ModoValle/data` repository. They are **generated** from the Zod
schemas in `packages/calculator/src/schema/`, which are the single source of truth. Do not edit the JSON by hand:
change the Zod schema and run `pnpm gen:schemas`. A test fails when the committed files are out of date.

Some rules are Zod refinements that JSON Schema cannot express (marked "checked by Zod" below). Validate data
with the Zod schemas to get every check.

## Global rules

- **Unknown is `null`, never `0`.** Known prices are strictly positive.
- **Prices are stored exactly as published.** `taxes.prices_include_taxes` says how. `taxes.ex_tax` is copied when the
  published numbers are without taxes, or computed by the CSV converter when they include taxes, with `derived: true`
  and the `rates_version` of the versioned tax table.
- **"Desde"/"from" prices and price ranges are not prices** and never create a tariff.
- **Indexed tariffs are only flagged**: they are never computed or ranked.
- **One file per tariff**, named `tariffs/<retailer_id>/<tariff_id>.json`. History comes from the git history of the data repository,
  so there are no history entries inside the file.

## Retailer (`retailer.schema.json`)

Port of El Chispas's pass 1 draft. Required: `id`, `name`, `census_entries`, `sells_to_households`,
`unclear_reason`, `checked_at`, `segments`, `membership_required`, `service_area`, `accepting_new_customers`.

| Field                     | Meaning                                                                                                                  |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `id`                      | Stable slug of the commercial name.                                                                                      |
| `scope`                   | CNMC census scope codes, kept raw (see legend below).                                                                    |
| `census_entries[]`        | `{ code: "R2-…", status, registered_at, deregistered_at }`.                                                              |
| `sells_to_households`     | `yes`, `no`, `unclear`, `no_public_prices`; `null` only when `status` is `deregistered`.                                 |
| `unclear_reason`          | `website_down`, `no_website`, `launching`, `not_stated`; only when `unclear`, else `null`.                               |
| `segments`                | Unique items of `households`, `businesses`, `communities`; `[]` if unknown; `null` only when `status` is `deregistered`. |
| `membership_required`     | `{ required, fee, notes }` or `null`.                                                                                    |
| `service_area`            | Real area from the website; `null` = all of Spain or unknown, then fall back to `scope`.                                 |
| `accepting_new_customers` | `true`, `false` or `null`.                                                                                               |
| `sells_gas`               | Optional. Whether the retailer also sells gas: `true`, `false` or `null` (unknown).                                      |
| `checked_at`              | Top-level ISO date-time with offset; `null` only when `status` is `deregistered`.                                        |
| `evidence[]`              | `{ url?, checked_at?, note? }`; `url` is a URL or `null`; `checked_at`, when present, is an ISO date-time with offset.   |

Scope legend: N Nacional; P Peninsular; p lowercase P (taken as Peninsular); INT FR Intercambio con Francia;
INTER AND unknown (probably Intercambio con Andorra); SB Baleares; GC Gran Canaria; TG Tenerife;
FL Fuerteventura–Lanzarote; PA La Palma; HI El Hierro; CE Ceuta; ML Melilla; V, AR, AL, AN, CAT, CG, ME, T
unknown regional codes. Free text (e.g. `CAMPRODON LLANARS (GE)`) and malformed values (`GC: TG`, `SB: CE`…) are
kept raw.

## Tariff (`tariff.schema.json`)

One file per tariff: `tariffs/<retailer_id>/<tariff_id>.json`. All fields are required (use `null` when unknown).
Unknown fields are rejected. Prices are stored exactly as published.

| Field                       | Meaning                                                                                                                                                                                                                                                                                                                                                                                       |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `retailer_id`, `tariff_id`  | Stable slugs; `tariff_id` is unique within the retailer.                                                                                                                                                                                                                                                                                                                                      |
| `name`, `url`               | Commercial name and tariff page.                                                                                                                                                                                                                                                                                                                                                              |
| `segment`                   | `households`, `businesses`, `communities` or `null`.                                                                                                                                                                                                                                                                                                                                          |
| `access_tariff`             | Always `"2.0TD"`.                                                                                                                                                                                                                                                                                                                                                                             |
| `status`                    | `active`, `discontinued` or `unknown`.                                                                                                                                                                                                                                                                                                                                                        |
| `pricing_type`              | `fixed`, `time_of_use`, `indexed`, `flat_fee` or `null`. Indexed tariffs are stored, never computed or ranked.                                                                                                                                                                                                                                                                                |
| `energy_periods`            | `single`, `p1p2p3`, `own_bands`, `hourly` or `null`. With `single`, only `p1` is used and `p2`/`p3` are `null` (checked by Zod).                                                                                                                                                                                                                                                              |
| `energy_price_eur_kwh`      | `{ p1, p2, p3 }` EUR/kWh, as published.                                                                                                                                                                                                                                                                                                                                                       |
| `power_price`               | `{ unit, p1, p2 }`; `unit` is `eur_kw_day`, `eur_kw_month` or `eur_kw_year`, exactly as published (no conversion), `eur_kw_no_period` when the source publishes EUR/kW without a time period (never assumed; the tariff is then `unusual: true` with an `unusual_reason`), or `null`.                                                                                                         |
| `power_pass_through`        | Power passed through at cost; power prices must be `null` (checked by Zod).                                                                                                                                                                                                                                                                                                                   |
| `taxes`                     | `prices_include_taxes` (`true`, `false`, `both`, `selectable`, `null`), `includes_vat`, `includes_electricity_tax`, stated rates, `tax_territory`, `ex_tax` (price block), `derived`, `rates_version`. `ex_tax` is copied when the published numbers are without taxes, or derived by the converter (`derived: true` plus the `rates_version` of the tax table in `src/schema/tax-rates.ts`). |
| `fees[]`                    | `{ name, kind, amount, unit, includes_taxes, optional, condition }`; fixed fees on top of energy and power.                                                                                                                                                                                                                                                                                   |
| `flat_fee`                  | `{ monthly_fee, includes_taxes, included }`; set if and only if `pricing_type` is `flat_fee` (checked by Zod).                                                                                                                                                                                                                                                                                |
| `indexed`                   | `{ index, margin_eur_kwh, formula_text }`; set if and only if `pricing_type` is `indexed` (checked by Zod).                                                                                                                                                                                                                                                                                   |
| `price_notes[]`             | `{ field, kind, text, source_url }`: "desde" prices, ranges, formulas and own band hours; these are never stored as prices.                                                                                                                                                                                                                                                                   |
| `intro_offer`               | `{ months, discount_percent, energy_price_eur_kwh, applies_to, conditions }` or `null`.                                                                                                                                                                                                                                                                                                       |
| `lock_in`                   | `{ permanence, duration_months, exit_penalty }`.                                                                                                                                                                                                                                                                                                                                              |
| `surplus_compensation`      | `{ offered, type, price, cap, cap_text, availability, virtual_battery, conditions, evidence_url }`; `type` is `fixed`, `indexed`, `none` or `not_published`.                                                                                                                                                                                                                                  |
| `extras[]`                  | `{ name, kind, mode, cost, restricted_to_tariffs, condition, evidence }`; discounts and add-ons. `mode` is `included`, `optional_addon`, `restricted_to_tariffs` or `conditional` (depends on a condition such as direct debit or e-billing). `condition` holds the condition as published, verbatim, and is required for `conditional` (checked by Zod).                                     |
| `bundle`                    | `{ kind, base_tariff_name, price_note }` when the tariff is a bundle variant (e.g. electricity + gas), else `null`.                                                                                                                                                                                                                                                                           |
| `conditions`                | Other conditions as published, or `null`.                                                                                                                                                                                                                                                                                                                                                     |
| `unusual`, `unusual_reason` | Flag for tariffs that do not fit the typical model, with a short reason (only when `unusual` is `true`; checked by Zod).                                                                                                                                                                                                                                                                      |
| `valid_from`, `valid_to`    | ISO dates or `null`.                                                                                                                                                                                                                                                                                                                                                                          |
| `checked_at`                | ISO date-time with offset.                                                                                                                                                                                                                                                                                                                                                                    |
| `not_published[]`           | JSON pointers of fields that were looked for and are not published by the retailer (their value is `null`). Distinguishes "not published" from unknown.                                                                                                                                                                                                                                       |
| `evidence[]`                | `{ url, checked_at, quote, fields }`, as in retailer files, plus `fields`: JSON pointers of the fields the entry backs.                                                                                                                                                                                                                                                                       |

`sells_gas` is a retailer attribute and is not part of the tariff schema.
