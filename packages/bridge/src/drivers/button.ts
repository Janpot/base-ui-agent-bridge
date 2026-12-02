import { press } from "../press"
import { elements, popupSelector } from "../dom"
import { single } from "./driver"
import type { Driver, Found } from "./driver"

const buttonSelector = "button,[role=button],input[type=submit],input[type=button]"
export function popupButtons({ popup }: Found, claimed: ReadonlySet<Element>) {
  return popup ? elements(popup, `${buttonSelector},[role^=menuitem]`).filter(el =>
    !claimed.has(el) && el.closest(popupSelector) === popup &&
    !el.matches('[role^=menuitem][aria-haspopup=menu]')) : []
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
