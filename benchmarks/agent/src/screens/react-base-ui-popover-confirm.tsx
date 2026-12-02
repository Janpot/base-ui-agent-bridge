// Adversarial screen: Remove is a button on each row that asks in a Popover, not a menu item and an alert dialog.
import { mounter } from "./adversarial/screen"

export const mount = mounter({ remove: "popover" })
