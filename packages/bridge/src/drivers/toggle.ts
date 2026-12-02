import { setFlag } from "../perform"
import { companion } from "../dom"
import { checked, required, single } from "./driver"
import type { Driver } from "./driver"

export const toggle: Driver = {
  selector: ":is([role=switch],[role=checkbox]):not(input[type=checkbox])",
  group(el) {
    const found = single(el.matches("[role=switch]") ? "switch" : "checkbox", el)
    const input = companion(el, "checkbox")
    if (input) found.parts.push(input)
    return found
  },
  read: ({ anchor }) => ({ checked: checked(anchor), required: required(anchor) }),
  gates: found => found.parts,
  actions: { setChecked: setFlag },
}
