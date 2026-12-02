// Adversarial screen: Each channel's notifications as a ToggleGroup of pressed buttons instead of switches.
import { mounter } from "./adversarial/screen"

export const mount = mounter({ notification: "toggle" })
