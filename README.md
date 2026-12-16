# Modo Valle

Modo Valle is a free, personal project to compare Spanish household electricity tariffs, MCP first.

## Layout

- `packages/calculator`: tariff schema and bill calculation (placeholder for now).
- `apps/mcp`: remote MCP server (planned).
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

At build time the website reads `retailers/*.json` from the `main` branch of the public
[ModoValle/data](https://github.com/ModoValle/data) repository. If that folder does not exist yet
or cannot be loaded, the build still succeeds and the page simply omits the count of reviewed
retailers.

The site is static and bilingual: Spanish at `/` (`dist/index.html`) and English at `/en/`
(`dist/en/index.html`), with an ES/EN switcher in the header. Vercel Web Analytics is loaded
through `@vercel/analytics`.
