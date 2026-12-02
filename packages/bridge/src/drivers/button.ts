import { press } from "../press"
import { buttonSelector, elements, linkSelector, popupLink, popupSelector, shown } from "../dom"
import { single } from "./driver"
import type { Driver, Found } from "./driver"

export function popupButtons({ popup }: Found, claimed: ReadonlySet<Element>) {
  if (!popup) return []
  return elements(popup, `${buttonSelector},[role^=menuitem],${linkSelector}`).filter(el => {
    const owner = el.closest(popupSelector)
    // NavigationMenu content is no ARIA popup: it takes what no popup nested in it owns.
    const own = owner === popup || (!popup.matches(popupSelector) && (!owner || !popup.contains(owner)))
    return !claimed.has(el) && own && !el.matches('[role^=menuitem][aria-haspopup=menu]') &&
      (!popupLink(el) || shown(el, { seen: true }))
  })
}
export const button: Driver = {
  selector: buttonSelector,
  group(el) {
    // Base UI internal Dismiss buttons use visuallyHiddenInput.
    if (el.matches('span[role=button][aria-label=Dismiss]') && el.style.clipPath === "inset(50%)" && el.style.width === "1px") return
    return { ...single("button", el), trigger: el }
  },
  read: () => ({}),
  actions: { press },
}
