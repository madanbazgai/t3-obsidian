# AGENTS.md

## UI Components (`@ui-sdk/react` and `@ui-sdk/core`)

Before using `ui-sdk`, follow the `ui-sdk` skill if it's installed, and read `node_modules/@ui-sdk/react/docs/llms.txt`. To build a new component, also search `node_modules/@ui-sdk/react/docs/core.md` by heading, and read `rendering.md` next to it.

## Workspace Architecture (Inspired by T3 Code)

Keep package boundaries strict and unidirectional, sharing versions through `pnpm-workspace.yaml` `catalog:`:

- `packages/contracts`: pure Effect Schema wire contracts and `Schema.TaggedError` types. Zero Node or browser dependencies.
- `packages/vault`: Effect `Context.Service` (`VaultService`) + `Layer` for canonical path containment, recursive folder/file tree, YAML frontmatter (`yaml`), UTF-8 Markdown reads, and scoped live watching.
- `apps/server`: thin Effect `@effect/platform-node` HTTP/WebSocket host exposing `VaultService` and serving built web assets, bundled with `vp pack`.
- `apps/web`: minimal React 19 + Vite+ (`vp`) + Tailwind CSS + `@ui-sdk/react` + `@effect/atom-react` + `marked` client.

## Code Standards & Verification

- Use **Vite+ (`vp`)** for dev, build, pack, test, lint (`oxlint`), and format (`oxfmt`), and **`@effect/tsgo`** (`effect-tsgo tsrs --noEmit`) for typechecking.
- Import Effect modules as namespaces from subpaths (`import * as Effect from "effect/Effect"`), write service operations with `Effect.fn("Service.operation")`, and handle failures via `Schema.TaggedError`.
- React Compiler (`react({ compiler: true })` via `oxc-transform-react`) is enabled in `apps/web`: do not write manual `useMemo`, `useCallback`, or `React.memo`.
- Avoid `useEffect` in React components: model async reads, derived state, and external subscriptions through `@effect/atom-react` / `effect/reactivity` Atoms (`Atom.runtime`, `get.addFinalizer`, `useAtomMount`).
- All filesystem reads must go through the canonical containment boundary in `packages/vault`.
- Before finishing any change, verify with:
  - `pnpm fmt:check`
  - `pnpm lint`
  - `pnpm typecheck`
  - `pnpm test`
  - `pnpm build`
