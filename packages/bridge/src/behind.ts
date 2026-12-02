// Adapted from UI SDK page/agent/agent.ts at b5468c6.
import type { Dispatch } from "./dispatch"
import { click, elements, frame, frames, panelOf, panelReady, shown, task, until } from "./dom"
import { accordionAction, actionAlias, find, fromPlace, holder, itemMatches, itemPlace, scopedPopup, unique } from "./find"
import { byLinks, portalOf } from "./marks"
import * as msg from "./messages"
import type { Entry } from "./scan"
import { compact, fold } from "./text"
import type { AgentStep } from "./types"

interface Place { ref: string; label: string; el: HTMLElement; replacing: boolean }
interface Capture { entry: Entry; path: string[] }
type Skips = Map<string, string>

const selected = (entry: Entry) => entry.items?.filter(each => each.selected).map(each => each.el) ?? []
const listed = (ctx: Dispatch) => ctx.scanner.scan().filter(entry => entry.listed)
function at(ctx: Dispatch, target: Entry | string) {
  const entry = ctx.scanner.lookup(target)
  if (entry?.listed) return entry
}
export function places(entries: Entry[], known = new Set<string>()): Place[] {
  return entries.filter(entry => holder(entry) && entry.actions.length && !known.has(entry.ref) && !entry.secret)
    .flatMap(entry => {
      const current = selected(entry)
      const replacing = entry.found.kind === "tabs" || current.length > 0
      return (entry.items ?? []).filter(item => !item.selected && !item.disabled && !entry.reader.marks.confirm([
        entry.found.anchor, item.el, ...current,
      ])).map(item => ({ ref: entry.ref, label: item.label, el: item.el, replacing }))
    })
}

function frontPopup(entries: Entry[]) {
  const popups = entries.flatMap(entry => {
    const el = entry.found.popup
    return entry.state.open && el && !el.matches("dialog") && (el.matches("[role=menu],[role=listbox]") || portalOf(el))
      ? [{ entry, el }] : []
  })
  return popups.reduce<(typeof popups)[number] | undefined>((front, next) => {
    if (!front || [...next.entry.reader.marks.chain(next.el)].includes(front.el)) return next
    if ([...front.entry.reader.marks.chain(front.el)].includes(next.el)) return front
    if (front.entry.covered !== next.entry.covered) return front.entry.covered ? next : front
    const a = front.el.getBoundingClientRect()
    const b = next.el.getBoundingClientRect()
    const left = Math.max(a.left, b.left), right = Math.min(a.right, b.right)
    const top = Math.max(a.top, b.top), bottom = Math.min(a.bottom, b.bottom)
    if (left < right && top < bottom) {
      const hit = document.elementsFromPoint((left + right) / 2, (top + bottom) / 2)
        .find(el => next.el.contains(el) || front.el.contains(el))
      if (hit) return next.el.contains(hit) ? next : front
    }
    return front.el.compareDocumentPosition(next.el) & Node.DOCUMENT_POSITION_FOLLOWING ? next : front
  }, undefined)
}

function edited(trigger: HTMLElement) {
  const panels = byLinks(trigger, "aria-controls")
  if (trigger.id) panels.push(...elements(trigger.ownerDocument, "[aria-labelledby]").filter(panel =>
    byLinks(panel, "aria-labelledby").includes(trigger)))
  return panels.some(panel => Array.from(panel.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
    "input:not([type=checkbox],[type=radio],[type=hidden],[type=button],[type=submit],[type=reset],[type=image]),textarea",
  )).some(field => {
    if (!(field instanceof HTMLInputElement)) return field.value !== field.defaultValue.replace(/\r\n?/g, "\n")
    if (field.value === field.defaultValue) return false
    // Let the browser apply the input type's value sanitization with the same constraints.
    const pristine = field.ownerDocument.createElement("input")
    pristine.min = field.min
    pristine.max = field.max
    pristine.step = field.step
    pristine.multiple = field.multiple
    pristine.type = field.type
    pristine.defaultValue = field.defaultValue
    return field.value !== pristine.value
  }))
}

function placeName(entry: Entry, el: HTMLElement) {
  return !entry.secret && entry.items?.find(item => item.el === el)?.label || entry.ref
}

function skipOutsidePopup(front: ReturnType<typeof frontPopup>, target: HTMLElement, place: string, skips: Skips, restoring = false) {
  if (front && !front.el.contains(target)) {
    const { entry: popup } = front
    skips.set(msg.skippedForPopup(place, popup.secret ? popup.found.kind : popup.label ?? popup.found.kind, restoring), place)
    return true
  }
  return false
}

