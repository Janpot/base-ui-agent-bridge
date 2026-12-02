// Adapted from UI SDK page/observe/marks.ts, foundation/text/accessible-name.ts and page/agent/agent.ts at b5468c6.
import { byLinks, Marks, portalOf } from "./marks"
import { compact } from "./text"

const leaving = "[data-ending-style]"
const hidden = '[aria-hidden=true]'
export const elements = (root: ParentNode, selector: string) => [...root.querySelectorAll<HTMLElement>(selector)]
export const linked = (el: HTMLElement) => byLinks(el, "aria-controls")[0] as HTMLElement | undefined
export const visible = (el: HTMLElement) => el.isConnected && el.checkVisibility({
  visibilityProperty: true, checkVisibilityCSS: true,
})
export function shown(el: HTMLElement, { seen = false } = {}) {
  if (!visible(el) || el.closest(leaving) || el.matches(hidden)) return false
  for (let node = el.parentElement; node; node = node.parentElement) {
    if (node.matches(hidden) && (!seen || !node.hasAttribute("data-base-ui-inert"))) return false
  }
  return true
}

export const linkSelector = "a[href]:not([role=button]),[role=link]"
export const buttonSelector = "button,[role=button],input[type=submit],input[type=button]"
export const popupLink = (el: HTMLElement) => el.matches(linkSelector) && !el.matches(`${buttonSelector},[role^=menuitem]`)
export const popupSelector = '[role=menu],[role=dialog],[role=alertdialog],[role=listbox],dialog[open]'

export const otherLinkTarget = (el: Element) => {
  const target = el.getAttribute("target") || el.ownerDocument.querySelector("base[target]")?.getAttribute("target")
  return target && target.toLowerCase() !== "_self" || el.hasAttribute("download")
}

export const sameDocumentFragment = (href: string, doc: Document) =>
  href.includes("#") && href.split("#")[0] === doc.URL.split("#")[0]

export const aria = (el: Element, attr: string) => el.getAttribute(attr) === "true"

export const isMultipleSelect = (el?: Element) => !!el && aria(el, "aria-multiselectable")

export const panelOf = (trigger: HTMLElement) => linked(trigger) ?? (trigger.id ? Array.from(
  trigger.ownerDocument.querySelectorAll<HTMLElement>('[aria-labelledby]')
).find(el => el.getAttribute("aria-labelledby")!.split(/\s+/).includes(trigger.id)) : undefined)

export function panelReady(trigger: HTMLElement,
  { open, prior, find = panelOf }: { open: boolean; prior?: HTMLElement; find?: typeof panelOf }) {
  const panel = find(trigger) ?? prior
  if (panel) return shown(panel, { seen: true }) === open
  return !open || !trigger.getAttribute("aria-controls")?.trim()
}

export const disabled = (el: Element) => el.matches(':disabled,[aria-disabled=true],[data-disabled]')
export const guarded = (el: Element) => disabled(el) || el.matches('[readonly],[aria-readonly=true],[data-readonly]') ||
  (("readOnly" in el) && el.readOnly === true)
export const backdrops = (doc: Document) => elements(doc, '[role=presentation][data-base-ui-inert]:not([inert])')
  .filter(visible)
export const labelsOf = (el: Element): HTMLLabelElement[] => {
  const labels = (el as HTMLInputElement).labels
  return labels ? [...labels] : []
}
export function companion(el: Element, type: string) {
  const next = el.nextElementSibling
  return next instanceof HTMLInputElement && next.type === type && next.matches(hidden) ? next : undefined
}

const unreadContent = 'input,select,textarea,[hidden],[data-ending-style],script,style'
const unread = `${unreadContent},${hidden}`
const byContent = 'button,a[href],h1,h2,h3,h4,h5,h6,option,[role=button],[role=tab],[role^=menuitem],[role=option],[role=heading],[role=link]'
export class Reader {
  constructor(readonly marks: Marks) {}

