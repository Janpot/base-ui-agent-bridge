import { navigationTrigger } from "../marks"
import { setFlag } from "../perform"
import { expanded, single } from "./driver"
import type { Driver } from "./driver"

export const collapsible: Driver = {
  selector: `button[aria-expanded]:not([aria-haspopup],${navigationTrigger})`,
  group: el => ({ ...single("collapsible", el), trigger: el }),
  read: ({ anchor }) => ({ open: expanded(anchor) }),
  actions: { setOpen: setFlag },
  aliases: { press: { requires: "setOpen", perform: setFlag } },
}
