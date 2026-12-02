import { setItem } from "../perform"
import type { Reader } from "../dom"
import { item, required, single } from "./driver"
import type { Driver } from "./driver"

const labelOf = (option: HTMLOptionElement, reader: Reader) =>
  option.getAttribute("label") ?? reader.textOf(option, { own: true })

export const nativeSelect: Driver = {
  selector: "select:not([multiple])",
  group: el => single("select", el),
  read({ anchor }, reader) {
    const select = anchor as HTMLSelectElement
    const option = select.selectedOptions[0]
    const value = !option || reader.marks.hidden(option) ? null : reader.marks.privateText(option) ? "[redacted]" : labelOf(option, reader)
    return { value, required: required(select) }
  },
  items({ anchor }, reader) {
    return [...(anchor as HTMLSelectElement).options].map(option => {
      const markedText = !option.hasAttribute("value") && [...option.querySelectorAll("*")]
        .some(el => reader.marks.hidden(el) || reader.marks.privateText(el))
      return {
        ...item(option, reader, option.selected, markedText ? reader.textOf(option, { own: true }) : option.value),
        label: labelOf(option, reader).trim().slice(0, 80),
        disabled: option.disabled || (option.parentElement instanceof HTMLOptGroupElement && option.parentElement.disabled),
      }
    })
  },
  actions: { setValue: setItem },
}
