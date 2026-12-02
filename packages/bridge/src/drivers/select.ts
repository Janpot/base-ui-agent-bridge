import { selectValue } from "../perform"
import { setPopupOpen } from "../press"
import { aria, elements, isMultipleSelect, linked, shown } from "../dom"
import { expanded, item, required, single } from "./driver"
import type { Driver } from "./driver"

export const select: Driver = {
  selector: 'button[role=combobox][aria-haspopup=listbox]',
  group(el) {
    const found = single("select", el)
    const popup = linked(el)
    if (!popup?.matches('[role=listbox]') || !shown(popup, { seen: true })) return { ...found, trigger: el }
    return { ...found, trigger: el, popup, parts: [el, popup], members: elements(popup, "[role=option]") }
  },
  read({ anchor }, reader) {
    return {
      value: anchor.hasAttribute("data-placeholder") ? null : reader.textOf(anchor, { own: true }),
      open: expanded(anchor), required: required(anchor),
    }
  },
  items({ members }, reader) {
    return members?.map(el => item(el, reader, aria(el, "aria-selected")))
  },
  actions: { setValue: selectValue, setOpen: setPopupOpen },
  restrictActions: ({ popup }) => isMultipleSelect(popup) ? ["setOpen"] : undefined,
}
