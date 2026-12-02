# Upstream source

Source is the [UI SDK agent benchmark](https://github.com/vercel-labs/ui/tree/b5468c6018aa8c22279adfc3f29b443525686c6a/benchmarks/agent)
from `vercel-labs/ui` at commit `b5468c6018aa8c22279adfc3f29b443525686c6a`.
UI SDK is copyright 2026 Vercel, Inc. and is licensed under Apache License 2.0.
[License](../../LICENSE) · [Notice](../../NOTICE)

## Files and changes

- `harness/bench.mjs` uses the React arms from `harness/app.mjs` and passes
  each arm's optional bridge discriminator to `openScreen`. The only accepted
  `--framework` value is `react`. The prompt uses the tool server's port.
  `results.json` records the checkout's `commit` and `dirty` status at startup
  and each run's `modelIds` from Claude Code's `modelUsage` when available.
  The settings and public-site runs share the CLI invocation, checkout
  metadata, measurements, and tables in `harness/runner.mjs`.
- `harness/browser.mjs` lets the OS assign a free loopback tool port and exposes
  it to callers. It waits for the rendered Project name textbox before serving
  tools so the first snapshot can see the screen. It closes Chromium on
  startup errors. It uses `&agent=base-ui` for the Base UI agent arm and
  includes each tool's result text in `calls.jsonl`. It exports the tool
  handlers and loopback server for the public-site benchmark.
- `src/main.ts` loads `base-ui-agent-bridge` for `agent=base-ui` and keeps the
  UI SDK bridge for the plain `agent` parameter.
- `harness/task.mjs` accepts an optional task in the shared prompt and defaults
  to the original settings task.
- `harness/tool.mjs`, `src/settings.ts`,
  `src/styles.css`, `src/screens/react-base-ui.tsx`, and
  `src/screens/react-ui-sdk.tsx` carry only the provenance header.
- `index.html` is copied verbatim.
- `vite.config.ts` keeps the React plugin, and has a provenance header.
- `package.json` replaces the pnpm catalog, workspace links, and version ranges
  with exact npm versions and removes the Ark UI, Vue, and Svelte dependencies.
  It adds the smoke command, runs typecheck with `tsc --noEmit` and links the
  Base UI bridge as a workspace dependency.
- `tsconfig.json` defines its options locally from upstream’s root TypeScript
  config. It omits the option for importing paths with TypeScript extensions,
  which the React screens do not use.

Ark UI, Vue, and Svelte screens and Svelte configuration are omitted. The root
`bun.lock` records the dependency resolution.

## Added files

- `harness/app.mjs` extracts the shared launcher and defines a fourth arm for
  the Base UI screen with the Base UI bridge. It probes TCP ports starting at
  5410 and starts this checkout with `bun run dev` on a free port, so it
  verifies the local files even when another checkout has a dev server running.
  It stops the Bun and Vite process group on cleanup.
- `harness/smoke.mjs` checks each headless screen through the HTTP tool server.
  The Base UI agent arm lists Project name as an input, replays the golden
  `act` call and checks the single save after `done`. It uses the benchmark
  viewport and banner and removes temporary output when finished.
- `README.md` documents the Bun commands for this React port.
