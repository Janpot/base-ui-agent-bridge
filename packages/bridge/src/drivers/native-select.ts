import { item, required, single } from "./driver"
import type { Driver } from "./driver"

export const nativeSelect: Driver = {
  selector: "select:not([multiple])",
  group: el => single("select", el),
  read({ anchor }, reader) {
    const select = anchor as HTMLSelectElement
    const option = select.selectedOptions[0]
    const value = !option || reader.marks.hidden(option) ? null : reader.marks.privateText(option) ? "[redacted]" : option.label
    return { value, required: required(select) }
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
