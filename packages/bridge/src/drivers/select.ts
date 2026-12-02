import { aria, elements, linked, shown } from "../dom"
import { expanded, item, required, single } from "./driver"
import type { Driver } from "./driver"

export const isMultiple = (el?: Element) => !!el && aria(el, "aria-multiselectable")

export const select: Driver = {
  selector: 'button[role=combobox][aria-haspopup=listbox]',
  group(el) {
    const found = single("select", el)
    const popup = linked(el)
    if (!popup?.matches('[role=listbox]') || !shown(popup, true)) return { ...found, trigger: el }
    return { ...found, trigger: el, popup, parts: [el, popup], members: elements(popup, "[role=option]") }
  },
  read({ anchor }, reader) {
    return {
      value: anchor.hasAttribute("data-placeholder") ? null : reader.textOf(anchor, undefined, true),
      open: expanded(anchor), required: required(anchor),
    }
  },
  items({ members }, reader) {
    return members?.map(el => item(el, reader, aria(el, "aria-selected")))
  },
  actions: ["setValue", "setOpen"],
}
