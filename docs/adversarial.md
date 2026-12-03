# Adversarial screens: the bridge against a better browser tool

[`benchmark.md`](benchmark.md) measures the bridge against browser tools that do one action per call and answer each with the whole accessibility tree, on the one screen the bridge was built against. This page adds a stronger browser tool, nine screens the bridge was not built against, and five held-out screens neither tool was built against, with the same task and the same check.

## Result

Five rounds per screen. Each cell is the median of correct runs, as tool calls / tokens / time, then how many of the five runs were correct.

| Screen | Browser tools | Bridge | `aria-batch` |
| --- | --- | --- | --- |
| original | 17 / 255.7k / 39 s / 5 of 5 | 2 / 16.3k / 12 s / 5 of 5 | 5 / 37.0k / 21 s / 5 of 5 |
| `roles` | 18 / 228.0k / 43 s / 5 of 5 | 4 / 38.7k / 21 s / 5 of 5 | 3 / 22.8k / 16 s / 5 of 5 |
| `continue` | 17 / 256.0k / 38 s / 5 of 5 | 3 / 27.2k / 17 s / 5 of 5 | 5 / 37.2k / 21 s / 5 of 5 |
| `submenu` | 21 / 361.8k / 54 s / 5 of 5 | **0 of 5** | 6 / 43.1k / 23 s / 5 of 5 |
| `combobox` | 19 / 325.0k / 41 s / 5 of 5 | **0 of 5** | 10 / 60.2k / 30 s / 5 of 5 |
| `collapsible` | 17 / 256.0k / 41 s / 5 of 5 | 6 / 52.6k / 23 s / 5 of 5 | 5 / 36.5k / 22 s / 5 of 5 |
| `toggle-group` | 17 / 255.2k / 42 s / 5 of 5 | 8 / 54.0k / 24 s / **3 of 5** | 5 / 36.2k / 21 s / 5 of 5 |
| `popover-confirm` | 15 / 226.9k / 37 s / 5 of 5 | 7.5 / 67.7k / 28 s / **4 of 5** | 5 / 38.0k / 22 s / 5 of 5 |
| `paginated` | 19 / 178.1k / 42 s / 5 of 5 | 8 / 59.8k / 30 s / 5 of 5 | 5 / 33.5k / 20 s / 5 of 5 |
| `mix` | 21 / 202.9k / 46 s / 5 of 5 | **0 of 5** | 6 / 39.8k / 23 s / 5 of 5 |
| **Correct, all screens** | 50 of 50 | 32 of 50 | 50 of 50 |

- **The bridge is cheapest only on the screens closest to the one it was built against.** On the original screen it needs 2 calls to `aria-batch`'s 5, and on `continue` 3 to 5. On the other screens it does, `aria-batch` needs fewer calls and tokens: 3 to 5 calls to the bridge's 4 to 8.
- **Where it does not, it cannot do the task.** On `submenu`, `combobox` and `mix` it lists Priya Shah's row menu as holding only Remove, since a submenu trigger and a Combobox are outside its model, and in every run the agent stopped without saving. On `toggle-group` it reports toggle buttons without their pressed state; in two runs the agent could not check them and did not save. On `popover-confirm` one run saved with Tom Becker still a member: the popover had closed when the agent switched tabs.
- **`aria-batch` finished every run on every screen,** from the accessibility tree alone, in 3 to 6 calls on all but `combobox` (10). Against the browser tools it used 16 % of their tokens over all screens (10 to 20 % per screen) and a third of their calls.
- **The bridge's 2 calls are one call written from the task's words before looking.** When one control differs from what a model expects, as on `continue`, the bridge needs a call more, and when the screen holds a part it does not model, no number of calls helps.

Most of the bridge's lead over browser tools comes from the baseline's shape: one action per call, targets only as refs, and the whole tree after every step. A browser tool that batches steps, names targets with where they are, opens what it needs and reports what each step changed closes most of that gap from the accessibility tree alone. What stays out of its reach without the components' help: content that is not rendered (a closed menu's items), actions by intent instead of clicks and animations, state that ARIA does not express, and the page opting in, for example through WebMCP with an `allow` callback.

## Held-out screens

`aria-batch` was developed while looking at runs on the ten screens above. To check what carries over, five more screens were written by an agent working in a copy of this branch with `aria-batch`, its runs and these docs removed, and told not to read the git history or other branches. It was asked for valid, realistic Base UI variants that an agent working through the accessibility tree might find unfamiliar, each changing at most two parts, each proven by `screens.mjs`. Nothing in either tool changed after they were written. The existing screens' accessibility trees are unchanged by them.

