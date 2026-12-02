// Adapted from UI SDK page/agent/agent.ts at b5468c6.
import { walk } from "./behind"
import { describe, linkTrailer, listings, moreOf } from "./describe"
import { Dispatch } from "./dispatch"
import type { Ask, Attribute } from "./dispatch"
import { shown } from "./dom"
import type { Settling } from "./dom"
import { find, kindMatches } from "./find"
import * as msg from "./messages"
import { fold, wordsMatch } from "./text"
import type { Entry, Scanner } from "./scan"
import type { AgentComponent, Query } from "./types"

export async function query(scanner: Scanner, settling: Settling, { text, within, kind, closed, from }: Query,
  signal: AbortSignal | undefined, ask: Ask, attribute: Attribute): Promise<AgentComponent[] | { error: string }> {
  if (!text && !within && !kind && !closed) return { error: msg.queryShape }
  if (from !== undefined && (!within || !Number.isInteger(from) || from < 0)) return { error: msg.queryFrom }
  const matches = (entry: Entry) => text && !entry.secret
    ? entry.items?.filter(item => [item.value, item.label].some(label => fold(label).includes(fold(text)))) ?? []
    : entry.secret ? [] : entry.items ?? []
  const withItems = (component: AgentComponent, items: { value: string; label: string }[], skip = 0) => {
    const out = { ...component }
    delete out.more
    out.items = items.slice(skip, skip + 50).map(({ value, label }) => ({ value, label }))
    if (items.length > skip + 50) out.more = items.length - skip - 50
    return out
  }
  if (within) {
    try {
      const entries = scanner.scan()
      const entry = find(entries, within) ??
        msg.fail(msg.missing(within, scanner.scan({ links: true }).filter(each => each.listed)))
      const result = withItems(describe(entry), matches(entry), from)
      if (entry.found.kind === "select" && entry.state.open === false && !entry.items) result.note = msg.queryClosed(entry.ref)
      return [result]
    } catch (error) {
      return { error: msg.messageOf(error) }
    }
  }
  try {
    const links = kind ? kindMatches("link", kind) : !!text
    let walked: Awaited<ReturnType<typeof walk>> | undefined
    if (closed) {
      walked = await settling.observe(async () => {
        await settling.quiet()
        return walk(new Dispatch(scanner, settling, signal, 0, ask, attribute), { links })
      })
      if (signal?.aborted) msg.fail(msg.cancelled("closed", "query"))
    }
    const scan = scanner.scan({ links })
    const live = scan.filter(entry => entry.listed)
    const byRef = new Map(scan.filter(entry => entry.ref).map(entry => [entry.ref, entry]))
    const listing = listings(live)
    const named = (entry: Entry) => !text || wordsMatch(`${entry.label ?? ""} ${entry.rowText ?? ""}`, text)
    const ofKind = (entry: Entry) => !kind || kindMatches(entry.found.kind, kind)
    const found = live.flatMap((entry, index) => {
      if (!ofKind(entry)) return []
      if (named(entry)) return [listing[index]]
      const items = matches(entry)
      return items.length ? [withItems(listing[index], items)] : []
    })
    const seen = new Map<string, Set<Element>>()
    const dropped = new Set<Element>()
    for (const { entry: captured, path, addedButtons } of walked?.captures ?? []) {
      let entry = captured
      const current = byRef.get(entry.ref)
      if (current?.hidden || current?.listed && !addedButtons || !ofKind(entry)) continue
      if (addedButtons) {
        if (current?.secret) continue
        const { marks } = scanner
        const buttons = entry.buttons.filter(({ el }) => !el.isConnected ||
          !marks.hidden(el) && !marks.privateText(el) &&
          !(current?.listed && current.buttons.some(button => button.el === el) && shown(el, { seen: true })))
        if (!buttons.length) continue
        entry = { ...entry, buttons }
      }
      if (!named(entry) && !(addedButtons && text && entry.buttons.some(button => wordsMatch(button.label, text)))) continue
      const section = (!addedButtons && entry.sections.length ? entry.sections : path).join(" > ")
      if (!text && !kind && entry.row) {
        const rows = seen.get(section) ?? new Set<Element>()
        seen.set(section, rows)
        if (rows.size >= 3 && !rows.has(entry.row)) {
          dropped.add(entry.row)
          continue
        }
        rows.add(entry.row)
      }
      const component = { ...describe(current?.secret ? { ...entry, secret: true } : entry), offPage: true, section, actions: [] }
      found.push(component)
    }
    const more = dropped.size + Math.max(0, found.length - 100)
    const result = [...found.filter(entry => entry.component !== "link"),
      ...found.filter(entry => entry.component === "link")].slice(0, 100)
    if (more) result.push(moreOf(more))
    if (walked?.skips.size) result.push({
      ref: "closed", component: "closed", closed: [...new Set(walked.skips.values())],
      note: msg.walkSkipNote(walked.skips).trimStart(), actions: [],
    })
    if (!text && !kind) result.push(...linkTrailer(scanner.countLinks()))
    return result
  } catch (error) {
    return { error: msg.unreadClosed(msg.messageOf(error)) }
  }
}
