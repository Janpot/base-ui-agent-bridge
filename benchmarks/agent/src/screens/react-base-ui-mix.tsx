// Adversarial screen: All of the patterns above but the combobox, as one app might combine them.
import { mounter } from "./adversarial/screen"

export const mount = mounter({ role: "submenu", remove: "popover", sections: "collapsible", notification: "toggle", paginate: true })
