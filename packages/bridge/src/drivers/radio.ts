import { setItem } from "../perform"
import { companion, elements } from "../dom"
import { checked, item, radioItem, required, single } from "./driver"
import type { Driver, Found } from "./driver"
import type { Reader } from "../dom"

function items({ members }: Found, reader: Reader) {
  return members!.map(el => {
    const input = companion(el, "radio")
    return item(el, reader, checked(el) === true, input?.value)
  })
}

export const radio: Driver = {
  selector: "[role=radiogroup]",
  group(el) {
    const members = elements(el, "[role=radio]").filter(child => child.closest("[role=radiogroup]") === el)
    return { ...single("radio", el), members, parts: [el, ...members.flatMap(member => [member, companion(member, "radio") ?? member])] }
  },
  read: (found, reader) => ({ value: items(found, reader).find(each => each.selected)?.value ?? null, required: required(found.anchor) }),
  items,
  actions: { setValue: setItem },
  item: radioItem,
}
