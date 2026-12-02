# Adversarial screens: the bridge against a better browser tool

[`benchmark.md`](benchmark.md) measures the bridge against browser tools that do one action per call and answer each with the whole accessibility tree, on the one screen the bridge was built against. This page adds a stronger browser tool and nine screens the bridge was not built against, with the same task and the same check.

## Result

Five rounds per screen. Each cell is the median of correct runs, as tool calls / tokens / time, then how many of the five runs were correct.

| Screen | Browser tools | Bridge | `aria-batch` |
| --- | --- | --- | --- |
| original | 17 / 255.7k / 39 s / 5 of 5 | 2 / 16.3k / 12 s / 5 of 5 | 9 / 71.1k / 30 s / 5 of 5 |
| `roles` | 18 / 228.0k / 43 s / 5 of 5 | 4 / 38.7k / 21 s / 5 of 5 | 3 / 22.3k / 17 s / 5 of 5 |
| `continue` | 17 / 256.0k / 38 s / 5 of 5 | 3 / 27.2k / 17 s / 5 of 5 | 7 / 51.2k / 26 s / 5 of 5 |
| `submenu` | 21 / 361.8k / 54 s / 5 of 5 | **0 of 5** | 12 / 107.8k / 34 s / 5 of 5 |
| `combobox` | 19 / 325.0k / 41 s / 5 of 5 | **0 of 5** | 10 / 93.8k / 30 s / 5 of 5 |
| `collapsible` | 17 / 256.0k / 41 s / 5 of 5 | 6 / 52.6k / 23 s / 5 of 5 | 12 / 90.5k / 35 s / 5 of 5 |
| `toggle-group` | 17 / 255.2k / 42 s / 5 of 5 | 8 / 54.0k / 24 s / **3 of 5** | 8 / 62.0k / 28 s / 5 of 5 |
| `popover-confirm` | 15 / 226.9k / 37 s / 5 of 5 | 7.5 / 67.7k / 28 s / **4 of 5** | 12 / 96.4k / 32 s / 5 of 5 |
| `paginated` | 19 / 178.1k / 42 s / 5 of 5 | 8 / 59.8k / 30 s / 5 of 5 | 12 / 80.6k / 33 s / 5 of 5 |
| `mix` | 21 / 202.9k / 46 s / 5 of 5 | **0 of 5** | 12 / 75.6k / 31 s / 5 of 5 |
| **Correct, all screens** | 50 of 50 | 32 of 50 | 50 of 50 |

- **Where the bridge models every part of a screen, it costs the least.** On the original screen it needs 2 calls to `aria-batch`'s 9, and on the other screens it does there, 3 to 8 to `aria-batch`'s 7 to 12. On `roles`, where the controls are the ones a model guesses, `aria-batch` needs fewer.
- **Where it does not, it cannot do the task.** On `submenu`, `combobox` and `mix` it lists Priya Shah's row menu as holding only Remove, since a submenu trigger and a Combobox are outside its model, and in every run the agent stopped without saving. On `toggle-group` it reports toggle buttons without their pressed state; in two runs the agent could not check them and did not save. On `popover-confirm` one run saved with Tom Becker still a member: the popover had closed when the agent switched tabs.
- **`aria-batch` finished every run on every screen,** from the accessibility tree alone. Against the browser tools it used 30 % of their tokens over all screens (10 to 45 % per screen) and about half their calls.
- **The bridge's 2 calls are one call written from the task's words before looking.** When one control differs from what a model expects, as on `continue`, the bridge needs a call more, and when the screen holds a part it does not model, no number of calls helps.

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
- `batch`: steps in order, stopping at the first that fails. Targets are names with where they are in front, like `"Priya Shah > Make admin"` or `"dialog > Remove"`. A target on another tab, in a collapsed section or in a closed menu on the named row is opened while the step runs.
- `snapshot` and `find`: the tree, or the lines of it that hold a text.

A failed step returns what is there instead of the target: an open menu or dialog, the row or section the step named, or the page when nothing matches. It also says which steps stay done and which to send again.

It opens only what ARIA says just shows content: tabs, disclosures (`aria-expanded` without `aria-haspopup`), and menus (`aria-haspopup` `"menu"` or `"true"`) inside the row or section a step names. It never opens a dialog trigger, a listbox, grid or tree trigger, or a combobox to look inside, and presses Escape only to close a menu it opened. A `select` step opens the dropdown it names. The smoke check covers the dialog trigger.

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

One screen at a time, its three arms together:

```sh
cd benchmarks/agent
OUT=results/2026-12-02-adversarial
for name in "" roles continue submenu combobox collapsible toggle-group popover-confirm paginated mix; do
  s="react-base-ui${name:+-$name}"
  mkdir -p "$OUT/${name:-original}"
  node harness/bench.mjs --headless --runs 5 --arms "$s-browser,$s-agent,$s-aria-batch" --out "$OUT/${name:-original}"
done
```

- **Model:** the alias `sonnet`, which resolved to `claude-sonnet-5-5` in every run (recorded in `results.json`), through Claude Code 2.1.334.
- **Code:** this repo at `9c484a4` with a clean working tree (recorded in `results.json`). Base UI 1.9.0, React 19.3.1.
- **Browser:** headless Chromium from Playwright 1.65.1, one 480×900 window per arm.
- **Clean environment:** an environment stripped to `PATH`, `HOME`, `USER`, `LOGNAME`, `TMPDIR` and `SHELL`, and Claude Code run with `--safe-mode`, which drops a personal configuration and keeps the account's sign-in. The flag came from a `claude` wrapper earlier on `PATH`, outside the repo; no harness code changed for it.
- **Concurrency:** the three arms of a screen start together in each round; screens run one after another. No other benchmark, build or install ran on the machine meanwhile.
- **Permissions:** the bridge ran with no `allow` callback, as in `benchmark.md`.

The raw data is in [`benchmarks/agent/results/2026-12-02-adversarial`](../benchmarks/agent/results/2026-12-02-adversarial): a `results.json` per screen, and for each round and arm a `calls.jsonl` with every tool call, its arguments, its timing and the text it returned. An incorrect run's `results.json` entry also holds what the page saved.

## What this does not show

- **A tool built blind.** `aria-batch` was developed while looking at the original screen and at earlier runs on these screens. Two changes came from those runs: scoped failure reports, and reading `aria-pressed` for toggle buttons. Neither names a screen, a control or a word from the task. The screens themselves were written before either tool ran on them, and neither tool changed for a screen's own content.
- **Generality beyond this task.** Ten screens, one task, one model, five rounds each.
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
