import { elements } from "../dom"
import { expanded, item, single } from "./driver"
import type { Driver, Found } from "./driver"
import type { Reader } from "../dom"

const selector = 'button[aria-expanded][data-index]'
const rootOf = (el: HTMLElement) => el.parentElement?.closest('[data-index]')?.parentElement
function items({ members }: Found, reader: Reader) {
  return (members ?? []).map(el => item(el, reader, expanded(el)))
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
  actions: ["open", "close", "toggle"],
}
