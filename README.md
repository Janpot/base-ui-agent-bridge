# base-ui-agent-bridge

An agent bridge for [Base UI](https://base-ui.com): `snapshot`, `query` and `act` tools that let an AI agent read and change Base UI components in one call, without reading the accessibility tree or clicking itself. The bridge reads the DOM and drives the controls with scripted events.

It is modelled on the agent bridge in [UI SDK](https://github.com/vercel-labs/ui) and aims to work the same way, on unmodified Base UI components.

**Status: experimental and unpublished.** The MVP implements revision 4 of the plan, which applies the changes requested in the third review round. No review round approved the plan, and revision 4 has not been reviewed. See the [MVP limits](docs/spec.md#15-maturity-known-limitations-and-open-questions).

## You don't need UI SDK to give agents these tools

UI SDK's benchmark shows that an agent works far better when the page hands it `snapshot`, `query` and `act` than when it reads an accessibility tree and clicks. We reproduced that here: 2 tool calls against 17.

UI SDK ships those tools inside its own component library. They read a registry that UI SDK components fill in, so to get them you build your interface on UI SDK.

This repo tests whether the component library is the part that matters. On the task we measured, it is not. If your app is built on Base UI, you can keep it and add the bridge.

**The agent sees the same tools.** The three tools have the same names and input schemas as UI SDK's, and the `act` description is the same text. In the benchmark the model wrote the same eight-step call for both bridges; in one round of three, one step used a different action name that both accept.

**The agent does the same work.** On either bridge the task took 2 tool calls, about 2k characters of tool output and about 16k tokens. With browser tools on the same Base UI screen it took 17 calls, 41k characters and 231k tokens. Every run was correct. The [table is below](#benchmark).

**Your app does not change.** The bridge finds components from the roles and attributes Base UI already renders, and drives them with scripted events. The benchmark screen is UI SDK's own Base UI screen with none of its code changed. There are no wrappers to add and no components to rewrite, and the bridge has no runtime dependencies.

**You stay on a stable library.** Base UI is at 1.9.0. UI SDK is in beta (0.1.0-beta.23 when this was measured).

### What UI SDK still does better

- **Speed.** Its `act` call returned in about 1.3 s, and this bridge's took about 4.6 s. UI SDK calls component methods directly. This bridge clicks through the page and waits for it to settle.
- **Certainty.** UI SDK reads state from the components themselves. This bridge infers it from the DOM, so it depends on how Base UI 1.9.0 renders, and its safety checks are best effort.
- **Coverage.** UI SDK's tools work with any component built on it, in six frameworks. This bridge handles text fields, selects, menus, dialogs, tabs, accordions, collapsibles, switches, checkboxes, radio groups and buttons, in React, tested in Chromium only. Combobox, number field, slider and others are [not handled yet](docs/spec.md#11-mvp-scope-and-what-is-deferred).
- **Evidence.** This is one task on one screen, and the bridge was developed against that screen. It is an experimental MVP.

So the claim is narrow: you do not have to move to a new component library to get UI SDK's agent tools. If you are starting from nothing and want the faster, first-party version, UI SDK is the better fit today.

## Benchmark

On [UI SDK's agent benchmark](benchmarks/agent), one settings-screen task, medians of three rounds with Claude Sonnet 5.5, every run correct:

| Arm | Tool calls | Text read | Time | Tokens | Cost |
| --- | --- | --- | --- | --- | --- |
| Base UI + browser tools | 17 | 41.0k | 38.8 s | 231.1k | $0.122 |
| UI SDK + its agent tools | 2 | 2.2k | 10.0 s | 16.1k | $0.026 |
| Base UI + this bridge | 2 | 2.1k | 13.8 s | 15.9k | $0.025 |

The bridge was developed against this screen, so this shows it handles this task as UI SDK's bridge does, not that it generalises. The [report](docs/benchmark.md) has every round, every attempt, the method and the caveats.

### On real sites

The same comparison on ten public pages that use Base UI in production (Cloudflare, Intercom, Cal.com, OpenRouter, Zed, shadcn/ui, and docs hosted by Mintlify), with the bridge injected into the page:

| | Browser tools | Bridge |
| --- | --- | --- |
| Runs correct | 30 of 30 | 28 of 30 |
| Tool calls | 90 | 52 |
| Tokens | 676.0k | 419.9k |
| Time | 222 s | 229 s |

The gain is real and much smaller than on the settings screen: 38% fewer tokens, the same time, and two failed runs. On two of the ten pages the bridge used more tokens than browser tools. The [real-site report](docs/benchmark-sites.md) has every page, the method, and what the bridge could not do on these pages.

## Use the bridge

`packages/bridge` exports `base-ui-agent-bridge`, a dependency-free TypeScript library that reads the DOM and drives controls with scripted events.

```ts
import { agentTools, createAgent, registerTools } from "base-ui-agent-bridge"

const agent = createAgent()
const snapshot = agent.snapshot()
const definitions = agentTools // Schemas and descriptions for a custom tool host.
const unregister = registerTools(agent, {
  allow: step => step.action === "setChecked" && step.label === "Weekly digest" && !step.confirm,
})
```

`registerTools` exposes the tools when the browser supports WebMCP. Call `unregister()` when the tools should be removed.

## What is in this repo

| Path | What it is |
| --- | --- |
| [`packages/bridge`](packages/bridge) | The browser library and its Chromium tests. |
| [`docs/spec.md`](docs/spec.md) | The spec and MVP plan: the contract, how the bridge reads and drives Base UI from the DOM, where it differs from UI SDK, and its known limits. |
| [`docs/research`](docs/research) | The evidence behind the spec: how UI SDK's bridge works, and how Base UI 1.9.0 behaves under scripted events. |
| [`probes`](probes) | Real-browser tests that back the research. They test Base UI, not the bridge. |
| [`benchmarks/agent`](benchmarks/agent) | A port of UI SDK's agent benchmark: one settings-screen task, measured with browser tools and with agent tools. Raw results are in `results/`. |
| [`docs/benchmark.md`](docs/benchmark.md) | The benchmark report. |
| [`docs/benchmark-sites.md`](docs/benchmark-sites.md) | The same comparison on ten real sites that use Base UI. |
