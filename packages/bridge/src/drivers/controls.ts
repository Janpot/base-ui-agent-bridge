import { accordion } from "./accordion"
import { collapsible } from "./collapsible"
import { dialog } from "./dialog"
import { menu } from "./menu"
import { nativeRadio } from "./native-radio"
import { nativeSelect } from "./native-select"
import { nativeToggle } from "./native-toggle"
import { radio } from "./radio"
import { select } from "./select"
import { tabs } from "./tabs"
import { text } from "./text"
import { toggle } from "./toggle"

export type Kind = "input" | "textarea" | "select" | "switch" | "checkbox" | "radio" | "tabs"
  | "accordion" | "collapsible" | "menu" | "dialog" | "alert-dialog" | "button"

export const controls = [select, tabs, accordion, radio, nativeRadio, toggle, nativeToggle, nativeSelect, text, collapsible, menu, dialog]
