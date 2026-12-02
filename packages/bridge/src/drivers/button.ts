import { elements } from "../dom"
import { single } from "./driver"
import type { Driver, Found } from "./driver"

export const buttonSelector = "button,[role=button],input[type=submit],input[type=button]"
export const popupSelector = '[role=menu],[role=dialog],[role=alertdialog],[role=listbox],dialog[open]'
export function popupButtons({ popup }: Found, claimed: ReadonlySet<Element>) {
  return popup ? elements(popup, `${buttonSelector},[role^=menuitem]`).filter(el =>
    !claimed.has(el) && el.closest(popupSelector) === popup &&
    !el.matches('[role^=menuitem][aria-haspopup=menu]')) : []
}
export const button: Driver = {
  selector: buttonSelector,
  group: el => ({ ...single("button", el), trigger: el }),
  read: () => ({}),
  actions: ["press"],
}
