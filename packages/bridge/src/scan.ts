import { backdrops, elements, guarded, Reader, shown } from "./dom"
import { Marks, portalOf } from "./marks"
import { identity, rowOf, sectionsOf } from "./describe"
import { accordion } from "./drivers/accordion"
import { button } from "./drivers/button"
import { collapsible } from "./drivers/collapsible"
import { dialog, dialogPopup } from "./drivers/dialog"
import { single } from "./drivers/driver"
import type { Driver, Found, Item } from "./drivers/driver"
import { menu } from "./drivers/menu"
import { nativeRadio } from "./drivers/native-radio"
import { nativeSelect } from "./drivers/native-select"
import { nativeToggle } from "./drivers/native-toggle"
import { radio } from "./drivers/radio"
import { isMultiple, select } from "./drivers/select"
import { tabs } from "./drivers/tabs"
import { text } from "./drivers/text"
import { toggle } from "./drivers/toggle"
import { compact } from "./text"
import type { State } from "./types"

const controls = [select, tabs, accordion, radio, nativeRadio, toggle, nativeToggle, nativeSelect, text, collapsible, menu, dialog]
export interface Entry {
  found: Found
  driver: Driver
  ref: string
  label?: string
  placeholderName?: string
  row?: Element
  rowText?: string
  sections: string[]
  state: State
  items?: Item[]
  allItems?: Item[]
  allButtons: HTMLElement[]
  buttons: { el: HTMLElement; label: string }[]
  text: string[]
  actions: readonly string[]
  gates: HTMLElement[]
  confirm?: string
  disabled: boolean
  covered: boolean
  secret: boolean
  hidden: boolean
  listed: boolean
  reader: Reader
}

type Identity = { node: WeakRef<HTMLElement>; ref: string; key: string }
export class Scanner {
  private count = 0
  private cached?: Entry[]
  private readonly refs = new WeakMap<HTMLElement, string>()
  private readonly identities = new Map<string, Identity>()
  private readonly retired = new Map<string, string[]>()
  private readonly seen = new WeakSet<HTMLElement>()
  private readonly secrets = new WeakSet<HTMLElement>()

