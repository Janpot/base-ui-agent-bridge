import { backdrops, elements, guarded, linkSelector, popupLink, Reader, shown } from "./dom"
import { byLinks, Marks, menuTrigger, navigationTrigger, portalOf } from "./marks"
import { identity, rowOf, sectionsOf } from "./describe"
import { button } from "./drivers/button"
import { controls } from "./drivers/controls"
import { link } from "./drivers/link"
import { menu } from "./drivers/menu"
import { dialog, dialogPopup } from "./drivers/dialog"
import { single } from "./drivers/driver"
import type { Driver, Found, Item } from "./drivers/driver"
import { select } from "./drivers/select"
import { text } from "./drivers/text"
import { compact } from "./text"
import type { State } from "./types"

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
  rawItems?: Item[]
  rawButtons: HTMLElement[]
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
type Page = {
  entries: Entry[]
  reader: Reader
  cover?: Element | null
  standalone: (el: HTMLElement) => boolean
  withLinks?: Entry[]
}
const linkCandidates = `:is(${linkSelector}):not([aria-hidden=true])`
const isLinkRef = (ref: string) => /^l\d+$/.test(ref)
const documentOrder = (a: HTMLElement, b: HTMLElement) =>
  a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1

export class Scanner {
  private count = 0
  private linkCount = 0
  private cached?: Page
  private readonly refs = new WeakMap<HTMLElement, string>()
  private readonly identities = new Map<string, Identity>()
  private readonly retired = new Map<string, string[]>()
  private readonly seen = new WeakSet<HTMLElement>()
  private readonly secrets = new WeakSet<HTMLElement>()

  scan({ fresh = false, links = false } = {}): Entry[] {
    const page = this.page(fresh)
    if (!links) return page.entries
    if (!page.withLinks) {
      const entries = elements(document, linkCandidates).filter(page.standalone).map(el => {
        if (page.reader.marks.secret(el)) this.secrets.add(el)
        const entry = this.entryOf(link, link.group(el), [], page.reader, page.cover)
        if (entry.listed) entry.ref = this.linkRef(el)
        return entry
      })
      page.withLinks = [...page.entries, ...entries].sort((a, b) => documentOrder(a.found.anchor, b.found.anchor))
    }
    return page.withLinks
  }

  countLinks() {
    const { reader: { marks }, cover, standalone } = this.page()
    const owner = cover && marks.owner(cover)
    let total = 0
    for (const el of elements(document, linkCandidates)) {
      if (!standalone(el) || marks.hidden(el) || !shown(el, { seen: this.seen.has(el) })) continue
      this.seen.add(el)
      this.linkRef(el)
      if (!guarded(el) && (!cover || cover.contains(el) || el === owner)) total++
    }
    return total
  }

  hasCoveredLink() {
    const { cover, reader, standalone } = this.page()
    if (!cover) return false
    const owner = reader.marks.owner(cover)
    return elements(document, linkCandidates).some(el => standalone(el) && !cover.contains(el) && el !== owner)
  }

