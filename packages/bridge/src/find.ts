// Adapted from UI SDK page/agent/agent.ts at b5468c6.
import { compact, fold, wordsMatch, wordsOf, brief } from "./text"
import { labelsOf, popupLink, reach, shown } from "./dom"
import { sectionsOf } from "./describe"
import * as msg from "./messages"
import { byLinks } from "./marks"
import type { Entry } from "./scan"
import type { AgentStep } from "./types"

export const kindMatches = (component: string, kind: string) => fold(component) === fold(kind) || fold(component).endsWith(`-${fold(kind)}`)
const exact = (a: string | undefined, b: string) => !!a && fold(a) === fold(b)
const exactLabel = (entry: Entry, ref: string) => !entry.placeholderName && exact(entry.label, ref)
const labelled = (entry: Entry, ref: string) => exact(entry.label, ref) || wordsMatch(`${entry.label ?? ""} ${entry.rowText ?? ""}`, ref)
export const standalonePress = (entry: Entry) => !!entry.driver.actions.press && !entry.driver.popupPress
export function availableAlias(entry: Entry, action: string) {
  const alias = entry.driver.aliases?.[action]
  if (alias && entry.actions.includes(alias.requires)) return alias.perform
}
export const accordionAction = (action: string) => action === "open" || action === "close" || action === "toggle"
export const actionAlias = (action: string) => action === "click" ? "press" : action
const can = (entry: Entry, action: string) => action === "expect" ||
  ((action === "click" || action === "setValue") && entry.actions.includes("press")) ||
  !!availableAlias(entry, action) ||
  (action === "press" && entry.driver.panels)

export function itemMatches(entry: Entry, arg: unknown, { exactOnly = false } = {}) {
  const items = entry.items ?? []
  const values = items.filter(item => item.value === arg)
  if (values.length || typeof arg !== "string") return values
  const labels = items.filter(item => fold(item.label) === fold(arg))
  return labels.length || entry.secret || exactOnly ? labels : items.filter(item => wordsMatch(item.label, arg))
}

function itemLabels(entry: Entry, ref: string, { near = false } = {}) {
  return entry.secret ? [] : entry.items?.filter(item => near ? wordsMatch(item.label, ref) : exact(item.label, ref)) ?? []
}

function namedItems(entry: Entry, ref: string) {
  const exact = itemLabels(entry, ref)
  return exact.length || kindMatches(entry.found.kind, ref) ? exact : itemLabels(entry, ref, { near: true })
}

export function unique(candidates: Entry[], ref: string) {
  if (candidates.length <= 1) return candidates[0]
  return msg.fail(msg.ambiguous(ref, candidates, candidates.map(entry => [
    entry.ref, entry.sections.at(-1) && `${entry.sections.at(-1)} >`, entry.label,
    entry.rowText && `(${brief(entry.rowText)})`,
  ].filter(Boolean).join(" "))))
}

// §6.2 resolves a tie using the first applicable rule.
function choose(candidates: Entry[], ref: string, action: string, text?: string) {
  if (candidates.length <= 1) return candidates[0]
  const direct = candidates.filter(entry => entry.actions.includes(action))
  const aliases = direct.length ? [] : candidates.filter(entry => can(entry, action))
  const meant = direct.length ? direct : aliases.length ? aliases : candidates
  if (meant.length === 1) return meant[0]
  const open = meant.filter(entry => entry.state.open && entry.found.popup)
  const labels = meant.filter(entry => exact(entry.label, ref))
  if (open.length === 1 && (!labels.length || labels.length === meant.length)) return open[0]
  const owns = meant.filter(entry => standalonePress(entry) && meant.every(other =>
    other === entry || (other.found.trigger && other.found.trigger === entry.found.anchor)))
  if (owns.length === 1) return owns[0]
  if (labels.length === 1 && labels[0].row && meant.every(entry => entry.row === labels[0].row)) return labels[0]
  const pressable = action === "press" && text !== undefined
    ? meant.filter(entry => entry.found.trigger && wordsMatch(buttonText(entry, entry.found.trigger), text)) : []
  if (pressable.length === 1) return pressable[0]
  return unique(meant, ref)
}

