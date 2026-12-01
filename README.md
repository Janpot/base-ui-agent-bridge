# base-ui-agent-bridge

An agent bridge for [Base UI](https://base-ui.com): `snapshot`, `query` and `act` tools that let an AI agent read Base UI components and change them directly, instead of reading the accessibility tree and clicking through the page.

It is modelled on the agent bridge in [UI SDK](https://github.com/vercel-labs/ui) and aims to work the same way, on unmodified Base UI components.

**Status: experimental, work in progress.** Nothing here is published to npm.

## What is in this repo

| Path | What it is |
| --- | --- |
| [`docs/spec.md`](docs/spec.md) | The spec and MVP plan: the contract, how the bridge reads and drives Base UI from the DOM, where it differs from UI SDK, and its known limits. |
| [`docs/research`](docs/research) | The evidence behind the spec: how UI SDK's bridge works, and how Base UI 1.9.0 behaves under scripted events. |
| [`probes`](probes) | Real-browser tests that back the research. They test Base UI, not the bridge. |
| [`benchmarks/agent`](benchmarks/agent) | A port of UI SDK's agent benchmark: one settings-screen task, measured with browser tools and with agent tools. |
