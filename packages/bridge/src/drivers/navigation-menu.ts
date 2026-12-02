import { elements, linked, shown } from "../dom"
import type { Reader } from "../dom"
import { navigationTrigger } from "../marks"
import * as msg from "../messages"
import { setItem } from "../perform"
import { press } from "../press"
import { popupButtons } from "./button"
import { expanded, expandingPanels, item, single } from "./driver"
import type { Driver, Found } from "./driver"

const listOf = (trigger: HTMLElement) => trigger.closest<HTMLElement>("ul,ol,[role=list]") ?? trigger.parentElement!.parentElement!
function items({ members }: Found, reader: Reader) {
  return members!.map(el => item(el, reader, expanded(el)))
}

export const navigationMenu: Driver = {
  selector: navigationTrigger,
  group(el) {
    const list = listOf(el)
    const members = elements(list, navigationTrigger).filter(trigger => listOf(trigger) === list)
    const root = list.parentElement?.matches("nav,[role=navigation]") ? list.parentElement : list
    const trigger = members.find(expanded)
    const linkedPopup = trigger && linked(trigger)
    const popup = linkedPopup && shown(linkedPopup, { seen: true }) ? linkedPopup : undefined
    return { ...single("navigation-menu", root), members, trigger: trigger ?? members[0], popup,
      parts: popup ? [root, ...members, popup] : [root, ...members] }
  },
  read: (found, reader) => {
    const selected = items(found, reader).find(each => each.selected)
    return { value: selected?.value ?? null, open: !!selected }
  },
  items,
  buttons: popupButtons,
  actions: {
    setValue: setItem,
    close: (ctx, entry, action, args) => !args.length && !entry.state.open ? Promise.resolve()
      : setItem(ctx, entry, action, args.length ? args : [entry.state.value]),
    press,
    setOpen: (ctx, entry, action, args) => {
      const [open, label] = args
      if (typeof open !== "boolean") msg.fail(msg.boolType(entry, action, open))
      if (label === undefined) msg.fail(msg.itemRequired(entry, action))
      return setItem(ctx, entry, action, args)
    },
  },
  panels: { ...expandingPanels, enter: "setValue", explicitOnly: true },
  popupPress: "buttons",
}