  private page(fresh = false) {
    if (!fresh && this.cached) return this.cached
    const doc = document
    // Share discovery across the driver passes so passive links do not multiply their scans.
    const candidates = [...new Set<HTMLElement>([
      ...doc.getElementsByTagName("button"),
      ...doc.getElementsByTagName("input"),
      ...doc.getElementsByTagName("select"),
      ...doc.getElementsByTagName("dialog"),
      ...elements(doc, "[role]:not([role=link])"),
      ...elements(doc, "[aria-haspopup]"),
      ...elements(doc, navigationTrigger),
    ])].sort(documentOrder)
    const marks = new Marks(candidates)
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
      const matches = driver === text ? elements(doc, driver.selector) : candidates.filter(el => el.matches(driver.selector))
      for (const el of matches) {
        if (claimed.has(el) || el.matches('[aria-hidden=true]')) continue
        const group = driver.group(el, claimed)
        if (group) claim(driver, group)
      }
    }
    controls.forEach(driver => pass(driver))
    for (const popup of candidates.filter(el => el.matches(dialogPopup))) {
      if (shown(popup, { seen: true })) claim(dialog, {
        ...single(popup.matches('[role=alertdialog]') ? "alert-dialog" : "dialog", popup), popup,
      })
    }
    const isSubmenuTrigger = (el: Element) => el.matches('[role^=menuitem][aria-haspopup=menu]') && !el.matches(menuTrigger)
    const submenus = new Set(candidates.filter(el => el.hasAttribute("aria-controls") && isSubmenuTrigger(el))
      .flatMap(el => byLinks(el, "aria-controls").map(target => target.closest("[role=menu]"))))
    for (const popup of candidates.filter(el => el.matches("[role=menu]"))) {
      if (claimed.has(popup) || !shown(popup, { seen: true })) continue
      const labelledBy = byLinks(popup, "aria-labelledby")
      if (submenus.has(popup) || labelledBy.some(isSubmenuTrigger)) continue
      claim(menu, { ...single("menu", popup), popup })
    }
    for (const group of found) {
      group.buttons = group.driver.buttons?.(group.found, claimed) ?? []
      for (const el of group.buttons) claimed.add(el)
    }
    pass(button)
    const linkOwners = new Set<Element>()
    for (const { found: { anchor, parts, popup } } of found) {
      if (popup) linkOwners.add(popup)
      for (const part of parts) if (part.matches("[role=listbox]")) linkOwners.add(part)
      if (parts.some(el => marks.secret(el))) this.secrets.add(anchor)
      if (this.secrets.has(anchor)) {
        for (const part of parts) {
          linkOwners.add(part)
          for (const el of elements(part, "a[href],[role=link]")) marks.protectText(el)
        }
      }
    }
    const standalone = (el: HTMLElement) => {
      if (claimed.has(el)) return false
      if (linkOwners.size) {
        for (let parent = el.parentElement; parent; parent = parent.parentElement) {
          if (linkOwners.has(parent)) return false
        }
      }
      return true
    }
    // A standalone secret link can reference text used to name a control.
    const marked = elements(doc, "[data-agent-secret]")
    const privateLinks = new Set([
      ...marked.flatMap(el => [el, ...elements(el, linkCandidates)]),
      ...elements(doc, "[aria-describedby]"),
      ...elements(doc, "[aria-errormessage]"),
    ])
    for (const el of privateLinks) {
      if (!el.matches(linkCandidates) || !standalone(el)) continue
      if (marks.secret(el)) this.secrets.add(el)
      if (this.secrets.has(el)) marks.protect(el)
    }

