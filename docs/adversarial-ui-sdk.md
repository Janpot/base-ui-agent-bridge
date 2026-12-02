# Adversarial screens with UI SDK's own bridge

The nine screens of [`adversarial.md`](adversarial.md), built with UI SDK 0.1.0-beta.23 instead of Base UI ([`src/screens/adversarial/ui-sdk-screen.tsx`](../benchmarks/agent/src/screens/adversarial/ui-sdk-screen.tsx)), with the same options, task and check. [`harness/screens.mjs`](../benchmarks/agent/harness/screens.mjs) does the task on both libraries' screens with the same plain Playwright script. One arm per screen: UI SDK's own `snapshot`, `query` and `act`.

Run from `a1ac85c` with a clean tree (on the branch `bench/ui-sdk-adversarial`; its benchmark code is the same as this branch's), `claude-sonnet-5-5`, five rounds, three screens per round at once, set up as in `adversarial.md`. The other two columns are from `adversarial.md`'s runs on the Base UI screens. Medians of correct runs: calls / tokens / time / correct.

| Screen | UI SDK bridge, UI SDK screen | Base UI bridge, Base UI screen | `aria-batch`, Base UI screen |
| --- | --- | --- | --- |
| `roles` | 4 / 26.2k / 16 s / **4 of 5** | 4 / 38.7k / 21 s / 5 of 5 | 3 / 22.8k / 16 s / 5 of 5 |
| `continue` | 3 / 23.6k / 13 s / 5 of 5 | 3 / 27.2k / 17 s / 5 of 5 | 5 / 37.2k / 21 s / 5 of 5 |
| `submenu` | 4 / 37.9k / 21 s / 5 of 5 | **0 of 5** | 6 / 43.1k / 23 s / 5 of 5 |
| `combobox` | 3 / 27.9k / 15 s / 5 of 5 | **0 of 5** | 10 / 60.2k / 30 s / 5 of 5 |
| `collapsible` | 4 / 36.3k / 16 s / 5 of 5 | 6 / 52.6k / 23 s / 5 of 5 | 5 / 36.5k / 22 s / 5 of 5 |
| `toggle-group` | 3 / 24.0k / 12 s / 5 of 5 | 8 / 54.0k / 24 s / **3 of 5** | 5 / 36.2k / 21 s / 5 of 5 |
| `popover-confirm` | 11 / 100.0k / 37 s / 5 of 5 | 7.5 / 67.7k / 28 s / **4 of 5** | 5 / 38.0k / 22 s / 5 of 5 |
| `paginated` | 8 / 55.9k / 26 s / 5 of 5 | 8 / 59.8k / 30 s / 5 of 5 | 5 / 33.5k / 20 s / 5 of 5 |
| `mix` | 12 / 96.4k / 42 s / 5 of 5 | **0 of 5** | 6 / 39.8k / 23 s / 5 of 5 |
| **Correct** | **44 of 45** | **27 of 45** | **45 of 45** |

- **UI SDK's bridge models these parts.** Its snapshot lists the submenu, the multi-select combobox, the toggle group, the collapsibles and the popover as components with their state and actions, and it does the task on `submenu`, `combobox`, `collapsible` and `toggle-group` in 3 or 4 calls.
- **Where it costs more, the cost is naming.** On `popover-confirm` and `mix` a row holds both a menu and a popover, so the row's name matches two components, and `"dialog"` does not name a popover; each run recovered, in 11 or 12 calls. Rows on another page (`paginated`) take a search first.
- **The one wrong run** (`roles`, round 1) guessed "Remove" for the dialog's Confirm, recovered, then added its own `expect` checks on rows behind the closed Members tab, which the bridge could not find, and finished without saving.
- **`aria-batch` needs 1 or 2 calls more than UI SDK's bridge on most screens, 7 more on `combobox`, and fewer on `roles` (3 to 4) and where naming costs that bridge:** 5 to 11 on `popover-confirm`, 6 to 12 on `mix`, 5 to 8 on `paginated`.
- **The Base UI bridge's failures are its coverage, not its approach.** The same kind of tool, with components that describe themselves, did these screens.