function skipUnsafeClick(ctx: Dispatch, entry: Entry, target: HTMLElement, displacing: (el: HTMLElement) => boolean,
  skips: Skips, restoring = false) {
  const place = placeName(entry, target)
  if (skipOutsidePopup(frontPopup(listed(ctx)), target, place, skips, restoring)) return true
  const draft = entry.allItems?.find(item => item.selected && displacing(item.el) && edited(item.el))
  if (draft) {
    skips.set(msg.skippedForDraft(place, placeName(entry, draft.el), restoring), place)
    return true
  }
  return false
}

async function enter(ctx: Dispatch, place: Place, skips: Skips, scope?: string) {
  const entry = at(ctx, place.ref)
  if (!entry || !entry.actions.length) return
  const tabs = entry.found.kind === "tabs"
  const stateAttr = tabs ? "aria-selected" : "aria-expanded"
  const action = tabs ? "setValue" : "open"
  let destination: HTMLElement | undefined
  let before: HTMLElement[] = []
  const status = await ctx.run(entry, action, [place.label], fresh => {
    const matches = fresh.items?.filter(each => each.label === place.label)
    if (matches?.length !== 1) return
    const target = matches[0].el
    const named = !!place.label && scope?.split(">").some(part => fold(compact(part)) === fold(place.label))
    if (skipUnsafeClick(ctx, fresh, target, el => !named && !matches[0].selected && el !== target, skips)) return
    destination = target
    const displaced = selected(fresh)
    return {
      target, chosen: [target], displaced, satisfied: matches[0].selected,
      run(el) {
        before = displaced
        click(el)
      },
    }
  }, "speculative")
  if (status === "skipped" || !destination) return
  const item = destination
  let after: HTMLElement[] = []
  const readSelection = () => {
    const current = at(ctx, entry)
    after = current?.items?.some(each => each.el === item && each.selected) ? selected(current) : []
    return !!after.length
  }
  if (!await until(() => panelReady(item, true) && readSelection())) readSelection()
  if (after.length) {
    const panel = panelOf(item)
    if (status === "done" && panel && shown(panel, true)) {
      await frames()
      await task()
    } else await frame()
  }
  const ready = !!after.length && item.getAttribute(stateAttr) === "true"
  if (status === "satisfied") return { ready, item, alreadySelected: true, restore: async () => {} }
  if (!after.length) return
  const displaced = before.filter(el => !after.includes(el))
  const restore = async () => {
    const current = at(ctx, entry)
    if (!current) return
    const now = selected(current)
    if (!now.includes(item) || now.some(el => !after.includes(el))) return
    const target = tabs ? displaced[0] : item
    const affected = [entry.found.anchor, item, ...displaced]
    if (!target || affected.some(el => !el.isConnected) || current.reader.marks.confirm(affected)) return
    if (tabs && current.items?.filter(each => each.el === target).length !== 1) return
    const labelOf = (el: HTMLElement) => current.items?.find(each => each.el === el)?.label ?? ""
    const panel = panelOf(target)
    const inverseStatus = await ctx.run(current, tabs ? "setValue" : "close", [labelOf(target)], fresh => {
      const currentItems = selected(fresh)
      if (!currentItems.includes(item) || currentItems.some(el => !after.includes(el))) return
      if (skipUnsafeClick(ctx, fresh, target, el => el === item, skips, true)) return
      return { target, affected, run: click }
    }, "inverse")
    if (inverseStatus !== "done") return
    await until(() => target.getAttribute(stateAttr) === String(tabs) &&
      panelReady(target, tabs, panel))
    if (!tabs) {
      for (const el of displaced) {
        const status = await ctx.run(current, "open", [labelOf(el)], fresh => {
          const selectedNow = selected(fresh)
          if (selectedNow.some(each => !before.includes(each)) || !fresh.items?.some(each => each.el === el)) return
          if (!selectedNow.includes(el) && skipUnsafeClick(ctx, fresh, el, each => each !== el, skips, true)) return
          return { target: el, affected, satisfied: selectedNow.includes(el), run: click }
        }, "inverse")
        if (status === "done") await until(() => el.getAttribute("aria-expanded") === "true" && panelReady(el, true))
      }
    }
    await frame()
  }
  return { ready, item, alreadySelected: false, restore }
}

