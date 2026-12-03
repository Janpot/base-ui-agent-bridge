# Adversarial screens: the bridge against a better browser tool

[`benchmark.md`](benchmark.md) measures the bridge against browser tools that do one action per call and answer each with the whole accessibility tree, on the one screen the bridge was built against. This page adds a stronger browser tool, `aria-batch`, and fourteen screens the bridge was not built against, each built with Base UI and with UI SDK, with the same task and the same check.

## Result

Five rounds per screen. Each cell is the median of correct runs, as tool calls / tokens / time, then how many of the five runs were correct.

| Screen | Browser tools | Bridge | `aria-batch` | UI SDK's bridge, UI SDK screen |
| --- | --- | --- | --- | --- |
| original | 17 / 255.7k / 39 s / 5 of 5 | 2 / 16.5k / 10 s / 5 of 5 | 5 / 38.2k / 19 s / 5 of 5 | 2 / 16.5k / 10 s / 5 of 5 |
| `roles` | 15 / 218.1k / 39 s / 5 of 5 | 4 / 45.8k / 17 s / 5 of 5 | 3 / 23.4k / 15 s / 5 of 5 | 6.5 / 48.6k / 22 s / **4 of 5** |
| `continue` | 17 / 256.1k / 37 s / 5 of 5 | 3 / 27.6k / 15 s / 5 of 5 | 5 / 38.2k / 19 s / 5 of 5 | 3 / 23.5k / 14 s / 5 of 5 |
| `submenu` | 21 / 378.2k / 48 s / 5 of 5 | **0 of 5** | 7 / 59.5k / 22 s / 5 of 5 | 5 / 46.7k / 23 s / 5 of 5 |
| `combobox` | 19 / 318.1k / 39 s / **4 of 5** | 4 / 34.7k / 20 s / 5 of 5 | 5 / 38.3k / 19 s / 5 of 5 | 3 / 27.9k / 15 s / **4 of 5** |
| `collapsible` | 17 / 256.0k / 35 s / 5 of 5 | 7 / 56.5k / 19 s / 5 of 5 | 5 / 37.2k / 17 s / 5 of 5 | 4 / 36.0k / 16 s / 5 of 5 |
| `toggle-group` | 17 / 255.0k / 39 s / 5 of 5 | 6.5 / 41.9k / 19 s / **4 of 5** | 5 / 37.1k / 18 s / 5 of 5 | 3 / 26.5k / 14 s / 5 of 5 |
| `popover-confirm` | 16 / 227.0k / 37 s / 5 of 5 | 7 / 65.9k / 30 s / 5 of 5 | 5 / 38.9k / 19 s / 5 of 5 | 9 / 82.1k / 37 s / 5 of 5 |
| `paginated` | 18 / 163.8k / 41 s / 5 of 5 | 8 / 55.0k / 25 s / 5 of 5 | 5 / 35.0k / 20 s / 5 of 5 | 7 / 49.8k / 25 s / 5 of 5 |
| `mix` | 19 / 170.6k / 43 s / 5 of 5 | **0 of 5** | 7 / 49.5k / 23 s / 5 of 5 | 12 / 105.6k / 51 s / 5 of 5 |
| `rename-radio` | 18 / 259.3k / 44 s / 5 of 5 | 6 / 38.9k / 26 s / 5 of 5 | 7 / 53.1k / 24 s / **3 of 5** | 6 / 41.4k / 27 s / 5 of 5 |
| `multi-select` | 20 / 351.1k / 54 s / 5 of 5 | **0 of 5** | 5 / 37.8k / 22 s / 5 of 5 | 4 / 33.8k / 19 s / 5 of 5 |
| `bulk-table` | 17 / 309.6k / 38 s / 5 of 5 | 6 / 62.4k / 22 s / 5 of 5 | 9 / 74.5k / 27 s / 5 of 5 | 4 / 39.8k / 15 s / 5 of 5 |
| `member-dialog` | 18 / 260.1k / 45 s / 5 of 5 | 4 / 35.8k / 18 s / 5 of 5 | 7 / 58.5k / 25 s / 5 of 5 | 5 / 44.5k / 23 s / 5 of 5 |
| `sidebar-table` | 15 / 203.6k / 38 s / 5 of 5 | 7 / 55.0k / 26 s / 5 of 5 | 11 / 83.6k / 27 s / 5 of 5 | **0 of 5** |
| **Correct, all screens** | 74 of 75 | 59 of 75 | 73 of 75 | 68 of 75 |