    for (const { found: group } of found) {
      if (group.parts.some(el => marks.secret(el))) this.secrets.add(group.anchor)
      if (!this.secrets.has(group.anchor)) continue
      group.parts.forEach(el => marks.protect(el))
      for (const part of group.privateParts ?? []) {
        marks.privateParts.add(part)
        for (const child of part.querySelectorAll("*")) marks.privateParts.add(child)
      }
    }
    this.retireDisconnected()
    const active = backdrops(doc)
    const modals = candidates.filter(el => el.matches("dialog:modal"))
    const cover = modals.length ? (modals.length === 1 ? modals[0] : undefined)
      : active.length === 1 ? portalOf(active[0]) : undefined
    const entries: Entry[] = []
    found.sort((a, b) => documentOrder(a.found.anchor, b.found.anchor))
    for (const { driver, found: group, buttons } of found) {
      const entry = this.entryOf(driver, group, buttons, reader, cover)
      this.assignRef(entry)
      entries.push(entry)
    }
    const cached: Page = { entries, reader, cover, standalone }
    this.cached = cached
    queueMicrotask(() => {
      if (this.cached === cached) this.cached = undefined
    })
    return cached
  }

  get marks() {
    return this.page().reader.marks
  }

  private entryOf(driver: Driver, group: Found, buttons: HTMLElement[], reader: Reader, cover?: Element | null): Entry {
    const { marks } = reader
    const hidden = group.parts.some(el => marks.hidden(el))
    const listed = !hidden && group.parts.some(el => shown(el, { seen: this.seen.has(el) }))
    if (listed) {
      for (const el of [...group.parts, ...buttons]) {
        if (!el.closest('[aria-hidden=true]')) this.seen.add(el)
      }
    }
    const secret = this.secrets.has(group.anchor)
    const gates = driver.gates?.(group) ?? [group.anchor]
    const disabled = gates.some(guarded)
    const rawItems = driver.items?.(group, reader)
    const choices = rawItems?.filter(each => !marks.hidden(each.el) && (secret || !marks.privateText(each.el)))
    const row = driver === link ? {} : rowOf(group, reader)
    // An unnamed secret Select trigger can contain the selected item's label.
    const name = group.named && reader.nameOf(group.named, { useContent: !(secret && (driver === select || group.kind === "combobox")), naming: group.kind === "combobox" && !!group.popup })
    const placeholderName = !name && !secret && driver === text
      ? compact(group.anchor.getAttribute("placeholder") ?? "").slice(0, 80) || undefined : undefined
    const label = name || placeholderName
    const redactText = secret && group.parts.some(el => el.hasAttribute("aria-describedby") || el.hasAttribute("aria-errormessage"))
    let help: string[] = []
    if (!hidden) help = redactText ? ["[redacted]"] : driver.text?.(group, reader) ?? []
    let actions: readonly string[] = []
    if (!disabled) actions = driver.restrictActions?.(group) ?? Object.keys(driver.actions)
    return {
      found: group, driver, ref: this.refs.get(group.anchor) ?? "", label, placeholderName,
      row: row.row, rowText: row.text, sections: sectionsOf(group, reader), state: driver.read(group, reader),
      items: choices, rawItems, rawButtons: buttons, buttons: buttons.filter(el => !marks.hidden(el) && !marks.privateText(el))
        .map(el => ({ el, label: popupLink(el) ? reader.nameOf(el) : reader.textOf(el) || reader.nameOf(el) }))
        .filter(each => each.label),
      text: help, actions, gates, confirm: marks.confirm([group.anchor]),
      disabled, covered: !!cover && !group.parts.some(part => cover.contains(part)) && !group.parts.includes(marks.owner(cover)!),
      hidden, listed, secret, reader,
    }
  }

  private assignRef(entry: Entry) {
    const { found: { anchor } } = entry
    if (isLinkRef(entry.ref)) return
    if (entry.secret || entry.hidden) this.identities.delete(entry.ref)
    if (entry.listed) {
      const key = identity(entry)
      if (!entry.ref) {
        const retired = entry.secret ? undefined : this.retired.get(key)
        entry.ref = retired?.shift() ?? `c${++this.count}`
        if (retired && !retired.length) this.retired.delete(key)
        this.refs.set(anchor, entry.ref)
      }
      if (!entry.secret) this.identities.set(entry.ref, { node: new WeakRef(anchor), ref: entry.ref, key })
    }
  }

  private linkRef(anchor: HTMLElement) {
    const known = this.refs.get(anchor)
    if (known) {
      this.identities.delete(known)
      return known
    }
    const ref = `l${++this.linkCount}`
    this.refs.set(anchor, ref)
    return ref
  }

  private retireDisconnected() {
    for (const [ref, record] of this.identities) {
      const node = record.node.deref()
      if (node?.isConnected) continue
      this.identities.delete(ref)
      if (node) this.refs.delete(node)
      // A secret anchor must never leave a ref available for reuse (§4.3.5).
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
    const ref = typeof target === "string" ? target : target.ref
    const anchor = typeof target === "string" ? undefined : target.found.anchor
    const matches = (entry: Entry) => entry.ref === ref && (!anchor || entry.found.anchor === anchor)
    const page = this.page()
    const control = page.entries.find(matches)
    if (control) return control
    if (page.withLinks) return page.withLinks.find(matches)
    // An anchor can keep its earlier control ref when it becomes a standalone link.
    const linkRef = anchor ? anchor.isConnected && anchor.matches(linkCandidates) : isLinkRef(ref) ||
      (/^c\d+$/.test(ref) && elements(document, linkCandidates).some(el => this.refs.get(el) === ref && page.standalone(el)))
    if (linkRef) return this.scan({ links: true }).find(matches)
  }
}