function tiers(entries: Entry[], ref: string, action: string, { text, near = false }: { text?: string; near?: boolean }) {
  if (!near) {
    for (const match of [
      (entry: Entry) => entry.ref === ref,
      (entry: Entry) => action ? exactLabel(entry, ref) : labelled(entry, ref),
      (entry: Entry) => wordsMatch(`${entry.placeholderName ? "" : entry.label ?? ""} ${entry.rowText ?? ""}`, ref),
      (entry: Entry) => itemLabels(entry, ref).length > 0,
      (entry: Entry) => kindMatches(entry.found.kind, ref),
    ]) {
      const found = choose(entries.filter(match), ref, action, text)
      if (found) return found
    }
    return
  }
  const label = choose(entries.filter(entry => entry.placeholderName && labelled(entry, ref)), ref, action, text)
  if (label || !action) return label
  const candidate = unique(entries.filter(entry => itemLabels(entry, ref, { near: true }).length > 0), ref)
  if (candidate) {
    const items = itemLabels(candidate, ref, { near: true })
    if (items.length > 1) msg.fail(msg.ambiguousItem(candidate, ref, items.map(item => item.label)))
    return candidate
  }
}

function section(sections: string[], place: string, near: boolean) {
  const words = wordsOf(place).trim().split(" ")
  if (near) {
    const available = wordsOf(sections.join(" "))
    return words.every(word => available.includes(` ${word} `))
  }
  const path = place.split(">").map(compact)
  if (path.length > 1) return sections.some((_, end) => path.every((label, index) =>
    exact(sections[end - path.length + index + 1], label)))
  if (sections.some(label => exact(label, place))) return true
  const whole = sections.filter(label => wordsMatch(place, label))
  const available = wordsOf(whole.join(" "))
  return whole.length > 1 && words.every(word => available.includes(` ${word} `))
}

export function fromPlace(ref: string) {
  const at = ref.lastIndexOf(">")
  if (at >= 0) return { place: ref.slice(0, at).trim(), name: ref.slice(at + 1).trim() }
}

export function itemPlace(entry: Entry, ref: string) {
  ref = compact(ref)
  const name = fromPlace(ref)?.name ?? ref
  if (!entry.driver.panels || exact(entry.label, ref) || entry.ref === name || labelled(entry, name)) return []
  return namedItems(entry, name)
}

export function find(entries: Entry[], ref: string, action = "", { text, near = false }: { text?: string; near?: boolean } = {}) {
  ref = compact(ref)
  const components = entries.filter(entry => entry.found.kind !== "link")
  const live = components.filter(entry => entry.listed)
  const scope = fromPlace(ref)
  if (scope) {
    const literal = choose(live.filter(entry => near ? exact(entry.label, ref) : exactLabel(entry, ref)), ref, action, text)
    if (literal) return literal
    const { place, name } = scope
    const sections = live.filter(entry => section(entry.sections, place, near || !action))
    const scoped = (near && tiers(sections, name, action, { text })) || tiers(sections, name, action, { text, near })
    if (scoped) return scoped
    if (!action) {
      const owned = findInOwner(live, scope, action, { text, near: true })
      if (owned) return owned
    }
  } else {
    const direct = tiers(live, ref, action, { text, near })
    if (direct) return direct
    for (let at = ref.indexOf(" "); at > 0; at = ref.indexOf(" ", at + 1)) {
      const match = choose(live.filter(entry => exactLabel(entry, ref.slice(at + 1)) && section(entry.sections, ref.slice(0, at), near || !action)), ref, action, text)
      if (match) return match
    }
  }
  if (!near && components.some(entry => entry.hidden && (entry.ref === ref ||
    hiddenNames(entry).some(label => exact(compact(label ?? ""), ref))))) msg.fail(msg.hidden(ref))
}

type LinkMatch = { entry: Entry; el: HTMLElement; button?: string }

export function matchingLinks(entries: Entry[], ref: string, { near = false, popupButtons = true } = {}) {
  ref = compact(ref)
  const links = entries.flatMap<LinkMatch>(entry => {
    if (!entry.listed) return []
    if (entry.found.kind === "link") return [{ entry, el: entry.found.anchor }]
    if (!popupButtons || entry.secret) return []
    return entry.buttons.filter(({ el }) => popupLink(el)).map(({ el, label }) => ({ entry, el, button: label }))
  })
  const label = (link: LinkMatch) => link.button ?? link.entry.label
  const scope = fromPlace(ref)
  if (!near) {
    const literal = links.filter(link => exact(label(link), ref))
    if (literal.length || !scope) return literal
  }
  return links.filter(link => {
    const name = label(link)
    if (!(near ? wordsMatch(name ?? "", scope?.name ?? ref) : exact(name, scope!.name))) return false
    if (!scope) return true
    const { entry, el } = link
    const sections = link.button ? sectionsOf({ ...entry.found, kind: "link", anchor: el }, entry.reader) : entry.sections
    return section(sections, scope.place, false)
  })
}

