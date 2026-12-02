import { press, setPopupOpen } from "../press"
import { linked, shown } from "../dom"
import { byLinks } from "../marks"
import { popupButtons } from "./button"
import { single } from "./driver"
import type { Driver } from "./driver"

export const dialogPopup = 'dialog[open],:is([role=dialog],[role=alertdialog]):not(dialog,[aria-modal=false])'
export const dialog: Driver = {
  selector: '[aria-haspopup=dialog]',
  group(el) {
    const popup = linked(el)
    const open = popup?.matches(dialogPopup) && shown(popup, { seen: true }) ? popup : undefined
    return {
      ...single(open?.matches('[role=alertdialog]') ? "alert-dialog" : "dialog", el),
      named: open ?? el, trigger: el, popup: open, parts: open ? [el, open] : [el],
    }
  },
  read: ({ popup }) => ({ open: !!popup }),
  buttons: popupButtons,
  text({ popup }, reader) {
    if (!popup) return []
    const links = [...byLinks(popup, "aria-labelledby"), ...byLinks(popup, "aria-describedby")]
    const named = links.map(el => reader.textOf(el)).filter(Boolean)
    const body = reader.textOf(popup, { skip: new Set(links) })
    if (body) named.push(body.length > 1500 ? `${body.slice(0, 1500)}…` : body)
    return named
  },
  actions: { press, setOpen: setPopupOpen },
  popupPress: "buttons",
}
