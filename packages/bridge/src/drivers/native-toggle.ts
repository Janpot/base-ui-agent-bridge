import { required, single } from "./driver"
import type { Driver } from "./driver"

export const nativeToggle: Driver = {
  selector: "input[type=checkbox]",
  group: el => single("checkbox", el),
  read({ anchor }) {
    const el = anchor as HTMLInputElement
    return { checked: el.indeterminate ? "mixed" : el.checked, required: required(el) }
  },
  actions: ["setChecked"],
}
