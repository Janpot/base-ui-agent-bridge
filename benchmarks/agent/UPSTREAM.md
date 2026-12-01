# Upstream source

Source is the [UI SDK agent benchmark](https://github.com/vercel-labs/ui/tree/b5468c6018aa8c22279adfc3f29b443525686c6a/benchmarks/agent)
from `vercel-labs/ui` at commit `b5468c6018aa8c22279adfc3f29b443525686c6a`.
UI SDK is copyright 2026 Vercel, Inc. and is licensed under Apache License 2.0.
[License](../../LICENSE) · [Notice](../../NOTICE)

## Files and changes

- `harness/bench.mjs` uses only the three React arms. It imports the arm list
  and the dev server launcher from `harness/app.mjs` so smoke can share them.
  The only accepted `--framework` value is `react`. The prompt uses the port
  assigned by the tool server.
- `harness/browser.mjs` lets the OS assign a free loopback tool port and exposes
  it to callers. It waits for the rendered Project name textbox before serving
  tools so the first snapshot can see the screen. It closes Chromium on
  startup errors.
- `harness/task.mjs`, `harness/tool.mjs`, `src/main.ts`, `src/settings.ts`,
  `src/styles.css`, `src/screens/react-base-ui.tsx`, and
  `src/screens/react-ui-sdk.tsx` carry only the provenance header.
- `index.html` is copied verbatim.
- `vite.config.ts` keeps the React plugin, and has a provenance header.
- `package.json` replaces the pnpm catalog, workspace links, and version ranges
  with exact npm versions and removes the Ark UI, Vue, and Svelte dependencies.
  It adds the smoke command and runs typecheck with `tsc --noEmit`.
- `tsconfig.json` defines its options locally from upstream’s root TypeScript
  config. It omits the option for importing paths with TypeScript extensions,
  which the React screens do not use.

Ark UI, Vue, and Svelte screens and Svelte configuration are omitted. The root
`bun.lock` records the dependency resolution.

## Added files

- `harness/app.mjs` extracts the shared launcher. It probes TCP ports starting at
  5410 and starts this checkout with `bun run dev` on a free port, so it
  verifies the local files even when another checkout has a dev server running.
  It stops the Bun and Vite process group on cleanup.
- `harness/smoke.mjs` checks each headless screen with one snapshot and one done
  call through the existing HTTP tool server. It keeps temporary output in the
  checkout and removes it when finished.
- `README.md` documents the Bun commands for this React port.
