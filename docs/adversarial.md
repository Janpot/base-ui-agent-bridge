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
