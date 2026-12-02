# Adversarial screens: predictions, written before the runs

The bridge was built against UI SDK's settings screen and the call a model sends for its task. These screens keep that task and its check, and change one part to a Base UI pattern the bridge's spec lists as not modelled (§11), or to a common list pattern. `harness/screens.mjs` does the task on each with plain Playwright and checks the save, so every screen can be done.

Arms per screen: simple browser tools (control), the bridge, and `aria-batch-survey-focus` (accessibility tree only, survey with focus words, then batches). Neither tool was changed for these screens. Five rounds each, one screen at a time.

| Screen | Change | Bridge, predicted | `aria-batch-survey-focus`, predicted |
| --- | --- | --- | --- |
| `continue` | The remove dialog's button says Continue | 3 calls: its usual "Remove" misses once | 4 calls: "Confirm" misses once, as on the original |
| `submenu` | Role through ⋯ › Change role ▸ Admin / Member | 4+ calls; may fail: submenus are not modelled | 3 to 5: the survey lists Change role but not the submenu |
| `combobox` | Role through an Admins multi-select combobox | Likely fails: Combobox inputs are excluded | 3: fill the combobox, pick the option |
| `collapsible` | Notifications in Collapsibles, not an Accordion | 3: a Collapsible is not looked behind, so "Email > …" misses once | 3 |
| `toggle-group` | Notifications as ToggleGroup buttons, not switches | 2 to 3: toggles are buttons it can press | 3 |
| `popover-confirm` | Remove is a row button that asks in a Popover | 2 to 3: a Popover lists as a dialog | 3 to 4 |
| `paginated` | 8 members a page, Search members field | 3 to 5: rows on other pages are not rendered | 3 to 5: the survey shows page 1 only |
| `mix` | Submenu, popover, collapsible, toggles, pagination | Likely fails or 6+ calls | 5 to 7 |

Found while building, before any agent ran: in Base UI 1.9's multi-select Combobox, Escape after choosing an item clears the whole selection. The survey reads the combobox without opening it, so it does not press Escape there; an agent that presses Escape to close the list loses the admins.

## Results, first run

Medians of 5 runs, `results/2026-12-02-adversarial/`. Calls / tokens / time / correct. Every median counts correct runs only, since a run that gives up is fast and cheap without doing the task; "–" when no run was correct (`node harness/report.mjs <dir>`).

| Screen | Simple browser tools | Bridge | `aria-batch-survey-focus` | Prediction held? |
| --- | --- | --- | --- | --- |
| `continue` | not run | 3 / 27.2k / 20 s / 5 of 5 | 4 / 35.8k / 24 s / 5 of 5 | Yes, both |
| `submenu` | 21 / 392k / 48 s / 5 of 5 | – / – / – / **0 of 5** | 9 / 94.3k / 34 s / 5 of 5 | Bridge yes ("may fail"); mine took 9, not 3 to 5 |
| `combobox` | 19 / 324k / 41 s / 5 of 5 | – / – / – / **0 of 5** | 7 / 60.1k / 32 s / 5 of 5 | Bridge yes; mine took 7, not 3 |
| `collapsible` | 17 / 256k / 41 s / 5 of 5 | 8 / 64.2k / 30 s / 5 of 5 | 9 / 88.1k / 35 s / 5 of 5 | No: both much worse than 3 |
| `toggle-group` | 18 / 233k / 42 s / 5 of 5 | 9 / 59.1k / 26 s / **2 of 5** | 4 / 35.7k / 21 s / 5 of 5 | Bridge no: predicted 2 to 3 calls and success |
| `popover-confirm` | 15 / 188k / 38 s / 5 of 5 | 9 / 83.0k / 32 s / 5 of 5 | 4 / 39.1k / 22 s / 5 of 5 | Bridge no (9, not 2 to 3); mine yes |
| `paginated` | 18 / 151k / 40 s / 5 of 5 | 9 / 61.0k / 29 s / 5 of 5 | 13 / 67.5k / 32 s / 5 of 5 | Both worse than 3 to 5 |
| `mix` | 19 / 170k / 40 s / 5 of 5 | – / – / – / **0 of 5** | 18 / 134k / 46 s / 5 of 5 | Bridge yes; mine far worse than 5 to 7 |

Why the bridge failed: in every failed run it saved nothing and said why.

- `submenu`, `mix`: it lists Priya's menu as `Buttons: Remove`. The Change role submenu trigger is not in its model, so the role cannot be set.
- `combobox`: the Admins combobox is not in its model; the agent sees only Priya's menu with Remove.
- `toggle-group`: toggles are plain buttons to it, with no pressed state. The agent pressed them but could not check their values, and stopped rather than save (3 of 5 runs).

Where `aria-batch-survey-focus` spent calls: a failed step returned the whole page tree, and the model had to find its way from there.

- `collapsible`: "Email > Deploy failures" failed because a Collapsible panel is not a labelled container; it fell back to separate clicks.
- `submenu`: picking Admin left the parent menu open, and two batches failed on "a popup is open" before Escape twice closed it.
- `paginated`: Tom is on another page; `find`, `snapshot` and the search field took 13 calls.
- Every screen: the "dialog > Confirm" guess missed once, as on the original screen.
