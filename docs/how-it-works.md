# How the bridge works

`base-ui-agent-bridge` is a script that runs in the page and gives an AI agent three tools: `snapshot`, `query` and `act`. It has no dependencies, and the app is not changed: the bridge reads the DOM that Base UI already renders and drives controls with scripted events. That is also why it can be injected into a page it was not built into.

This page is the short version. The contract, with every rule and its source, is the [spec](spec.md).

## The three tools

| Tool | What the agent gets |
| --- | --- |
| `snapshot` | The controls on the page now, as a compact list. |
| `query` | Controls found by text, by kind or inside one component, without listing the page. It can also read behind closed tabs and sections. |
| `act` | A whole task in one call: an ordered list of steps, each verified. |

The names and input schemas are the same as in [UI SDK](https://github.com/vercel-labs/ui)'s agent bridge, which this one is modelled on.

## Reading the page

`snapshot` scans the DOM for ARIA roles, Base UI `data-*` attributes and native form elements. A small driver per kind of control recognises it and reads its state: text and number fields, sliders, selects, comboboxes, radio groups, checkboxes and switches, tabs, accordions, collapsibles, menus, navigation menus, dialogs and buttons, in their Base UI and native forms. Links are counted there, and listed by `query` or pressed by name with `act`.

Each control becomes one entry:

```json
{ "ref": "c3", "component": "select", "label": "Visibility", "value": "Private",
  "open": false, "actions": ["setValue", "setOpen"] }
```

An entry carries a ref, the kind, a label, the text of the row it sits in, its section when two controls share a name, its value or checked or open state, its items when they are few, and the actions it takes.

On ten real sites this list was 3k to 16k characters, against 26k to 147k for the accessibility tree a browser agent reads.

## Changing the page

One `act` call carries the task:

```json
{ "steps": [
  { "ref": "Project name", "action": "setValue", "args": ["Atlas"] },
  { "ref": "Visibility", "action": "setValue", "args": ["Internal"] },
  { "ref": "Priya Shah", "action": "press", "args": ["Admin"] },
  { "ref": "Email notifications > Weekly digest", "action": "setChecked", "args": [false] },
  { "ref": "Save", "action": "press" }
] }
```

A step names its control by ref or by label. For each step the bridge does five things.

1. **Finds the target.** It looks on screen first: an exact ref, an exact label, the whole words of a label and its row, an item's label, the kind. If the previous step pressed something, it waits up to half a second for the target to appear. Then it looks in an open popup, and behind closed tabs and accordion items. A navigation menu is opened only by a step that names it. Only when all of that finds nothing does it accept a nearly right name, such as `"Euro"` for an option called "EUR — Euro", and only when exactly one thing fits. Two fits fail and name both.
2. **Asks permission.** If the app passed an `allow` callback, it is called with the control, the action and its arguments before anything is dispatched, and the step runs only if it says yes.
3. **Guards.** The target must be on screen and reachable (a hit test), not disabled or read-only, and not under a modal.
4. **Dispatches scripted events.** A click, the native value setter followed by an `input` event, or Escape. The component's own handlers run, as they would for a person.
5. **Verifies.** The control's own state must show the change. It is checked again after the page settles, and the values earlier steps set are read again before any press, so a Save does not run on a value the app has reverted.

The call stops at the first step that fails. Nothing is rolled back, and the error says which steps ran and which did not. The result lists what each step changed and what went away, what appeared on the page, and the current values.

## Finding things

`query` searches without listing the whole page. With `closed: true` it also reads what is behind closed tabs and accordion items, by clicking them and clicking back. That walk has two rules that keep it from disturbing the page:

- while a popup that closes on an outside click is open, it looks only inside that popup;
- it does not leave a panel that holds typed text, and it reports what it skipped and why.

A missed step in `act` uses the same walk to find its target.

## What the app can mark

The bridge works with no marks at all. An app that wants control adds attributes:

| Attribute | Effect |
| --- | --- |
| `data-agent-hidden` | The region is absent from all three tools. |
| `data-agent-secret` | Values and private text in the region are redacted. Password, card and one-time-code fields are redacted without it. |
| `data-agent-confirm` | A step on it runs only if the app's `allow` callback approves it. With no `allow` it is refused, and the agent is told to ask the person. |

Inside an event handler, `currentAgentStep()` tells the app whether the event came from an agent step.

## Limits

- **It infers everything from the DOM.** It depends on how Base UI 1.9.0 renders, and its guards are best effort. It is tested with React in Chromium only.
- **Some components have no driver**, among them multiple Select, grouped checkboxes and tooltips, and a Combobox is written to only in the layouts where the bridge can prove the result. The [spec](spec.md#15-maturity-known-limitations-and-open-questions) lists the limits.
- **A link that would leave the page is not followed.** The bridge cancels the navigation and tells the agent to ask the person.
- **It is slower than a bridge inside the component library.** An eight-step call takes about 2.3 s; UI SDK's own bridge, which calls component methods directly, takes about 1.2 s.
- **A nearly right name costs time on a page with many closed sections**, because the bridge looks behind them for an exact match first.

The [benchmark on a settings screen](benchmark.md) and the [benchmark on ten real sites](benchmark-sites.md) show what this buys and where it does not.
