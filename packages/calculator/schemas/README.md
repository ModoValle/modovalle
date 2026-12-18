# JSON Schemas

JSON Schema (draft 2020-12) files generated from the Zod schemas in `packages/calculator/src/schema/`:

- `retailer.schema.json` — validates `retailers/<id>.json` in `ModoValle/data` (common identity + symmetric `electricity` and `gas` blocks)
- `electricity-tariff.schema.json` — validates `tariffs/electricity/<retailer_id>/<tariff_id>.json` in `ModoValle/data`
- `gas-tariff.schema.json` — validates `tariffs/gas/<retailer_id>/<tariff_id>.json` in `ModoValle/data`

Do not edit these files by hand. Edit the Zod source in `packages/calculator/src/schema/` and regenerate with:

```bash
pnpm gen:schemas
```

The copies in `ModoValle/data/schemas/` must remain byte-identical to these files.
