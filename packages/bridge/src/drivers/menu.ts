import { press, setPopupOpen } from "../press"
import { elements, linked, shown } from "../dom"
import { byLinks } from "../marks"
import { popupButtons } from "./button"
import { expanded, single } from "./driver"
import type { Driver } from "./driver"

export const menu: Driver = {
  selector: '[aria-haspopup=menu]:not([role^=menuitem])',
  group(el) {
    const popup = linked(el)?.closest<HTMLElement>("[role=menu]") ??
      elements(el.ownerDocument, "[role=menu]").find(menu => byLinks(menu, "aria-labelledby").includes(el))
    const found = { ...single("menu", el), trigger: el }
    return popup && shown(popup, { seen: true }) ? { ...found, popup, parts: [el, popup] } : found
  },
  read: ({ anchor, popup }) => ({ open: expanded(anchor) || !!popup }),
  buttons: popupButtons,
  actions: { press, setOpen: setPopupOpen },
  popupPress: "menu-items",
}
