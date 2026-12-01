# Research

The evidence behind [`../spec.md`](../spec.md), gathered on 2026-12-01.

| File | What it is |
| --- | --- |
| [`ui-sdk-bridge.md`](ui-sdk-bridge.md) | How UI SDK's agent bridge works at implementation level, with `path:line` references into [vercel-labs/ui](https://github.com/vercel-labs/ui) at commit `b5468c6` (`@ui-sdk/core` 0.1.0-beta.23). Section 9 lists 40 behaviours used as conformance cases. |
| [`base-ui-forms.md`](base-ui-forms.md) | Base UI 1.9.0 form controls: DOM signature, reading state, driving with scripted events, guards. Backed by the tests in [`../../probes/forms`](../../probes/forms). |
| [`base-ui-structure.md`](base-ui-structure.md) | Tabs, accordion, collapsible, dialog, alert dialog, popover, menu, toolbar, tooltip, toast. Backed by [`../../probes/overlays`](../../probes/overlays). |
| [`golden-act-call.json`](golden-act-call.json) | The `act` call Claude Sonnet 5.5 sent to UI SDK's bridge in the baseline run below. The bridge must accept its `input` unchanged on the Base UI screen. |
| [`probe-round-2.md`](probe-round-2.md) | A second probe round run while the spec was in review: native textarea, select, checkbox and radio under React, closing a Select or Menu without picking, and whether a "quiet page" wait sees what a step set in motion. Backed by `probes/forms/native.test.tsx`, `probes/forms/select-close.test.tsx` and `probes/overlays/quiet.test.tsx`. |

In the reports, Base UI paths are relative to `packages/react/src/` in [mui/base-ui](https://github.com/mui/base-ui) at tag `v1.9.0`, UI SDK paths are relative to the root of vercel-labs/ui, and probe paths (`forms/…`, `overlays/…`) are relative to [`../../probes`](../../probes). Where a report cites `overlays/fixtures/…`, read `benchmarks/agent/src/…`: the probes now import the benchmark's own screen instead of a copy.

## Facts checked outside the reports

**Base UI change details.** In 1.9.0 a change callback's second argument has the keys `reason`, `event`, `cancel`, `allowPropagation`, `isCanceled`, `isPropagationAllowed` and `trigger`. A scripted click arrives with `event.isTrusted === false` (`probes/smoke.test.tsx`). There is no field that says who made the change.

**Baseline benchmark run.** One round of the ported benchmark (`benchmarks/agent`, three arms, headless, model `sonnet`, which resolved to `claude-sonnet-5-5`), before any bridge existed:

| Arm | Tool calls | Text read | Time | Tokens | Cost | Correct |
| --- | --- | --- | --- | --- | --- | --- |
| Base UI + browser tools | 17 | 41.0k | 38 s | 231.1k | $0.144 | yes |
| ui-sdk + browser tools | 17 | 41.3k | 39 s | 233.3k | $0.144 | yes |
| ui-sdk + agent tools | 2 | 2.2k | 10 s | 16.1k | $0.026 | yes |

This agrees with the medians UI SDK publishes for the same task (17 calls and 41.0k characters with browser tools, 2 calls and 2.3k characters with its agent tools).

**Run the agents in a clean environment.** The harness starts Claude Code agents that inherit the parent environment, including a personal Claude Code configuration (global instruction files, hooks, effort settings). A two-turn probe cost 16.8k tokens under a personal configuration and 8.4k under an empty one, so every benchmark run uses an empty `CLAUDE_CONFIG_DIR` and an environment stripped to `PATH`, `HOME` and the API credentials.

**No prior art.** On 2026-12-01 the Base UI repository had no code matching `modelContext`, `WebMCP` or `data-agent`.
