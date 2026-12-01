# base-ui-agent-bridge

An agent bridge for [Base UI](https://base-ui.com): `snapshot`, `query` and `act` tools that let an AI agent read and change Base UI components in one call, without reading the accessibility tree or clicking itself. The bridge reads the DOM and drives the controls with scripted events.

It is modelled on the agent bridge in [UI SDK](https://github.com/vercel-labs/ui) and aims to work the same way, on unmodified Base UI components.

**Status: experimental and unpublished.** The MVP implements revision 4 of the plan, which applies the changes requested in the third review round. No review round approved the plan, and revision 4 has not been reviewed. See the [MVP limits](docs/spec.md#15-maturity-known-limitations-and-open-questions).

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
| [`benchmarks/agent`](benchmarks/agent) | A port of UI SDK's agent benchmark: one settings-screen task, measured with browser tools and with agent tools. |
