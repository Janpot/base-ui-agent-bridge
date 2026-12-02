# base-ui-agent-bridge

Three tools, `snapshot`, `query` and `act`, that let an AI agent read and change a page built with [Base UI](https://base-ui.com) in one call, instead of reading the accessibility tree and clicking through it.

- **Your app does not change.** The bridge finds components from the roles and attributes Base UI already renders, and drives them with scripted events. There are no wrappers to add.
- **No runtime dependencies.** One ES module, about 41 kB gzipped.
- **The same tools as [UI SDK](https://github.com/vercel-labs/ui).** Same names and input schemas, so a prompt written for one works with the other.

**Status: experimental.** It is tested with Base UI 1.9.0 and React, in Chromium. It reads the DOM, so it depends on how that version of Base UI renders. The [known limits](https://github.com/hasdfa/base-ui-agent-bridge/blob/main/docs/spec.md#15-maturity-known-limitations-and-open-questions) are worth reading before you rely on it.

## Install

```sh
npm install base-ui-agent-bridge
# or: bun add base-ui-agent-bridge
```

It runs in the browser, in the page the agent works on.

## Use

```ts
import { agentTools, createAgent } from "base-ui-agent-bridge"

const agent = createAgent()

// What is on the page now.
agent.snapshot()

// Find components without listing the page.
await agent.query({ text: "Jane Doe" })

// A whole task in one call. It stops at the first step that fails.
const result = await agent.act({
  steps: [
    { ref: "Display name", action: "setValue", args: ["Acme"] },
    { ref: "Billing > Auto renew", action: "setChecked", args: [false] },
    { ref: "Jane Doe", action: "press", args: ["Delete"] },
    { ref: "dialog", action: "press", args: ["Delete"] },
    { ref: "Save", action: "press" },
  ],
})
```

A step names a component by its label, by the text of its row, or by its kind. `act` opens closed menus and dialogs itself, looks behind closed tabs and sections, and checks after the page settles that each change took. The result says what each step changed, or which step failed and why.

### Give the tools to a model

`agentTools` holds the name, description and JSON Schema (`inputSchema`) of each tool. Pass them to your model in the shape its API takes, and route its calls:

```ts
import type { ActInput, Query } from "base-ui-agent-bridge"

function run(name: string, input: unknown) {
  if (name === "snapshot") return agent.snapshot()
  if (name === "query") return agent.query(input as Query)
  return agent.act(input as ActInput)
}
```

In a browser that supports WebMCP, `registerTools` does this for you. It needs an `allow` callback and returns a function that removes the tools:

```ts
import { registerTools } from "base-ui-agent-bridge"

const unregister = registerTools(agent, { allow: step => confirm(`${step.action} on ${step.label ?? step.ref}?`) })
```

## Decide what an agent may do

**`allow`** is called before every change, with the step the bridge is about to make. Return `false` to refuse it.

```ts
const agent = createAgent({
  allow: (step, { signal }) => step.component !== "dialog" || askThePerson(step, signal),
  timeout: 60_000, // How long to wait for an answer. The default is five minutes.
})
```

**Marks** in your markup set the rules for a region:

| Attribute | Effect |
| --- | --- |
| `data-agent-hidden` | Everything inside is absent from all three tools. |
| `data-agent-secret` | Listed, with its value shown as `[redacted]`. Password, one-time-code and card fields are secret without the mark. |
| `data-agent-confirm="Deletes the workspace"` | A step that touches it needs a person. With no `allow` it fails with that text; with one, `allow` receives it as `step.confirm`. |

**`currentAgentStep()`** returns the step being dispatched, or `undefined`. Call it in an event handler to tell an agent's click from a person's.

**Links.** The bridge presses a link that stays in the page, such as a client-side route. It cancels a press that would leave the page and tells the agent to ask the person, because a page that unloads takes the pending call with it.

## What it handles

Text and number fields, sliders, selects, comboboxes, autocomplete, menus, navigation menus, links, dialogs, popovers, tabs, accordions, collapsibles, switches, checkboxes, radio groups and buttons, along with the native elements Base UI renders them on.

The [spec](https://github.com/hasdfa/base-ui-agent-bridge/blob/main/docs/spec.md) is the full contract. The [repository](https://github.com/hasdfa/base-ui-agent-bridge) has the benchmarks against browser tools and against UI SDK.

## License

Apache-2.0. Parts are adapted from UI SDK; see `NOTICE`.