- **Where a bridge models every part of a screen, it is the cheapest or close to it.** On the original screen both bridges need 2 calls to `aria-batch`'s 5. The Base UI bridge also needs fewer calls on `continue`, `combobox`, `rename-radio`, `bulk-table`, `member-dialog` and `sidebar-table`; `aria-batch` needs fewer on `roles`, `collapsible`, `toggle-group`, `popover-confirm` and `paginated`.
- **Where it does not, it cannot do the task.** The Base UI bridge failed every run on `submenu` and `mix`, where Priya Shah's row menu lists only Remove, and on `multi-select`, where it cannot set a multiple Select; all three are on its spec's deferred list ([§11](spec.md#11-mvp-scope-and-what-is-deferred)). UI SDK's bridge failed every run on `sidebar-table`, where its snapshot holds only Project name, Visibility and Save settings.
- **`aria-batch` finished all but two runs, from the accessibility tree alone.** Against the browser tools it used 18 % of their tokens over all screens and a third of their calls; its median time per screen was 38 to 72 % of theirs. Its two wrong runs, on `rename-radio`, typed the new name into the rename field and then acted on another tab, which unmounted the field before its Rename button was pressed; the agent reported success.
- **The bridges' 2 calls are one call written from the task's words before looking.** When one control differs from what a model expects, as on `continue`, they need a call more, and when the screen holds a part they do not model, no number of calls helps.

Most of the bridges' lead over browser tools comes from the baseline's shape: one action per call, targets only as refs, and the whole tree after every step. A browser tool that batches steps, names targets with where they are, opens what it needs and reports what each step changed closes most of that gap from the accessibility tree alone. What stays out of its reach without the components' help: content that is not rendered (a closed menu's items), actions by intent instead of clicks and animations, state that ARIA does not express, and the page opting in, for example through WebMCP with an `allow` callback.

## What was measured

The task, the prompt and the scoring are [`benchmark.md`](benchmark.md#what-was-measured)'s, unchanged: rename the project, set the visibility, make Priya Shah an admin, remove Tom Becker and confirm, set two Email notifications, save. A run is correct when the page saved exactly once with exactly those changes; the harness checks what the page saved, not what the agent says.

| Arm | Tools the agent gets |
| --- | --- |
| Browser tools | An accessibility snapshot with refs, plus click, type and press, as in `benchmark.md` |
| Bridge | `snapshot`, `query`, `act` from `base-ui-agent-bridge`, on the Base UI screen |
| `aria-batch` | `survey`, `batch`, `snapshot`, `find` from [`harness/aria-batch.mjs`](../benchmarks/agent/harness/aria-batch.mjs), on the Base UI screen |
| UI SDK's bridge | UI SDK's own `snapshot`, `query`, `act`, on the UI SDK screen |

"Tool calls" counts every call including the final `done`. Tokens are what Claude Code reported. Every median is over correct runs only, since a run that gives up is fast and cheap without doing the task; "Correct" says how many of the five that is.

### The tool

`aria-batch` reads only the accessibility tree, acts only through ARIA roles and names, and knows nothing about Base UI or React. It runs no code from the agent.

- `survey`: the current view, then every other tab and every collapsed section, each opened in turn and put back.
- `batch`: steps in order, stopping at the first that fails. Targets are names with where they are in front, like `"Priya Shah > Make admin"` or `"dialog > Remove"`. A scope can be a section, a dialog, a row's text, the disclosure that controls a panel (`aria-controls`), or a table cell's column or row header. A target on another tab, in a collapsed section or in a closed menu on the named row is opened while the step runs, and a menu or list left open is closed first when the target is outside it. `select` takes a list for a select that picks several.
- Each step reports its element's state, what it opened with the items in it, and the rows it changed or removed. After the last step a batch lists the values its steps set, a filled field whose form's submit button was not pressed, and a dialog left open.
- `snapshot` and `find`: the tree, or the lines of it that hold a text.

A failed step returns what is there instead of the target: an open menu or dialog, the row or section the step named, or the page when nothing matches. It also says which steps stay done and which to send again.

It opens only what ARIA says just shows content: tabs, disclosures (`aria-expanded` without `aria-haspopup`), and menus (`aria-haspopup` `"menu"` or `"true"`) inside the row or section a step names. It never opens a dialog trigger, a listbox, grid or tree trigger, or a combobox to look inside, and presses Escape only to close a menu or list, never a dialog. A `select` step opens the dropdown it names. The smoke check covers the dialog trigger.

### The screens

Each is the settings screen with one or two parts changed, built from [`src/screens/adversarial/screen.tsx`](../benchmarks/agent/src/screens/adversarial/screen.tsx) and, with UI SDK's components, [`ui-sdk-screen.tsx`](../benchmarks/agent/src/screens/adversarial/ui-sdk-screen.tsx). [`harness/screens.mjs`](../benchmarks/agent/harness/screens.mjs) does the task on each, in both libraries, with the same plain Playwright steps and checks the save, so every screen can be done and saves exactly what the task asks.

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
| `rename-radio` | The name is text with a Rename project button that opens a field applied by Rename; visibility is a radio group with a description per choice |
| `multi-select` | Each channel's notifications are a multiple Select; removing asks to type the member's name |
| `bulk-table` | Members are a table with row checkboxes and a toolbar of bulk actions |
| `member-dialog` | A member's name opens a dialog with a Role radio group applied by Update member, and a remove button with a nested alert dialog |
| `sidebar-table` | A sidebar of links instead of tabs; notifications are one table of checkboxes named by their row and column |

In Base UI's multi-select Combobox, Escape while the list is closed clears the input and resets the selection to empty, by design ([#4245](https://github.com/mui/base-ui/issues/4245)). An agent that presses Escape after the list has already closed loses the chosen items. The screen check clicks away instead.

## How the runs were made

Base UI screens one at a time, their three arms together; then UI SDK's bridge, three screens at a time:

```sh
cd benchmarks/agent
OUT=results/2026-12-03-adversarial
for name in "" roles continue submenu combobox collapsible toggle-group popover-confirm paginated mix \
  rename-radio multi-select bulk-table member-dialog sidebar-table; do
  s="react-base-ui${name:+-$name}"
  node harness/bench.mjs --headless --runs 5 --arms "$s-browser,$s-agent,$s-aria-batch" --out "$OUT/base-ui/${name:-original}"
done
node harness/bench.mjs --headless --runs 5 --arms "react-ui-sdk-agent,react-ui-sdk-roles-agent,react-ui-sdk-continue-agent" --out "$OUT/ui-sdk/original+roles+continue"
# then the other twelve UI SDK screens, three at a time
```

- **Model:** the alias `sonnet`, which resolved to `claude-sonnet-5-5` in every run (recorded in `results.json`), through Claude Code 2.1.335.
- **Code:** this repo at `0ac2423` with a clean working tree (recorded in `results.json`). Base UI 1.9.0, UI SDK 0.1.0-beta.23, React 19.3.1.
- **Browser:** headless Chromium from Playwright 1.65.1, one 480×900 window per arm, with reduced motion requested (these screens' CSS does not use it).
- **Clean environment:** an environment stripped to `PATH`, `HOME`, `USER`, `LOGNAME`, `TMPDIR` and `SHELL`, and Claude Code run with `--safe-mode`, which drops a personal configuration and keeps the account's sign-in. The flag came from a `claude` wrapper earlier on `PATH`, outside the repo; no harness code changed for it.
- **Concurrency:** three agents at once in every round. No other benchmark, build or install ran on the machine meanwhile.
- **Permissions:** the bridges ran with no `allow` callback, as in `benchmark.md`.

The raw data is in [`benchmarks/agent/results/2026-12-03-adversarial`](../benchmarks/agent/results/2026-12-03-adversarial): a `results.json` per folder, and for each round and arm a `calls.jsonl` with every tool call, its arguments, its timing and the text it returned. An incorrect run's `results.json` entry also holds what the page saved.

## What this does not show

- **A tool built blind.** `aria-batch` was developed while looking at runs on these screens. None of it names a screen, a control or a word from the task, but its numbers here are not out-of-sample.
- **Generality beyond this task.** Fifteen screens, one task, one model, five rounds each.
- **That the bridges cannot be extended.** The Base UI bridge's spec lists submenus, multiple Select and ToggleGroup among the parts it does not model yet ([§11](spec.md#11-mvp-scope-and-what-is-deferred)); its failures here are that list, measured.
- **Speed in general.** Three agents at once on one machine.

## Run it yourself

```sh
bun install
bunx playwright@1.65.1 install chromium
cd benchmarks/agent
node harness/screens.mjs   # no model: does the task on each screen, in both libraries, with plain Playwright
bun run smoke              # no model: opens every arm
node harness/bench.mjs --headless --runs 5 --arms react-base-ui-submenu-agent,react-base-ui-submenu-aria-batch --out "$OUT"
```
