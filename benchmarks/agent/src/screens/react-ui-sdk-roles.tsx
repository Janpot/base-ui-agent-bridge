// A Role select and a Remove button on each row, and a Confirm button in the dialog: the controls a model guesses when it plans without looking.
import { mounter } from "./adversarial/ui-sdk-screen"

export const mount = mounter({ role: "select", remove: "button", confirm: "Confirm" })
