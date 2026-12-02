import { elements } from "../dom"
import { openItems, setItem } from "../perform"
import { expanded, expandingPanels, item, single } from "./driver"
import type { Driver, Found } from "./driver"
import type { Reader } from "../dom"

const selector = 'button[aria-expanded][data-index]'
function rootOf(trigger: HTMLElement) {
  const index = trigger.getAttribute("data-index")
  let item = trigger.parentElement?.closest<HTMLElement>("[data-index]")
  if (!item || item.getAttribute("data-index") !== index) return
  // Base UI puts the item's index on both its header and its item wrapper.
  while (item.parentElement?.getAttribute("data-index") === index) item = item.parentElement
  return item.parentElement
}
function items({ members }: Found, reader: Reader) {
  return members!.map(el => item(el, reader, expanded(el)))
}
export const accordion: Driver = {
  selector,
  group(el) {
    const root = rootOf(el)
    if (!root) return
    const members = elements(root, selector).filter(trigger => rootOf(trigger) === root)
    return { ...single("accordion", root), members, parts: [root, ...members] }
  },
  read: (found, reader) => ({ value: items(found, reader).filter(each => each.selected).map(each => each.value) }),
  items,
  actions: { open: setItem, close: setItem, toggle: setItem },
  aliases: { setValue: { requires: "open", perform: openItems } },
  panels: expandingPanels,
}
