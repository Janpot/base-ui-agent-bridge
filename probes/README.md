# Probes

Real-browser tests that record how Base UI 1.9.0 components behave when a script reads their DOM and dispatches events at them. They are the evidence behind [`docs/spec.md`](../docs/spec.md) and the two Base UI reports in [`docs/research`](../docs/research). They test Base UI, not the bridge.

- `forms/`: input, field, checkbox, switch, radio, select, combobox, number field, slider, toggle, button.
- `overlays/`: tabs, accordion, collapsible, dialog, alert dialog, popover, menu, toolbar, tooltip, toast.
- `overlays/benchmark-task.test.tsx`: completes the whole benchmark task on the unmodified Base UI screen from `benchmarks/agent` with DOM APIs only.

```sh
bun install                                # repo root
bunx playwright@1.65.1 install chromium    # once
cd probes && bun run test
```

The 134 tests run in headless Chromium through Vitest's browser mode.
