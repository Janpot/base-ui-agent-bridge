# Held-out screens

Five screens written before the second version of `aria-batch` and kept out of its development. The second version is built only against the ten screens in [`adversarial.md`](adversarial.md); these five measure whether its changes generalise or only fit those ten.

| Screen | What changes |
| --- | --- |
| `disclosure-checkbox` | Notifications in hand-built disclosures (`aria-expanded`, `aria-controls`, a hidden panel), with checkboxes |
| `more-submenu` | Remove through the row menu's More submenu, "Remove member…", confirmed with Delete |
| `visibility-combobox` | Visibility as a filterable single-select combobox |
| `edit-dialog` | The role is set in an "Edit <name>" dialog with a Role select and a Done button |
| `held-out-mix` | All of the above together |

## Predictions, written before any agent ran on these screens

| Screen | Bridge | `aria-batch` v1 | `aria-batch` v2 |
| --- | --- | --- | --- |
| `disclosure-checkbox` | Likely works: checkboxes and a disclosure it can recognise by `aria-expanded`; may need a call to open the section | 8 to 12: "Email > …" fails as on `collapsible` | 5 to 8, if scopes from `aria-controls` work |
| `more-submenu` | Likely fails, or costs many calls: submenus are not modelled | 8 to 12 | 6 to 9 |
| `visibility-combobox` | Likely fails: Combobox inputs are excluded | 8 to 10 | 5 to 8 |
| `edit-dialog` | Unsure: a Select inside a dialog opened by a button | 8 to 12 | 6 to 9 |
| `held-out-mix` | Fails | 12 to 16 | 8 to 12 |

The v1 and bridge runs on these screens happen before v2 is written; their traces are not read until v2 is frozen.
