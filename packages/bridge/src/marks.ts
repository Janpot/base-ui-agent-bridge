// Adapted from UI SDK page/observe/marks.ts and page/observe/registry.ts at b5468c6.
const portalSelector = "[data-base-ui-portal]"
export const menuTrigger = '[aria-haspopup=menu]:not([role^=menuitem]),[role=menubar] > [role=menuitem][aria-haspopup=menu]'
export const navigationTrigger = "[data-base-ui-navigation-menu-trigger]"
const ownerSelector = `${menuTrigger},${navigationTrigger},[aria-haspopup=dialog],[role=combobox][aria-haspopup=listbox]`
// The hidden companion follows the rendered OTPField root, which can wrap the group.
const otpRoot = ':has(+ input[type=text][aria-hidden=true][tabindex="-1"][minlength][maxlength])'
export const portalOf = (el: Element) => el.closest(portalSelector)
export const byLinks = (el: Element, attr: string) =>
  (el.getAttribute(attr) ?? "").split(/\s+/).filter(Boolean).flatMap(id => el.ownerDocument.getElementById(id) ?? [])

export class Marks {
  private readonly owners = new Map<Element, HTMLElement | null>()
  readonly privateNodes = new Set<Element>()
  readonly privateParts = new Set<Element>()

  constructor(candidates: HTMLElement[]) {
    const menus = candidates.filter(el => el.matches('[role=menu][aria-labelledby]'))
    for (const trigger of candidates) {
      if (!trigger.matches(ownerSelector)) continue
      const links = byLinks(trigger, "aria-controls")
      if (trigger.id && trigger.getAttribute("aria-haspopup") === "menu") {
        links.push(...menus.filter(menu => byLinks(menu, "aria-labelledby").includes(trigger)))
      }
      for (const popup of links) {
        const portal = portalOf(popup)
        if (!portal || portal.contains(trigger) || (!trigger.matches(navigationTrigger) &&
          !popup.closest('[role=menu],[role=listbox],[role=dialog],[role=alertdialog],dialog[open]'))) continue
        this.owners.set(portal, this.owners.has(portal) && this.owners.get(portal) !== trigger ? null : trigger)
      }
    }
  }

  owner(el: Element) {
    const portal = portalOf(el)
    return portal ? this.owners.get(portal) : undefined
  }

  *chain(el: Element): Iterable<Element> {
    const seen = new Set<Element>()
    while (!seen.has(el)) {
      seen.add(el)
      yield el
      const next = this.owners.get(el) ?? el.parentElement
      if (!next) break
      el = next
    }
  }

  marked(el: Element, attr: string) {
    if (!this.owners.size) return el.closest(`[${attr}]`) ?? undefined
    for (const node of this.chain(el)) if (node.hasAttribute(attr)) return node
  }

  hidden(el: Element) {
    if (!this.owners.size) return !!el.closest("[data-agent-hidden]")
    for (const node of this.chain(el)) {
      if (node.hasAttribute("data-agent-hidden") || this.owners.get(node) === null) return true
    }
    return false
  }

  secret(el: Element) {
    return !!this.marked(el, "data-agent-secret") ||
      /\b(password|current-password|new-password|one-time-code|cc-[a-z-]+)\b/i.test(
        `${el.getAttribute("type") ?? ""} ${el.getAttribute("autocomplete") ?? ""}`
      ) || (el.matches("input[data-length]") && !!el.closest("[role=group]")?.closest(otpRoot))
  }

  privateText(el: Element) {
    return this.privateNodes.has(el) || this.privateParts.has(el) || !!this.marked(el, "data-agent-secret")
  }

  protectText(el: Element) {
    if (this.privateNodes.has(el)) return
    this.privateNodes.add(el)
    for (const child of el.querySelectorAll("*")) this.privateNodes.add(child)
  }

  protect(el: Element) {
    for (const attr of ["aria-describedby", "aria-errormessage"]) {
      for (const link of byLinks(el, attr)) this.protectText(link)
    }
  }

  confirm(elements: Element[]) {
    const texts = new Set<string>()
    for (const el of elements) {
      const text = this.marked(el, "data-agent-confirm")?.getAttribute("data-agent-confirm")
      if (text != null) texts.add(text.trim().slice(0, 200) || "This needs a person.")
    }
    return texts.size ? [...texts].join("; ") : undefined
  }
}
