# Modo Valle

[![Glama MCP connector score](https://glama.ai/mcp/connectors/app.modovalle/modovalle/badges/score.svg)](https://glama.ai/mcp/connectors/app.modovalle/modovalle)

Modo Valle is a free, personal project to compare Spanish household electricity (2.0TD) and natural gas (RL.1–RL.3) tariffs, MCP first.

- Website & interactive comparator: [modovalle.app](https://modovalle.app) (ES) · [modovalle.app/en/](https://modovalle.app/en/) (EN)
- Remote MCP endpoint: `https://mcp.modovalle.app` (read-only, no authentication)
- Public dataset (CC BY 4.0): [ModoValle/data](https://github.com/ModoValle/data)

## Layout

- `packages/calculator`: Zod and JSON Schemas (draft 2020-12) for retailers, electricity tariffs, and gas tariffs, plus annual bill calculators (electricity, gas, and dual electricity + gas, including taxes by Spanish territory).
- `apps/mcp`: stateless Streamable HTTP remote MCP server served at `https://mcp.modovalle.app`, and the build-time data bundler.
- `apps/web`: static bilingual website built with Vite, including retailer and tariff detail pages, the interactive tariff comparator (`/comparador/` and `/en/comparator/`), and `llms.txt`.

All retailer and tariff data live in [ModoValle/data](https://github.com/ModoValle/data).

## Development

Requirements: Node.js 22 (see `.nvmrc`) and pnpm (version pinned in `packageManager`; enable it with `corepack enable`).

```sh
pnpm install
pnpm typecheck     # type-check all packages
pnpm lint          # ESLint
pnpm format        # format with Prettier
pnpm format:check  # check formatting
pnpm test          # run tests with Vitest
pnpm gen:schemas   # regenerate JSON Schemas from Zod sources
```

## Website

```sh
pnpm --filter @modovalle/web dev      # dev server
pnpm --filter @modovalle/web build    # bundle data, build site and Vercel output
pnpm --filter @modovalle/web preview  # serve the build locally
```

At build time, both the website and the MCP server read a single data bundle written by `apps/mcp/scripts/bundle-data.ts`. The script resolves the data commit (`MODOVALLE_DATA_REF` when set by the deploy workflow, otherwise the latest commit on `main` in [ModoValle/data](https://github.com/ModoValle/data)), downloads the repository at that exact commit, and bundles all `retailers/*.json`, `tariffs/electricity/**/*.json`, and `tariffs/gas/**/*.json` files along with the commit SHA and date. If the dataset cannot be downloaded, the build fails.

The site is static and bilingual: Spanish at `/` and English at `/en/`, with an ES/EN switcher in the header.

## MCP server

The remote MCP server is a stateless Streamable HTTP endpoint at `https://mcp.modovalle.app`, deployed in the same Vercel project as the website. On `mcp.modovalle.app`, `/` and `/mcp` route to the MCP function (built at `/_mcp`). On the website and preview hosts, `/mcp/` and `/en/mcp/` serve the static connection instructions, and `/mcp` redirects to `/mcp/`. A browser `GET` returns a short JSON description of the endpoint. It is read-only and requires no authentication.

### Tools (10)

Common:

- `search_retailers`: search CNMC-registered retailers by name, commercial brand, or tax ID (case- and accent-insensitive), with filters for supply (`electricity`, `gas`, `both`), `sells_to_households`, and `status`, plus pagination.
- `get_retailer`: return the full published record of one retailer (by `id` or tax ID), including brand contacts and a summary of its electricity and gas tariffs.
- `dataset_info`: return retailer and tariff counts, `data_commit`, `data_date`, commit URL, CC BY 4.0 licence, and disclaimer.

Electricity (2.0TD):

- `search_electricity_tariffs`: filter household electricity tariffs by retailer, brand, pricing type, status, lock-in, and solar surplus compensation.
- `get_electricity_tariff`: return full prices, tax details, conditions, and published sources for one electricity tariff.
- `estimate_annual_electricity_cost`: estimate and rank annual electricity cost (with or without taxes, by Spanish tax territory) from contracted power, total or per-period consumption, and optional solar surplus.

Natural gas (RL.1, RL.2, RL.3):

- `search_gas_tariffs`: filter household gas tariffs by retailer, brand, toll band, pricing type (including TUR), status, and lock-in.
- `get_gas_tariff`: return full prices per toll band, conditions, and published sources for one gas tariff.
- `estimate_annual_gas_cost`: estimate and rank annual gas cost from annual consumption (auto-selecting or forcing the toll band), with or without hydrocarbons tax and VAT/IGIC/IPSI.

Dual (electricity + gas):

- `estimate_annual_dual_cost`: compare the best split electricity + gas combination against the best same-retailer pair (including bundled dual offers).

The data bundle is compiled into the function and loaded into memory once per instance with a precomputed search index. Requests never call GitHub, retailer websites, or any other external service; data updates only on deploy.

The build writes a Vercel Build Output to `apps/web/.vercel/output` containing the static site and the MCP function, uploaded by the deploy workflow with `vercel deploy --prebuilt`.

```sh
pnpm --filter @modovalle/web build
pnpm --filter @modovalle/mcp serve --static ../web/.vercel/output/static   # local server, MCP at /mcp
```

### Official MCP Registry

The root `server.json` describes the server for the [Official MCP Registry](https://registry.modelcontextprotocol.io) as `app.modovalle/modovalle`. Keep its `version` in sync with `SERVER_VERSION` in `apps/mcp/src/server.ts`. Domain ownership is verified through `https://modovalle.app/.well-known/mcp-registry-auth`, which serves only the public Ed25519 key from `apps/web/public/.well-known/mcp-registry-auth`. Never commit the private key.

After the verification file is deployed, run from the repository root:

```sh
mcp-publisher login http --domain modovalle.app --private-key <hex>
mcp-publisher publish
```

To avoid leaving the key in shell history, pass it through the `MCP_PRIVATE_KEY` environment variable or use `--private-key-file <path>` instead of `--private-key <hex>`.

## Licence

- Source code in this repository: [Apache License 2.0](./LICENSE).
- Retailer and tariff dataset in [ModoValle/data](https://github.com/ModoValle/data): [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
