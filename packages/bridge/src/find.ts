// Adapted from UI SDK page/agent/agent.ts at b5468c6.
import { compact, fold, wordsMatch, wordsOf, brief } from "./text"
import { labelsOf, reach, shown } from "./dom"
import * as msg from "./messages"
import { byLinks } from "./marks"
import type { Entry } from "./scan"

export const kindMatches = (component: string, kind: string) => fold(component) === fold(kind) || fold(component).endsWith(`-${fold(kind)}`)
const exact = (a: string | undefined, b: string) => !!a && fold(a) === fold(b)
const labelled = (entry: Entry, ref: string) => exact(entry.label, ref) || wordsMatch(`${entry.label ?? ""} ${entry.rowText ?? ""}`, ref)
export const holder = (entry: Entry) => entry.found.kind === "tabs" || entry.found.kind === "accordion"
export function actionAlias(action: string, valueAsPress = false) {
  return action === "click" || (valueAsPress && action === "setValue") ? "press" : action
}
export const can = (entry: Entry, action: string) => action === "expect" || entry.actions.includes(action) ||
  ((action === "click" || action === "setValue") && entry.actions.includes("press")) ||
  (action === "press" && holder(entry))

function choose(candidates: Entry[], ref: string, action: string, text?: string) {
  if (candidates.length <= 1) return candidates[0]
  const capable = candidates.filter(entry => can(entry, action))
  const meant = capable.length ? capable : candidates
  if (meant.length === 1) return meant[0]
  const open = meant.filter(entry => entry.state.open && entry.found.popup)
  const labels = meant.filter(entry => exact(entry.label, ref))
  if (open.length === 1 && (!labels.length || labels.length === meant.length)) return open[0]
  const owns = meant.filter(entry => entry.found.kind === "button" && meant.every(other =>
    other === entry || (other.found.trigger && other.found.trigger === entry.found.anchor)))
  if (owns.length === 1) return owns[0]
  if (labels.length === 1 && labels[0].row && meant.every(entry => entry.row === labels[0].row)) return labels[0]
  const pressable = action === "press" && text !== undefined
    ? meant.filter(entry => entry.found.trigger && wordsMatch(buttonText(entry, entry.found.trigger), text)) : []
  if (pressable.length === 1) return pressable[0]
  return msg.fail(msg.ambiguous(ref, meant, meant.map(entry => [
    entry.ref, entry.sections.at(-1) && `${entry.sections.at(-1)} >`, entry.label,
    entry.rowText && `(${brief(entry.rowText)})`,
  ].filter(Boolean).join(" "))))
}

function tiers(entries: Entry[], ref: string, action: string, text?: string) {
  for (const match of [
    (entry: Entry) => entry.ref === ref,
    (entry: Entry) => labelled(entry, ref),
    (entry: Entry) => !entry.secret && !!entry.items?.some(item => exact(item.label, ref)),
    (entry: Entry) => kindMatches(entry.found.kind, ref),
  ]) {
    const found = choose(entries.filter(match), ref, action, text)
    if (found) return found
  }
}

function section(entry: Entry, place: string) {
  const available = wordsOf(entry.sections.join(" "))
  return wordsOf(place).trim().split(" ").every(word => available.includes(` ${word} `))
}

export function fromPlace(ref: string) {
  const at = ref.lastIndexOf(">")
  if (at >= 0) return { place: ref.slice(0, at).trim(), name: ref.slice(at + 1).trim() }
}

export function find(entries: Entry[], ref: string, action = "", text?: string) {
  ref = compact(ref)
  const live = entries.filter(entry => entry.listed)
  const scope = fromPlace(ref)
  if (scope) {
    const literal = choose(live.filter(entry => exact(entry.label, ref)), ref, action, text)
    if (literal) return literal
    const { place, name } = scope
    const scoped = tiers(live.filter(entry => section(entry, place)), name, action, text)
    if (scoped) return scoped
    const owner = choose(live.filter(entry => labelled(entry, place) || kindMatches(entry.found.kind, place)), place, action)
    if (owner) return tiers(live.filter(entry => entry !== owner && owner.found.parts.some(part => part.contains(entry.found.anchor))), name, action, text)
  } else {
    const direct = tiers(live, ref, action, text)
    if (direct) return direct
    for (let at = ref.indexOf(" "); at > 0; at = ref.indexOf(" ", at + 1)) {
      const match = choose(live.filter(entry => exact(entry.label, ref.slice(at + 1)) && section(entry, ref.slice(0, at))), ref, action, text)
      if (match) return match
    }
  }
  if (entries.some(entry => {
    if (!entry.hidden) return false
    const node = entry.found.named
    return entry.ref === ref || (!!node && [
      node.getAttribute("aria-label"), ...byLinks(node, "aria-labelledby").map(label => label.textContent),
      ...labelsOf(node).map(label => label.textContent), node.textContent, node.getAttribute("title"),
    ].some(label => exact(compact(label ?? ""), ref)))
  })) msg.fail(msg.hidden(ref))
}

export function innermost(entries: Entry[]) {
  const open = entries.filter(entry => entry.listed && entry.state.open && entry.found.popup)
  return open.filter(entry => !open.some(other => other !== entry && entry.found.popup!.contains(other.found.popup!)))
}

export function openOwner(entries: Entry[], label: string) {
  const candidates = innermost(entries).filter(entry => entry.buttons.some(button =>
    exact(button.label, label) && shown(button.el, true) && reach(button.el, false).ok))
  return candidates.length === 1 ? candidates[0] : undefined
}

export const buttonText = (entry: Entry, el: HTMLElement) => entry.reader.textOf(el) || entry.reader.nameOf(el)

export function matchPress(entry: Entry, text: unknown) {
  const trigger = entry.found.trigger
  const own = trigger && (!entry.state.open || entry.found.kind === "button")
    ? [{ el: trigger, label: buttonText(entry, trigger) }] : []
  const buttons = [...entry.buttons, ...own]
  if (text === undefined) return { buttons, match: own[0] }
  const query = String(text)
  const asked = wordsOf(query).trim().split(" ")
  const exact = buttons.filter(button => fold(button.label) === fold(query))
  const near = buttons.filter(button => wordsMatch(button.label, query))
  const loose = buttons.filter(button => {
    const [first, ...rest] = wordsOf(button.label).trim().split(" ")
    let position = 0
    return rest.length && first === asked[0] && rest.every(word => (position = asked.indexOf(word, position + 1)) > 0)
  })
  const matches = exact.length ? exact : near.length ? near : loose
  if (matches.length > 1) msg.fail(msg.ambiguousButton(entry, query, matches.length))
  return { buttons, match: matches[0] }
}
