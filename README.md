# Modo Valle

Modo Valle is a free, personal project to compare Spanish household electricity tariffs, MCP first.

## Layout

- `packages/calculator`: tariff schema and bill calculation (placeholder for now).
- `apps/mcp`: remote MCP server (planned).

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
