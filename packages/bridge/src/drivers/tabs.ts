import { elements, panelOf } from "../dom"
import { setItem } from "../perform"
import { item, single } from "./driver"
import type { Driver, Found } from "./driver"
import type { Reader } from "../dom"

function items({ members }: Found, reader: Reader) {
  return members!.map(el => item(el, reader, el.getAttribute("aria-selected") === "true"))
}
export const tabs: Driver = {
  selector: "[role=tablist]",
  group(el) {
    const members = elements(el, "[role=tab]").filter(tab => tab.closest("[role=tablist]") === el)
    return { ...single("tabs", el), members, parts: [el, ...members] }
  },
  read: (found, reader) => ({ value: items(found, reader).find(each => each.selected)?.value ?? null }),
  items,
  actions: { setValue: setItem },
  panels: { find: panelOf, state: "aria-selected", enter: "setValue" },
}
