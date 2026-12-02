# Adversarial screens: the bridge against a better browser tool

[`benchmark.md`](benchmark.md) measures the bridge against browser tools that do one action per call and answer each with the whole accessibility tree. This page adds two things, so the comparison also covers what an accessibility-tree tool can do and screens the bridge was not built against:

- **A better browser tool**, `aria-batch` ([`harness/aria-batch.mjs`](../benchmarks/agent/harness/aria-batch.mjs)). It reads only the accessibility tree, acts only through ARIA roles and names, and knows nothing about Base UI or React.
- **Nine screens**, each the settings screen with one part changed, built from [`src/screens/adversarial/screen.tsx`](../benchmarks/agent/src/screens/adversarial/screen.tsx). The task and its check are unchanged. [`harness/screens.mjs`](../benchmarks/agent/harness/screens.mjs) does the task on each one with plain Playwright and checks the save, so every screen can be done.

## The tool

Four tools, offered to the agent through the same one command as the other arms:

- `survey`: the current view, then every other tab and every collapsed section, each opened in turn and put back.
- `batch`: steps in order, stopping at the first that fails. Targets are names with where they are in front, like `"Priya Shah > Make admin"` or `"dialog > Remove"`. A target on another tab, in a collapsed section or in a closed menu on the named row is opened while the step runs.
- `snapshot` and `find`: the tree, or the lines of it that hold a text.

A failed step returns what is there instead of the target: an open menu or dialog, the row or section the step named, or the page when nothing matches. It also says which steps stay done and which to send again.

It opens only what ARIA says just shows content: tabs, disclosures (`aria-expanded` without `aria-haspopup`), and menus (`aria-haspopup` `"menu"` or `"true"`) inside the row or section a step names. It never opens a dialog trigger, a listbox, grid or tree trigger, or a combobox to look inside, and presses Escape only to close a menu it opened. The smoke check covers the dialog trigger.

## The screens

| Screen | What changes |
| --- | --- |
| `roles` | A Role select and a Remove button on each row, and a Confirm button in the dialog |
| `continue` | The remove dialog's button says Continue |
| `submenu` | The role is set through ⋯ › Change role ▸ Admin / Member |
| `combobox` | The role is set through an Admins multi-select combobox |
| `collapsible` | Notifications sit in Collapsibles instead of an Accordion |
| `toggle-group` | Notifications are ToggleGroup buttons instead of switches |
| `popover-confirm` | Remove is a button on the row that asks in a Popover |
| `paginated` | Eight members a page, with a Search members field |
| `mix` | Submenu, popover, collapsibles, toggles and pagination together |

Base UI 1.9's multi-select Combobox clears its whole selection on Escape after an item is chosen. An agent that closes the list with Escape loses the admins.

## Results

To be filled in from the final run.
