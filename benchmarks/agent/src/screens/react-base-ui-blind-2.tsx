// Each channel's notifications as a multiple select; removal confirmed by typing the name.
import { mounter } from "./adversarial/screen"

export const mount = mounter({ notification: "select", remove: "typed" })
