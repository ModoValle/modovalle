# Modo Valle data schemas

JSON Schema (draft 2020-12) files for the `ModoValle/data` repository. They are **generated** from the Zod
schemas in `packages/calculator/src/schema/`, which are the single source of truth. Do not edit the JSON by hand:
change the Zod schema and run `pnpm gen:schemas`. A test fails when the committed files are out of date.

Some rules are Zod refinements that JSON Schema cannot express (marked "checked by Zod" below). Validate data
with the Zod schemas to get every check.

## Global rules

- **Unknown is `null`, never `0`.** Known prices are strictly positive.
- **Prices are stored exactly as published.** `prices_include_taxes` says how. `prices_ex_tax` is filled only when the
  website itself gives ex-tax figures. Otherwise the calculator may later derive ex-tax prices from the published
  tax-inclusive ones and flag the result as `derived_ex_tax`.
- **"Desde"/"from" prices and price ranges are not prices** and never create a tariff.
- **Indexed tariffs are only flagged**: they are never computed or ranked.
- **One file per tariff**, named after its stable `id`. History comes from the git history of the data repository,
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

All fields are required (use `null` when unknown). Unknown fields are rejected.

| Field                    | Meaning                                                                                                                                                                                                                                                                                                                                                   |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`, `retailer_id`      | Stable slugs.                                                                                                                                                                                                                                                                                                                                             |
| `name`, `url`            | Commercial name and tariff page.                                                                                                                                                                                                                                                                                                                          |
| `access_tariff`          | Always `"2.0TD"`.                                                                                                                                                                                                                                                                                                                                         |
| `checked_at`             | ISO date-time with offset.                                                                                                                                                                                                                                                                                                                                |
| `evidence[]`             | `{ url, checked_at, note?, relation, prices_format }`; `url` is a URL or `null` (no URL); `checked_at` is an ISO date-time with offset; `prices_format` is `html`, `pdf` or `image`; `relation` describes a linked domain, `null` for the official site.                                                                                                  |
| `pricing_type`           | `fixed`, `indexed`, `flat_fee`.                                                                                                                                                                                                                                                                                                                           |
| `indexed`                | `{ index, margin_eur_kwh, management_fee: { amount, unit }, formula_text }`, index `OMIE`, `PVPC` or `other`; set if and only if indexed (checked by Zod).                                                                                                                                                                                                |
| `prices_include_taxes`   | `true`, `false`, `both`, `selectable`.                                                                                                                                                                                                                                                                                                                    |
| `prices_tax_territory`   | Territory whose taxes tax-inclusive prices use (`peninsula_balearics`, `canary_islands`, `ceuta`, `melilla`); `null` = not stated.                                                                                                                                                                                                                        |
| `energy_periods`         | `1` (single price) or `3`. With 1, only `p1` is used and `p2`/`p3` are `null` (checked by Zod).                                                                                                                                                                                                                                                           |
| `energy_price_eur_kwh`   | `{ p1, p2, p3 }` EUR/kWh, as published.                                                                                                                                                                                                                                                                                                                   |
| `power_price_eur_kw_day` | `{ p1, p2 }` EUR/kW/day, as published.                                                                                                                                                                                                                                                                                                                    |
| `prices_ex_tax`          | Same price block, only when the website gives ex-tax figures.                                                                                                                                                                                                                                                                                             |
| `power_pass_through`     | Power passed through at cost; power prices must be `null` (checked by Zod).                                                                                                                                                                                                                                                                               |
| `fixed_fees[]`           | `{ name, amount, unit, optional }`, unit `eur_day`, `eur_month`, `eur_year` or `unknown`.                                                                                                                                                                                                                                                                 |
| `intro_offer`            | `{ months, energy_price_eur_kwh?, power_price_eur_kw_day?, discount_percent?, applies_to }` or `null`.                                                                                                                                                                                                                                                    |
| `discounts[]`            | `{ applies_to, percent, eur_amount, months, condition, note }`; `applies_to` is `energy`, `power` or `whole_bill`; exactly one of `percent`/`eur_amount` (checked by Zod); `condition` is `direct_debit`, `e_invoice`, `bundle`, `membership`, `other`, or `null` when unconditional.                                                                     |
| `permanence_months`      | Lock-in months or `null`.                                                                                                                                                                                                                                                                                                                                 |
| `exit_penalty`           | `{ amount, formula, source }` (amount or formula) or `null`.                                                                                                                                                                                                                                                                                              |
| `surplus`                | `{ mode, price: { type, value }, cap }`; mode `none`, `simplified` or `virtual_battery`; type `fixed` or `indexed`; cap `energy_term`, `none` or `null`.                                                                                                                                                                                                  |
| `virtual_battery`        | `offered`, `included_or_addon`, `monthly_fee`, `signup_fee`, `surplus_price`, `stores` (`eur`/`kwh`), `kwh_return_value`, `offsets` (`energy`/`energy_and_power`/`full_bill`), `balance_expiry`, `balance_cap`, `other_supply_points`, `on_switch`, `requirements`; unknown → `null`. Required when `surplus.mode` is `virtual_battery` (checked by Zod). |
| `conditions`             | `{ membership_required, accepting_new_customers, service_area }`: tariff-level overrides, only when they differ from the retailer.                                                                                                                                                                                                                        |
| `valid_from`, `valid_to` | ISO dates or `null`.                                                                                                                                                                                                                                                                                                                                      |
