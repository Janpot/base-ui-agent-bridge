import { linkSelector } from "../dom"
import { press } from "../press"
import { single } from "./driver"
import type { Driver } from "./driver"

export const link = {
  selector: linkSelector,
  group: el => ({ ...single("link", el), trigger: el }),
  read: () => ({}),
  actions: { press },
} satisfies Driver