  scan(fresh = false) {
    if (!fresh && this.cached) return this.cached
    const doc = document
    const marks = new Marks(doc)
    const reader = new Reader(marks)
    const claimed = new Set<Element>()
    const found: { driver: Driver; found: Found; buttons: HTMLElement[] }[] = []
    const claim = (driver: Driver, group: Found) => {
      if (claimed.has(group.anchor) || group.anchor.matches('[aria-hidden=true]')) return
      for (const part of group.parts) claimed.add(part)
      for (const member of group.members ?? []) claimed.add(member)
      found.push({ driver, found: group, buttons: [] })
    }
    const pass = (driver: Driver) => {
      for (const el of elements(doc, driver.selector)) {
        if (claimed.has(el) || el.matches('[aria-hidden=true]')) continue
        const group = driver.group(el, claimed)
        if (group) claim(driver, group)
      }
    }
    controls.forEach(pass)
    for (const popup of elements(doc, dialogPopup)) {
      if (shown(popup, true)) claim(dialog, {
        ...single(popup.matches('[role=alertdialog]') ? "alert-dialog" : "dialog", popup), popup,
      })
    }
    for (const group of found) {
      group.buttons = group.driver.buttons?.(group.found, claimed) ?? []
      for (const el of group.buttons) claimed.add(el)
    }
    pass(button)

    for (const { found: group } of found) {
      if (group.parts.some(el => marks.secret(el))) this.secrets.add(group.anchor)
      if (this.secrets.has(group.anchor)) group.parts.forEach(el => marks.protect(el))
    }
    this.retireDisconnected()
    const active = backdrops(doc)
    const modals = elements(doc, "dialog:modal")
    const cover = modals.length ? (modals.length === 1 ? modals[0] : undefined)
      : active.length === 1 ? portalOf(active[0]) : undefined
    const entries: Entry[] = []
    found.sort((a, b) => a.found.anchor.compareDocumentPosition(b.found.anchor) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1)
    for (const { driver, found: group, buttons } of found) {
      const hidden = group.parts.some(el => marks.hidden(el))
      const listed = !hidden && group.parts.some(el => shown(el, this.seen.has(el)))
      if (listed) {
        for (const el of [...group.parts, ...buttons]) {
          if (!el.closest('[aria-hidden=true]')) this.seen.add(el)
        }
      }
      const secret = this.secrets.has(group.anchor)
      const gates = driver.gates?.(group) ?? [group.anchor]
      const disabled = gates.some(guarded)
      const allItems = driver.items?.(group, reader)
      const choices = allItems?.filter(each => !marks.hidden(each.el) && (secret || !marks.privateText(each.el)))
      const row = rowOf(group, reader)
      // An unnamed secret Select trigger can contain the selected item's label.
      const name = group.named && reader.nameOf(group.named, !(secret && driver === select))
      const placeholderName = !name && !secret && driver === text
        ? compact(group.anchor.getAttribute("placeholder") ?? "").slice(0, 80) || undefined : undefined
      const label = name || placeholderName
      const redactText = secret && group.parts.some(el => el.hasAttribute("aria-describedby") || el.hasAttribute("aria-errormessage"))
      const restrictedSelect = driver === select && isMultiple(group.popup)
      let help: string[] = []
      if (!hidden) help = redactText ? ["[redacted]"] : driver.text?.(group, reader) ?? []
      let actions: readonly string[] = []
      if (!disabled) actions = restrictedSelect ? ["setOpen"] : driver.actions
      const entry: Entry = {
        found: group, driver, ref: this.refs.get(group.anchor) ?? "", label, placeholderName,
        row: row.row, rowText: row.text, sections: sectionsOf(group, reader), state: driver.read(group, reader),
        items: choices, allItems, allButtons: buttons, buttons: buttons.filter(el => !marks.hidden(el) && !marks.privateText(el))
          .map(el => ({ el, label: reader.textOf(el) || reader.nameOf(el) })).filter(each => each.label),
        text: help, actions, gates, confirm: marks.confirm([group.anchor]),
        disabled, covered: !!cover && !group.parts.some(part => cover.contains(part)) && !group.parts.includes(marks.owner(cover)!),
        hidden, listed, secret, reader,
      }
      if (secret || hidden) this.identities.delete(entry.ref)
      if (listed) {
        const key = identity(entry)
        if (!entry.ref) {
          const retired = secret ? undefined : this.retired.get(key)
          entry.ref = retired?.shift() ?? `c${++this.count}`
          if (retired && !retired.length) this.retired.delete(key)
          this.refs.set(group.anchor, entry.ref)
        }
        if (!secret) this.identities.set(entry.ref, { node: new WeakRef(group.anchor), ref: entry.ref, key })
      }
      entries.push(entry)
    }
    this.cached = entries
    queueMicrotask(() => {
      if (this.cached === entries) this.cached = undefined
    })
    return entries
  }

  private retireDisconnected() {
    for (const [ref, record] of this.identities) {
      const node = record.node.deref()
      if (node?.isConnected) continue
      this.identities.delete(ref)
      if (node) this.refs.delete(node)
      if (node && this.secrets.has(node)) continue
      const refs = this.retired.get(record.key) ?? []
      // Reinsert the key at the end so the cap evicts the oldest key.
      this.retired.delete(record.key)
      this.retired.set(record.key, [...refs, record.ref])
      if (this.retired.size > 500) this.retired.delete(this.retired.keys().next().value!)
    }
  }

  seenBefore(el: HTMLElement) {
    return this.seen.has(el)
  }

  lookup(target: Entry | string) {
    // A bare ref can follow a remount that reclaimed it.
    if (typeof target === "string") return this.scan().find(entry => entry.ref === target)
    return this.scan().find(entry => entry.ref === target.ref && entry.found.anchor === target.found.anchor)
  }
}