export function uniqueLink(links: LinkMatch[], ref: string): LinkMatch | undefined {
  if (links.length > 1) unique(links.map(({ entry, button }) => button ? { ...entry, label: button } : entry), ref)
  return links[0]
}

// Reader.nameOf omits hidden names. Use them only to give the hidden-target error.
function hiddenNames(entry: Entry) {
  const node = entry.found.named
  return node ? [
    node.getAttribute("aria-label"), ...byLinks(node, "aria-labelledby").map(label => label.textContent),
    ...labelsOf(node).map(label => label.textContent), node.textContent, node.getAttribute("title"),
    entry.placeholderName,
  ] : []
}

export function findInOwner(live: Entry[], { place, name }: { place: string; name: string },
  action: string, { text, near }: { text?: string; near: boolean }) {
  const within = (owner: Entry) => live.filter(entry =>
    entry !== owner && entry.found.kind !== "link" && owner.found.parts.some(part => part.contains(entry.found.anchor)))
  const owners = live.filter(entry =>
    entry.found.kind !== "link" &&
    ((near ? labelled(entry, place) : exactLabel(entry, place)) || kindMatches(entry.found.kind, place)) &&
    (!action || !entry.driver.popupPress || within(entry).length))
  const owner = choose(owners, place, action)
  if (owner) {
    const inside = within(owner)
    return tiers(inside, name, action, { text }) ?? (near ? tiers(inside, name, action, { text, near: true }) : undefined)
  }
}

export function scopedPopup(entries: Entry[], step: AgentStep, near: boolean) {
  const action = actionAlias(step.action)
  const arg = step.args?.[0]
  const scope = fromPlace(compact(step.ref))
  if (!scope?.name || !scope.place) return
  const press = action === "press"
  const set = action === "setValue" || (action === "setChecked" && typeof arg === "boolean")
  if (!press && !set) return
  const owners = entries.filter(entry => entry.listed && entry.driver.popupPress &&
    (!entry.driver.panels?.explicitOnly || entry.state.open) && (press || entry.driver.popupPress === "menu-items"))
  const labels = (entry: Entry) => [entry.label, entry.found.trigger && entry.reader.nameOf(entry.found.trigger)]
  const owner = unique(owners.filter(entry => labels(entry).some(label =>
    near ? label && wordsMatch(label, scope.place) : exact(label, scope.place))), scope.place)
  if (owner) return { entry: owner, button: scope.name }
}

export function innermost(entries: Entry[]) {
  const open = entries.filter(entry => entry.listed && entry.state.open && entry.found.popup)
  return open.filter(entry => !open.some(other => other !== entry && entry.found.popup!.contains(other.found.popup!)))
}

export function openOwner(entries: Entry[], label: string) {
  const candidates = innermost(entries).filter(entry => entry.buttons.some(button =>
    !popupLink(button.el) && exact(button.label, label) && shown(button.el, { seen: true }) &&
    reach(button.el, { scroll: false }).ok))
  return candidates.length === 1 ? candidates[0] : undefined
}

const buttonText = (entry: Entry, el: HTMLElement) => entry.reader.textOf(el) || entry.reader.nameOf(el)

export function matchPress(entry: Entry, text: unknown, { scoped = false } = {}) {
  const trigger = entry.found.trigger
  const own = !scoped && trigger && (!entry.state.open || standalonePress(entry))
    ? [{ el: trigger, label: entry.found.kind === "link" ? entry.label ?? "" : buttonText(entry, trigger) }] : []
  const buttons = [...entry.buttons, ...own]
  if (text === undefined) return { buttons, match: own[0] }
  const query = String(text)
  const asked = wordsOf(query).trim().split(" ")
  const exact = buttons.filter(button => fold(button.label) === fold(query))
  const near = scoped && entry.secret ? [] : buttons.filter(button => wordsMatch(button.label, query))
  const loose = scoped && entry.secret ? [] : buttons.filter(button => {
    const [first, ...rest] = wordsOf(button.label).trim().split(" ")
    let position = 0
    return rest.length && first === asked[0] && rest.every(word => (position = asked.indexOf(word, position + 1)) > 0)
  })
  const matchesAtTier = exact.length ? exact : near.length ? near : loose
  const controls = matchesAtTier.filter(button => !popupLink(button.el))
  const matches = controls.length ? controls : matchesAtTier
  if (matches.length > 1) msg.fail(msg.ambiguousButton(entry, query, matches.length, scoped ? matches.map(button => button.label) : undefined))
  return { buttons, match: matches[0] }
}