export async function insideItem(ctx: Dispatch, entry: Entry, step: AgentStep, seen: (entries: Entry[]) => void) {
  const action = actionAlias(step.action)
  const arg = step.args?.[0]
  if (typeof arg !== "string" || (action !== "setValue" && !accordionAction(action) && action !== "press") ||
      itemMatches(entry, arg).length) return
  const named = itemPlace(entry, step.ref)
  if (named.length > 1) msg.fail(msg.ambiguousItem(entry, step.ref, named.map(item => item.label)))
  if (!named.length) return
  const item = named[0]
  const destination = item.selected ? undefined : places([entry]).find(place => place.el === item.el)
  if (!item.selected && !destination) return
  const entered = destination && await enter(ctx, destination, new Map())
  let committed = false
  try {
    if (destination && !entered?.ready) return
    const panel = panelOf(entered?.item ?? item.el)
    if (!panel) return
    const entries = listed(ctx).filter(other => [...other.reader.marks.chain(other.found.anchor)].includes(panel))
    seen(entries)
    const candidates = entries.filter(other => !other.secret && (other.actions.includes(action) ||
      (action === "setValue" && other.found.kind === "accordion" && other.actions.includes("open")) ||
      (action === "press" && holder(other) && other.actions.length)))
    const exact = candidates.filter(other => itemMatches(other, arg, false).length)
    const winner = unique(exact.length ? exact : candidates.filter(other => itemMatches(other, arg).length), arg)
    if (winner) {
      const matches = itemMatches(winner, arg)
      if (matches.length > 1) msg.fail(msg.ambiguousItem(winner, arg, matches.map(item => item.label)))
      committed = true
      return winner
    }
  } finally {
    if (!committed) await entered?.restore()
  }
}

export async function walk(ctx: Dispatch, match?: (entries: Entry[]) => Entry | undefined, scope?: string) {
  const captures = new Map<string, Capture>()
  const outline: { path: string; labels: string[] }[] = []
  const routes: { route: Place[]; revealed: Set<string> }[] = []
  const skips: Skips = new Map()
  let budget = 24
  async function visit(route: Place[], known: Set<string>) {
    const start = listed(ctx)
    const previous = new Set(start.map(each => each.ref))
    const front = frontPopup(start)
    const closed = places(start, known).filter(place => !skipOutsidePopup(front, place.el, place.label, skips))
    for (const replacing of [false, true]) {
      const beforeRoutes = routes.length
      for (const place of closed.filter(each => each.replacing === replacing)) {
        if (ctx.signal?.aborted || budget-- <= 0) return
        const entered = await enter(ctx, place, skips, scope)
        if (!entered) continue
        try {
          if (!entered.ready) continue
          const next = [...route, place]
          const path = next.map(each => each.label)
          const entries = listed(ctx)
          const revealed = entries.filter(entry => !previous.has(entry.ref))
          const labels = revealed.flatMap(entry => entry.label ?? [])
          if (labels.length) outline.push({ path: path.join(" > "), labels })
          for (const entry of revealed) if (!captures.has(entry.ref)) captures.set(entry.ref, { entry, path })
          if (match?.(revealed)) routes.push({ route: next, revealed: new Set(revealed.map(entry => entry.ref)) })
          else await visit(next, new Set([...known, ...previous]))
        } finally {
          await entered.restore()
        }
      }
      if (routes.length > beforeRoutes) break
    }
  }
  await visit([], new Set())
  return { captures: [...captures.values()], outline, routes, skips }
}

export async function search(ctx: Dispatch, step: AgentStep, seen: (entries: Entry[]) => void) {
  const action = actionAlias(step.action)
  const text = typeof step.args?.[0] === "string" ? step.args[0] : undefined
  const match = (entries: Entry[]) => {
    const entry = find(entries, step.ref, action, text)
    return entry ? { entry, button: undefined } : scopedPopup(entries, step)
  }
  const scope = fromPlace(step.ref)
  const result = await walk(ctx, entries => match(entries)?.entry, scope?.place)
  seen(result.captures.map(({ entry }) => entry))
  if (ctx.signal?.aborted) msg.fail(msg.cancelled(step.ref, action))
  if (result.routes.length > 1) msg.fail(msg.ambiguousPlaces(scope?.name ?? step.ref, result.routes.map(({ route }) => route.map(each => each.label))) +
    msg.walkSkipNote(result.skips))
  const winner = result.routes[0]
  if (winner) {
    const restores: (() => Promise<void>)[] = []
    let committed = false
    try {
      let entries: Entry[] = []
      let revealed: Entry[] = []
      for (const place of winner.route) {
        const before = new Set(listed(ctx).map(entry => entry.ref))
        const entered = await enter(ctx, place, result.skips, scope?.place)
        if (entered) restores.push(entered.restore)
        if (!entered?.ready) {
          revealed = []
          break
        }
        // A skipped restore can leave the route open, so reuse its original reveal set in that case.
        entries = listed(ctx)
        revealed = entries.filter(entry => entered.alreadySelected ? winner.revealed.has(entry.ref) : !before.has(entry.ref))
      }
      const current = match(revealed)
      if (current) {
        ctx.checkEarlier?.(entries)
        committed = true
        return current
      }
    } finally {
      if (!committed) for (const restore of restores.reverse()) await restore()
    }
  }
  return { outline: msg.outline(result.outline), skipped: msg.walkSkipNote(result.skips) }
}
