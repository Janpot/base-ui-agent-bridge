import { setFlag } from "../perform"
import { expanded, single } from "./driver"
import type { Driver } from "./driver"

export const collapsible: Driver = {
  selector: "button[aria-expanded]:not([aria-haspopup])",
  group: el => ({ ...single("collapsible", el), trigger: el }),
  read: ({ anchor }) => ({ open: expanded(anchor) }),
  actions: { setOpen: setFlag, press: setFlag },
}
