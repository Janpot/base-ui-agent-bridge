import { item, required, single } from "./driver"
import type { Driver } from "./driver"

export const nativeSelect: Driver = {
  selector: "select:not([multiple])",
  group: el => single("select", el),
  read({ anchor }) {
    const select = anchor as HTMLSelectElement
    return { value: select.selectedOptions[0]?.label ?? null, required: required(select) }
  },
  items({ anchor }, reader) {
    return [...(anchor as HTMLSelectElement).options].map(option => ({
      ...item(option, reader, option.selected, option.value),
      label: option.label.trim().slice(0, 80),
      disabled: option.disabled || (option.parentElement instanceof HTMLOptGroupElement && option.parentElement.disabled),
    }))
  },
  actions: ["setValue"],
}