  textOf(el: Element, { skip, own = false, separate = false, naming = false, readPrivatePart = false }: { skip?: ReadonlySet<Element>; own?: boolean; separate?: boolean; naming?: boolean; readPrivatePart?: boolean } = {}): string {
    if (this.marks.hidden(el) || this.marks.privateNodes.has(el) || (!readPrivatePart && this.marks.privateParts.has(el)) || (!own && this.marks.privateText(el)) ||
      el.matches(naming ? unreadContent : unread) ||
      el.closest(naming ? `${leaving},[hidden]` : `${leaving},[hidden],${hidden}:not([data-base-ui-inert])`)) return ""
    const walk = (parent: Element): string => {
      let text = ""
      for (const node of parent.childNodes) {
        if (node.nodeType === Node.TEXT_NODE) {
          const value = (node as Text).data
          text += separate ? ` ${value.trim()} ` : value
        } else if (node instanceof Element && !skip?.has(node) && !node.matches(unread) &&
          !this.marks.hidden(node) && !this.marks.privateNodes.has(node) &&
          (readPrivatePart || !this.marks.privateParts.has(node)) &&
          !node.hasAttribute("data-agent-secret") && (own || !this.marks.privateText(node))) {
          const piece = walk(node)
          if (piece.trim() && getComputedStyle(node).display !== "inline") text += ` ${piece} `
          else text += piece
        }
      }
      return text
    }
    return compact(walk(el))
  }

  nameOf(el: Element, { useContent = true, naming = false } = {}): string {
    if (this.marks.hidden(el) || this.marks.privateNodes.has(el) || this.marks.privateParts.has(el)) return ""
    const skip = useContent ? undefined : new Set([el])
    const sources = (links: Element[]) => links.map(source => {
      const region = this.marks.marked(source, "data-agent-secret")
      if (this.marks.hidden(source) || this.marks.privateNodes.has(source) || this.marks.privateParts.has(source) || (region && (source === region || !region.contains(el)))) return ""
      if (!useContent && el.contains(source)) return ""
      return source.getAttribute("aria-label") || this.textOf(source, { skip, own: !!region, naming })
    }).filter(Boolean).join(" ")
    const legend = el.matches("fieldset") ? el.querySelector(":scope > legend") : null
    const wrap = el.matches('[role=switch],[role=checkbox],[role=radio]') ? el.closest("label") : null
    return compact(sources(byLinks(el, "aria-labelledby")) || el.getAttribute("aria-label") ||
      sources(labelsOf(el)) || (legend && sources([legend])) || (wrap && sources([wrap])) ||
      (useContent && el.matches(byContent) && this.textOf(el, { own: true })) ||
      (el instanceof HTMLInputElement && !this.marks.secret(el) && el.matches('[type=button],[type=submit]') && el.value) ||
      compact(el.getAttribute("title") ?? "")).slice(0, 80)
  }
}

export function reach(target: HTMLElement, { scroll = true } = {}) {
  const doc = target.ownerDocument
  const alt = target.matches('[role=switch],[role=checkbox],[role=radio]') ? companion(target, target.matches('[role=radio]') ? "radio" : "checkbox") : undefined
  const labels = [...labelsOf(target), ...alt ? labelsOf(alt) : []]
  const rect = target.getBoundingClientRect()
  const surfaces = rect.width && rect.height ? [target] : target.hasAttribute("role") ? labels : []
  const active = backdrops(doc)
  let cover: Element | undefined
  const hit = () => surfaces.some(surface => {
    const box = surface.getBoundingClientRect()
    if (!box.width || !box.height) return false
    return [[.5, .5], [.2, .2], [.8, .2], [.2, .8], [.8, .8]].some(([x, y]) => {
      const at = doc.elementFromPoint(box.left + x * box.width, box.top + y * box.height)
      if (!at) return false
      const modal = at.closest("dialog:modal")
      if (modal && !modal.contains(target)) {
        cover = modal
        return false
      }
      if (target.contains(at)) return true
      const label = at.closest("label")
      const interactive = at.closest('a[href],button,input,select,textarea,[role=button],[tabindex]')
      if (label instanceof HTMLLabelElement && labels.includes(label) &&
        (!interactive || interactive === alt || interactive === label || !label.contains(interactive))) return true
      const portal = portalOf(at)
      if (portal && active.some(backdrop => portalOf(backdrop) === portal)) cover = portal
      return false
    })
  })
  if (hit()) return { ok: true }
  const modal = doc.querySelector("dialog:modal")
  if (cover?.matches("dialog:modal")) return { ok: false, cover }
  if (modal && !target.closest("dialog:modal")) return { ok: false, cover: modal }
  if (!scroll || active.some(backdrop => !portalOf(backdrop)?.contains(target))) return { ok: false, cover }
  surfaces[0]?.scrollIntoView({ block: "center", inline: "center", behavior: "instant" })
  return { ok: hit(), cover }
}

