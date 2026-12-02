// Adapted from UI SDK page/agent/agent.ts at b5468c6.
import type { Dispatch } from "./dispatch"
import { click, panelOf, panelReady, quiet, until } from "./dom"
import { actionAlias, find, fromPlace, holder } from "./find"
import * as msg from "./messages"
import type { Entry } from "./scan"
import type { AgentStep } from "./types"

interface Place { ref: string; label: string; replacing: boolean }
interface Capture { entry: Entry; path: string[] }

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
      ])).map(item => ({ ref: entry.ref, label: item.label, replacing }))
    })
}

async function enter(ctx: Dispatch, place: Place) {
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
  await until(() => {
    const current = at(ctx, entry)
    after = current?.items?.some(each => each.el === item && each.selected) ? selected(current) : []
    return !!after.length && panelReady(item, true)
  })
  if (after.length) await quiet()
  const ready = !!after.length && item.getAttribute(stateAttr) === "true"
  if (status === "satisfied") return { ready, alreadySelected: true, restore: async () => {} }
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
          return { target: el, affected, satisfied: selectedNow.includes(el), run: click }
        }, "inverse")
        if (status === "done") await until(() => el.getAttribute("aria-expanded") === "true" && panelReady(el, true))
      }
    }
    await quiet()
  }
  return { ready, alreadySelected: false, restore }
}

export async function walk(ctx: Dispatch, match?: (entries: Entry[]) => Entry | undefined) {
  const captures = new Map<string, Capture>()
  const outline: { path: string; labels: string[] }[] = []
  const routes: { route: Place[]; revealed: Set<string> }[] = []
  let budget = 24
  async function visit(route: Place[], known: Set<string>) {
    const start = listed(ctx)
    const previous = new Set(start.map(each => each.ref))
    const closed = places(start, known)
    for (const replacing of [false, true]) {
      const beforeRoutes = routes.length
      for (const place of closed.filter(each => each.replacing === replacing)) {
        if (ctx.signal?.aborted || budget-- <= 0) return
        const entered = await enter(ctx, place)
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
  return { captures: [...captures.values()], outline, routes }
}

export async function search(ctx: Dispatch, step: AgentStep, seen: (entries: Entry[]) => void) {
  const action = actionAlias(step.action)
  const text = typeof step.args?.[0] === "string" ? step.args[0] : undefined
  const match = (entries: Entry[]) => find(entries, step.ref, action, text)
  const result = await walk(ctx, match)
  seen(result.captures.map(({ entry }) => entry))
  if (ctx.signal?.aborted) msg.fail(msg.cancelled(step.ref, action))
  if (result.routes.length > 1) msg.fail(msg.ambiguousPlaces(fromPlace(step.ref)?.name ?? step.ref, result.routes.map(({ route }) => route.map(each => each.label))))
  const winner = result.routes[0]
  if (winner) {
    const restores: (() => Promise<void>)[] = []
    let committed = false
    try {
      let revealed: Entry[] = []
      for (const place of winner.route) {
        const before = new Set(listed(ctx).map(entry => entry.ref))
        const entered = await enter(ctx, place)
        if (entered) restores.push(entered.restore)
        if (!entered?.ready) return { outline: msg.outline(result.outline) }
        // A skipped restore can leave the route open, so reuse its original reveal set in that case.
        revealed = listed(ctx).filter(entry => entered.alreadySelected ? winner.revealed.has(entry.ref) : !before.has(entry.ref))
      }
      const current = match(revealed)
      if (current) {
        committed = true
        return { entry: current }
      }
    } finally {
      if (!committed) for (const restore of restores.reverse()) await restore()
    }
  }
  return { outline: msg.outline(result.outline) }
}
