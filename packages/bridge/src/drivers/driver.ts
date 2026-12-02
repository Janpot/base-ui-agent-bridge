import { aria, companion, disabled, panelOf } from "../dom"
import type { Dispatch } from "../dispatch"
import type { Entry } from "../scan"
import type { Reader } from "../dom"
import type { AgentStep, Kind, State } from "../types"

export interface Found {
  kind: Kind
  anchor: HTMLElement
  named?: HTMLElement
  parts: HTMLElement[]
  trigger?: HTMLElement
  popup?: HTMLElement
  members?: HTMLElement[]
  privateParts?: HTMLElement[]
}

export interface Item {
  label: string
  value: string
  el: HTMLElement
  selected: boolean
  disabled: boolean
}

export type PerformOptions = { scoped?: AgentStep; originalRef?: string; matched?: HTMLElement; restoreLookup?: () => Promise<void> }
export type Perform = (ctx: Dispatch, entry: Entry, action: string, args: unknown[], options?: PerformOptions) =>
  Promise<string | (() => string) | void>

export interface ItemPanels {
  find: typeof panelOf
  state: "aria-selected" | "aria-expanded"
  enter: string
  exit?: string
  explicitOnly?: true
}

export const expandingPanels: ItemPanels = { find: panelOf, state: "aria-expanded", enter: "open", exit: "close" }
export const radioItem = { rememberValue: true, gate: (el: HTMLElement) => companion(el, "radio") }

export interface Driver {
  selector: string
  group(el: HTMLElement, claimed: ReadonlySet<Element>): Found | undefined
  read(found: Found, reader: Reader): State
  items?(found: Found, reader: Reader): Item[] | undefined
  buttons?(found: Found, claimed: ReadonlySet<Element>): HTMLElement[]
  text?(found: Found, reader: Reader): string[]
  actions: Readonly<Record<string, Perform>>
  restrictActions?(found: Found): readonly string[] | undefined
  aliases?: Readonly<Record<string, { requires: string; perform: Perform }>>
  panels?: ItemPanels
  popupPress?: "buttons" | "menu-items"
  item?: { rememberValue: boolean; gate(el: HTMLElement): HTMLElement | undefined }
  gates?(found: Found): HTMLElement[]
}

export const single = (kind: Kind, el: HTMLElement): Found => ({ kind, anchor: el, named: el, parts: [el] })
export const expanded = (el: Element) => aria(el, "aria-expanded")
export const checked = (el: Element) => el.getAttribute("aria-checked") === "mixed" ? "mixed" : aria(el, "aria-checked")
export const required = (el: Element) => (el.hasAttribute("required") || aria(el, "aria-required")) || undefined

export function item(el: HTMLElement, reader: Reader, selected: boolean, value?: string): Item {
  const label = reader.nameOf(el)
  return { label, value: value ?? label, el, selected, disabled: disabled(el) }
}