export const frames = () => new Promise<void>(resolve => {
  if (document.hidden) setTimeout(resolve, 32)
  else requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
})

export const frame = () => new Promise<void>(resolve => {
  if (document.hidden) setTimeout(resolve, 16)
  else requestAnimationFrame(() => resolve())
})

// Give the app a task to commit a dispatched event before the first readiness read.
export const task = () => new Promise<void>(resolve => {
  const { port1, port2 } = new MessageChannel()
  port1.onmessage = () => {
    port1.close()
    port2.close()
    resolve()
  }
  port2.postMessage(null)
})

async function observePair(test: () => boolean) {
  let observer: MutationObserver | undefined
  const ready = new Promise<boolean>((resolve, reject) => {
    observer = new MutationObserver(() => {
      try {
        if (test()) resolve(true)
      } catch (error) {
        reject(error)
      }
    })
    observer.observe(document, { subtree: true, childList: true, attributes: true })
  })
  try {
    return await Promise.race([ready, frames().then(() => false)])
  } finally {
    observer?.disconnect()
  }
}

export async function until(test: () => boolean, { pairs = 30, watchFirstPair = false } = {}) {
  await task()
  for (let i = 0; i < pairs; i++) {
    if (test()) return true
    if (i === 0 && watchFirstPair) {
      if (await observePair(test)) return true
    } else await frames()
  }
  return test()
}

// Popup positioning can keep updating inline styles after the controls have settled.
const changed = (records: MutationRecord[]) => records.some(record => record.attributeName !== "style")
const moving = () => !!document.querySelector("[data-starting-style],[data-ending-style]") ||
  elements(document, ':is(dialog[open],[role=dialog],[role=alertdialog],[role=menu],[role=listbox])[data-closed]').some(visible)

export class Settling {
  private dirty = true
  private readonly observer = new MutationObserver(records => {
    if (changed(records)) this.touch()
  })

  touch() { this.dirty = true }

  async observe<T>(run: () => Promise<T>) {
    this.touch()
    this.observer.observe(document, { subtree: true, childList: true, attributes: true })
    try {
      return await run()
    } finally {
      this.observer.disconnect()
    }
  }

  async quiet(minimumPairs = 1) {
    if (changed(this.observer.takeRecords())) this.touch()
    if (!this.dirty && !moving()) return
    for (let i = 0; i < 60; i++) {
      this.dirty = false
      await frames()
      if (changed(this.observer.takeRecords())) this.touch()
      if (i + 1 >= minimumPairs && !this.dirty && !moving()) return
    }
    this.touch()
  }
}

export function click(el: Element) {
  if (el instanceof HTMLElement) HTMLElement.prototype.click.call(el)
  else el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, composed: true }))
}
export const escape = (el: HTMLElement) => el.dispatchEvent(new KeyboardEvent("keydown", {
  key: "Escape", bubbles: true, cancelable: true, composed: true,
}))
export function setNativeValue(el: HTMLElement, value: string, event?: Event) {
  const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value")?.set
  setter?.call(el, value)
  el.dispatchEvent(event ?? new Event(el instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }))
}
