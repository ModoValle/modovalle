# Modo Valle

Modo Valle is a free, personal project to compare Spanish household electricity tariffs, MCP first.

## Layout

- `packages/calculator`: tariff schema and bill calculation (placeholder for now).
- `apps/mcp`: remote MCP server (Streamable HTTP, served at `https://mcp.modovalle.app`) and the build-time data bundle.
- `apps/web`: project website (static, built with Vite).

The tariff and retailer data live in a separate repository, `ModoValle/data`.

## Development

Requirements: Node.js 22 (see `.nvmrc`) and pnpm (version pinned in `packageManager`; enable it with `corepack enable`).

```sh
pnpm install
pnpm typecheck     # type-check all packages
pnpm lint          # ESLint
pnpm format        # format with Prettier
pnpm format:check  # check formatting
pnpm test          # run tests with Vitest
```

## Website

```sh
pnpm --filter @modovalle/web dev      # dev server
pnpm --filter @modovalle/web build    # build to apps/web/dist
pnpm --filter @modovalle/web preview  # serve the build locally
```

At build time the website and the MCP server read one data bundle, written by
`apps/mcp/scripts/bundle-data.ts`. The script resolves the data commit: `MODOVALLE_DATA_REF` when the deploy workflow sets it
(to the latest commit of ModoValle/data `main`, resolved with `git ls-remote`), otherwise the
latest commit of `main` in the public [ModoValle/data](https://github.com/ModoValle/data)
repository, downloads the repository at exactly
that commit and stores every `retailers/*.json` file together with the commit SHA and its commit
date. If the data cannot be downloaded, the build fails.

## MCP server

The remote MCP server is a stateless Streamable HTTP endpoint at `https://mcp.modovalle.app`,
deployed in the same Vercel project as the website. On the host `mcp.modovalle.app`, the root
path `/` is routed to the MCP function; on the other hosts `/` serves the website. `/mcp` also
reaches the function on every host as an internal fallback. A browser GET returns a short JSON
description of the endpoint. It is read-only and needs no authentication.

- `search_retailers`: search by name or tax id (case- and accent-insensitive), with filters for
  `sells_to_households` (`yes`, `no_public_prices`, `no`, `unclear`) and `status` (`active`,
  `deregistered`), plus `limit` (default 20, max 100) and `offset`.
- `get_retailer`: the full published record of one retailer, by `id` or tax id.
- `dataset_info`: counts by status, `data_commit`, `data_date`, the commit URL, the CC BY 4.0
  licence and the disclaimer.

The data bundle is compiled into the function and loaded into memory once per instance, with a
precomputed search index. No request ever contacts GitHub, a retailer website or any other
external source; the data only changes with a new deploy.

The build writes a Vercel Build Output to `apps/web/.vercel/output` with the static site and the
MCP function, which the deploy workflow uploads with `vercel deploy --prebuilt`.

```sh
pnpm --filter @modovalle/web build                          # bundle data, build the site and the Vercel output
pnpm --filter @modovalle/mcp serve --static ../web/.vercel/output/static   # local server, MCP at /mcp
```

The site is static and bilingual: Spanish at `/` (`dist/index.html`) and English at `/en/`
(`dist/en/index.html`), with an ES/EN switcher in the header. Vercel Web Analytics is loaded
through `@vercel/analytics`.
