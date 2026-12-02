import { setFlag } from "../perform"
import { required, single } from "./driver"
import type { Driver } from "./driver"

export const nativeToggle: Driver = {
  selector: "input[type=checkbox]",
  group: el => single(el.matches("[role=switch]") ? "switch" : "checkbox", el),
  read({ anchor }) {
    const el = anchor as HTMLInputElement
    return { checked: el.indeterminate ? "mixed" : el.checked, required: required(el) }
  },
  actions: { setChecked: setFlag },
}
