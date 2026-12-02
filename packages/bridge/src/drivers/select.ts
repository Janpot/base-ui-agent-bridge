import { aria, elements, linked, shown } from "../dom"
import { expanded, item, required, single } from "./driver"
import type { Driver } from "./driver"

export const isMultiple = (el?: Element) => !!el && aria(el, "aria-multiselectable")

export function selectInput(trigger: HTMLElement) {
  // Base UI inserts focus guards and a portal ownership span before the companion when open.
  let next = trigger.nextElementSibling
  while (next?.matches('[data-base-ui-focus-guard],span[aria-owns]')) next = next.nextElementSibling
  if (next instanceof HTMLInputElement && next.type === "text" && next.matches('[aria-hidden=true][tabindex="-1"]')) return next
}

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