| Screen | What changes | Browser tools | Bridge | `aria-batch` |
| --- | --- | --- | --- | --- |
| `blind-1` | The name is text with a Rename project button that opens a field committed by Rename; visibility is a radio group | 18 / 291.7k / 42 s / 5 of 5 | 5 / 36.2k / 23 s / 5 of 5 | 7.5 / 51.9k / 24 s / **4 of 5** |
| `blind-2` | Each channel's notifications are a multiple Select; removing asks to type the member's name | 20 / 349.6k / 46 s / 5 of 5 | **0 of 5** | 9 / 60.7k / 30 s / 5 of 5 |
| `blind-3` | Members are a table with row checkboxes and a toolbar of bulk actions | 17 / 308.3k / 37 s / 5 of 5 | 6 / 57.5k / 22 s / 5 of 5 | 9 / 62.1k / 25 s / 5 of 5 |
| `blind-4` | A member's name opens a dialog with a Role radio group applied by Update member, and a remove button with a nested alert dialog | 18 / 258.6k / 42 s / 5 of 5 | 4 / 35.0k / 24 s / 5 of 5 | 8 / 60.6k / 29 s / 5 of 5 |
| `blind-5` | A sidebar of links instead of tabs; notifications are one table of checkboxes named by row and column | 15 / 202.5k / 37 s / 5 of 5 | **0 of 5** | 12 / 87.4k / 30 s / 5 of 5 |
| **Correct** | | 25 of 25 | 15 of 25 | 24 of 25 |

- **The bridge's pattern holds:** it fails where a part is outside its model. On `blind-2` it could not set the multiple Selects; on `blind-5` its snapshot held only Project name, Visibility and Save settings.
- **`aria-batch` did every screen, but costs more on held-out screens than on the ten it was developed on:** 7.5 to 12 calls instead of 3 to 6. Where the bridge works it needs fewer calls and tokens than `aria-batch`, at about the same time. Its one wrong run typed the new name on `blind-1` without pressing Rename, and reported success.
- **Against the browser tools** it used 20 to 30 % of their tokens and half their calls.

So the held-out result is narrower than the table above: a better-shaped accessibility-tree tool finishes what the bridge cannot, at a fraction of today's browser tools' cost, but where the bridge models a screen, the bridge is cheaper.

Run from `c14c028` with a clean tree, three arms per screen as above; raw data in [`results/2026-12-02-blind`](../benchmarks/agent/results/2026-12-02-blind).

The same nine screens built with UI SDK, against UI SDK's own bridge: [`adversarial-ui-sdk.md`](adversarial-ui-sdk.md).

## What was measured

