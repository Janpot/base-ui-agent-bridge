import { disabled } from "../dom"
import type { Reader } from "../dom"
import type { Kind, State } from "../types"

export interface Found {
  kind: Kind
  anchor: HTMLElement
  named?: HTMLElement
  parts: HTMLElement[]
  trigger?: HTMLElement
  popup?: HTMLElement
  members?: HTMLElement[]
}

export interface Item {
  label: string
  value: string
  el: HTMLElement
  selected: boolean
  disabled: boolean
}

export interface Driver {
  selector: string
  group(el: HTMLElement, claimed: ReadonlySet<Element>): Found | undefined
  read(found: Found, reader: Reader): State
  items?(found: Found, reader: Reader): Item[] | undefined
  buttons?(found: Found, claimed: ReadonlySet<Element>): HTMLElement[]
  text?(found: Found, reader: Reader): string[]
  actions: readonly string[]
  gates?(found: Found): HTMLElement[]
}

export const single = (kind: Kind, el: HTMLElement): Found => ({ kind, anchor: el, named: el, parts: [el] })
export const expanded = (el: Element) => el.getAttribute("aria-expanded") === "true"
export const checked = (el: Element) => el.getAttribute("aria-checked") === "mixed" ? "mixed" : el.getAttribute("aria-checked") === "true"
export const required = (el: Element) => (el.hasAttribute("required") || el.getAttribute("aria-required") === "true") || undefined

export function item(el: HTMLElement, reader: Reader, selected: boolean, value?: string): Item {
  const label = reader.nameOf(el)
  return { label, value: value ?? label, el, selected, disabled: disabled(el) }
}
