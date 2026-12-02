// Adapted from UI SDK page/observe/registry.ts and page/agent/agent.ts at b5468c6.
import { labelsOf } from "./dom"
import { byLinks, navigationTrigger } from "./marks"
import type { Reader } from "./dom"
import { brief } from "./text"
import type { Found } from "./drivers/driver"
import type { AgentComponent } from "./types"
import type { Entry } from "./scan"

export function rowOf(found: Found, reader: Reader) {
  const selector = "li,tr,[role=row],[role=listitem]"
  const row = found.anchor.closest(selector)
  if (!row || row.closest("thead") || (row.children.length && [...row.children].every(cell => cell.matches("th,[role=columnheader]"))) ||
    found.parts.some(part => part.contains(row))) return {}
  const skip = new Set(found.parts.flatMap(part => [part, ...labelsOf(part), ...byLinks(part, "aria-labelledby")]))
  return { row, text: reader.textOf(row, { skip, separate: true }).slice(0, 200) || undefined }
}

export function sectionsOf(found: Found, reader: Reader) {
  if (found.kind === "dialog" || found.kind === "alert-dialog" || found.kind === "menu") {
    if (!found.trigger) return []
  }
  return [...reader.marks.chain(found.anchor)].slice(1).reverse()
    .filter(el => el.matches(`[role=tabpanel],[role=region],[role=group],fieldset,section,${navigationTrigger}`))
    .map(el => reader.nameOf(el)).filter(Boolean)
}

export function describe(entry: Entry): AgentComponent {
  const { found, ref, label, rowText, state, actions, covered, disabled, secret, confirm, buttons, text } = entry
  const listing: AgentComponent = {
    ref, component: found.kind, ...(label && { label }), ...(rowText && { row: rowText }), ...state,
    ...(confirm && { confirm }), ...(covered || disabled ? { disabled: true } : {}),
    actions: covered ? [] : [...actions],
  }
  if (secret) {
    if (listing.value != null && listing.value !== "") listing.value = "[redacted]"
    if (listing.checked !== undefined) listing.checked = "[redacted]"
    delete listing.placeholder
    delete listing.min
    delete listing.max
    delete listing.step
  } else if (entry.items) {
    if (entry.items.length > 20) listing.more = entry.items.length
    else listing.items = entry.items.map(({ value, label }) => ({ value, label }))
  }
  if (text.length) listing.text = secret ? ["[redacted]"] : text
  if (buttons.length && !secret) listing.buttons = buttons.map(button => button.label)
  return listing
}

export function linkTrailer(entries: Entry[]): AgentComponent[] {
  const count = entries.filter(entry => entry.listed && entry.found.kind === "link" && !entry.disabled && !entry.covered).length
  return count ? [{ ref: "links", component: "links", more: count, use: "query", actions: [] }] : []
}

export const moreOf = (more: number): AgentComponent => ({ ref: "more", component: "more", more, use: "query", actions: [] })
export const closedOf = (closed: string[]): AgentComponent => ({
  ref: "closed", component: "closed", closed, actions: [],
  note: "act finds a component in these by its label and opens the tab or section itself, so one act can hold every step. query with closed: true lists what they hold.",
})

export function listings(entries: Entry[]) {
  const keys = new Map<string, number>()
  for (const entry of entries) {
    const key = identity(entry, { section: false })
    keys.set(key, (keys.get(key) ?? 0) + 1)
  }
  return entries.map((entry, index) => {
    const value = describe(entry)
    if (entry.sections.length && keys.get(identity(entry, { section: false }))! > 1) value.section = entry.sections.join(" > ")
    if (value.row && entry.row === entries[index - 1]?.row) value.row = brief(value.row)
    return value
  })
}

export const identity = (entry: Entry, { section = true } = {}) => JSON.stringify([
  entry.found.kind, entry.label, entry.rowText, ...(section ? [entry.sections] : []),
])
