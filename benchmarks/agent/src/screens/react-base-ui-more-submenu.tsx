// Held out: Remove through the row menu's More submenu, "Remove member…", confirmed with Delete.
import { mounter } from "./adversarial/screen"

export const mount = mounter({ remove: "submenu", confirm: "Delete" })