The task, the prompt and the scoring are [`benchmark.md`](benchmark.md#what-was-measured)'s, unchanged: rename the project, set the visibility, make Priya Shah an admin, remove Tom Becker and confirm, set two Email notifications, save. A run is correct when the page saved exactly once with exactly those changes; the harness checks what the page saved, not what the agent says.

| Arm | Tools the agent gets |
| --- | --- |
| Browser tools | An accessibility snapshot with refs, plus click, type and press, as in `benchmark.md` |
| Bridge | `snapshot`, `query`, `act` from `base-ui-agent-bridge` |
| `aria-batch` | `survey`, `batch`, `snapshot`, `find` from [`harness/aria-batch.mjs`](../benchmarks/agent/harness/aria-batch.mjs) |

"Tool calls" counts every call including the final `done`. Tokens are what Claude Code reported. Every median is over correct runs only, since a run that gives up is fast and cheap without doing the task; "Correct" says how many of the five that is.

### The tool

`aria-batch` reads only the accessibility tree, acts only through ARIA roles and names, and knows nothing about Base UI or React. It runs no code from the agent.

- `survey`: the current view, then every other tab and every collapsed section, each opened in turn and put back.
- `batch`: steps in order, stopping at the first that fails. Targets are names with where they are in front, like `"Priya Shah > Make admin"` or `"dialog > Remove"`; a panel is named by the disclosure that controls it (`aria-controls`). A target on another tab, in a collapsed section or in a closed menu on the named row is opened while the step runs, and a menu or list left open is closed first when the target is outside it. Each step reports its element's state, what it opened with the items in it, and the rows it changed or removed, so the model has no need to look again.
- `snapshot` and `find`: the tree, or the lines of it that hold a text.

A failed step returns what is there instead of the target: an open menu or dialog, the row or section the step named, or the page when nothing matches. It also says which steps stay done and which to send again.

It opens only what ARIA says just shows content: tabs, disclosures (`aria-expanded` without `aria-haspopup`), and menus (`aria-haspopup` `"menu"` or `"true"`) inside the row or section a step names. It never opens a dialog trigger, a listbox, grid or tree trigger, or a combobox to look inside, and presses Escape only to close a menu or list, never a dialog. A `select` step opens the dropdown it names. The smoke check covers the dialog trigger.

### The screens

Each is the settings screen with one part changed, built from [`src/screens/adversarial/screen.tsx`](../benchmarks/agent/src/screens/adversarial/screen.tsx). [`harness/screens.mjs`](../benchmarks/agent/harness/screens.mjs) does the task on each with plain Playwright and checks the save, so every screen can be done and saves exactly what the task asks.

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

In Base UI's multi-select Combobox, Escape while the list is closed clears the input and resets the selection to empty, by design ([#4245](https://github.com/mui/base-ui/issues/4245)). An agent that presses Escape after the list has already closed loses the chosen items. The screen check clicks away instead.

## How the runs were made

Browser tools and bridge: one screen at a time, its three arms together (the folder's `aria-batch` runs are superseded by the run below):

```sh
cd benchmarks/agent
OUT=results/2026-12-02-adversarial
for name in "" roles continue submenu combobox collapsible toggle-group popover-confirm paginated mix; do
  s="react-base-ui${name:+-$name}"
  mkdir -p "$OUT/${name:-original}"
  node harness/bench.mjs --headless --runs 5 --arms "$s-browser,$s-agent,$s-aria-batch" --out "$OUT/${name:-original}"
done
```

`aria-batch`: its own run, three screens at a time, into [`results/2026-12-02-aria-batch-v2`](../benchmarks/agent/results/2026-12-02-aria-batch-v2):

```sh
node harness/bench.mjs --headless --runs 5 --arms "react-base-ui-aria-batch,react-base-ui-roles-aria-batch,react-base-ui-continue-aria-batch" --out "$OUT/original+roles+continue"
# then submenu+combobox+collapsible, toggle-group+popover-confirm+paginated, mix
```

- **Model:** the alias `sonnet`, which resolved to `claude-sonnet-5-5` in every run (recorded in `results.json`), through Claude Code 2.1.334.
- **Code:** this repo at `9c484a4` for browser tools and bridge, and at `1a41de1` for `aria-batch`, each with a clean working tree (recorded in `results.json`); only `aria-batch.mjs` and the smoke check differ between them. Base UI 1.9.0, React 19.3.1.
- **Browser:** headless Chromium from Playwright 1.65.1, one 480×900 window per arm.
- **Clean environment:** an environment stripped to `PATH`, `HOME`, `USER`, `LOGNAME`, `TMPDIR` and `SHELL`, and Claude Code run with `--safe-mode`, which drops a personal configuration and keeps the account's sign-in. The flag came from a `claude` wrapper earlier on `PATH`, outside the repo; no harness code changed for it.
- **Concurrency:** three agents at once in every round: a screen's three arms, or three screens' `aria-batch`. No other benchmark, build or install ran on the machine meanwhile.
- **Permissions:** the bridge ran with no `allow` callback, as in `benchmark.md`.

The raw data is in [`benchmarks/agent/results/2026-12-02-adversarial`](../benchmarks/agent/results/2026-12-02-adversarial) and [`2026-12-02-aria-batch-v2`](../benchmarks/agent/results/2026-12-02-aria-batch-v2): a `results.json` per folder, and for each round and arm a `calls.jsonl` with every tool call, its arguments, its timing and the text it returned. An incorrect run's `results.json` entry also holds what the page saved.

## What this does not show

- **A tool built blind.** `aria-batch` was developed while looking at runs on these ten screens. What came from those runs: scoped failure reports, reading `aria-pressed`, scopes from `aria-controls`, closing a menu in the way, and reporting what a step opened and changed. None names a screen, a control or a word from the task, but the screens were not held out from its development; the five [held-out screens](#held-out-screens) were.
- **Generality beyond this task.** Fifteen screens, one task, one model, five rounds each.
- **That the bridge cannot be extended.** Its spec lists submenus, Combobox and ToggleGroup among the parts it does not model yet ([§11](spec.md#11-mvp-scope-and-what-is-deferred)). The failures here are that list, measured.
- **Speed in general.** Three arms at once on one machine.

## Run it yourself

```sh
bun install
bunx playwright@1.65.1 install chromium
cd benchmarks/agent
node harness/screens.mjs   # no model: does the task on each new screen with plain Playwright
bun run smoke              # no model: opens every arm
node harness/bench.mjs --headless --runs 5 --arms react-base-ui-submenu-agent,react-base-ui-submenu-aria-batch --out "$OUT"
```
