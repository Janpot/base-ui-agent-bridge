// Adapted from UI SDK page/agent/agent.ts at b5468c6.
import type { Dispatch } from "./dispatch"
import { click, quiet, until } from "./dom"
import { find, fromPlace, holder } from "./find"
import * as msg from "./messages"
import { panelOf, panelReady } from "./perform"
import type { Entry } from "./scan"
import type { AgentStep } from "./types"

interface Place { ref: string; label: string; replacing: boolean }
interface Capture { entry: Entry; path: string[] }

const selected = (entry: Entry) => entry.items?.filter(each => each.selected).map(each => each.el) ?? []
const listed = (ctx: Dispatch) => ctx.scanner.scan().filter(entry => entry.listed)
const at = (ctx: Dispatch, ref: string) => listed(ctx).find(entry => entry.ref === ref)
export function places(entries: Entry[], known = new Set<string>()): Place[] {
  return entries.filter(entry => holder(entry) && entry.actions.length && !known.has(entry.ref) && !entry.secret)
    .flatMap(entry => (entry.items ?? []).filter(item => !item.selected && !item.disabled && !entry.reader.marks.confirm([
      entry.found.anchor, item.el, ...selected(entry),
    ])).map(item => ({ ref: entry.ref, label: item.label,
      replacing: entry.found.kind === "tabs" || selected(entry).length > 0 })))
}

async function enter(ctx: Dispatch, place: Place) {
  const entry = at(ctx, place.ref)
  if (!entry || !entry.actions.length) return
  const tabs = entry.found.kind === "tabs"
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
  const ready = await until(() => {
    const current = at(ctx, place.ref)
    if (!current || current.found.anchor !== entry.found.anchor ||
      !current.items?.some(each => each.el === item && each.selected)) return false
    after = selected(current)
    return panelReady(item, true, tabs ? "tabpanel" : "region")
  })
  if (ready) await quiet()
  if (status === "satisfied") return { ready, restore: async () => {} }
  if (!after.length) return
  const displaced = before.filter(el => !after.includes(el))
  const restore = async () => {
    const current = at(ctx, place.ref)
    if (!current || current.found.anchor !== entry.found.anchor) return
    const now = selected(current)
    if (!now.includes(item) || now.some(el => !after.includes(el))) return
    const target = tabs ? displaced[0] : item
    const affected = [entry.found.anchor, item, ...displaced]
    if (!target || affected.some(el => !el.isConnected) || current.reader.marks.confirm(affected)) return
    if (tabs && current.items?.filter(each => each.el === target).length !== 1) return
    const labelOf = (el: HTMLElement) => current.items?.find(each => each.el === el)?.label ?? ""
    const panel = panelOf(item)
    const restore = await ctx.run(current, tabs ? "setValue" : "close", [labelOf(target)], fresh => {
      const currentItems = selected(fresh)
      if (!currentItems.includes(item) || currentItems.some(el => !after.includes(el))) return
      return { target, affected, run: click }
    }, "inverse")
    if (restore !== "done") return
    await until(() => tabs ? panelReady(target, true, "tabpanel") : panelReady(item, false, "region", panel))
    if (!tabs) {
      for (const el of displaced) {
        const status = await ctx.run(current, "open", [labelOf(el)], fresh => {
          const selectedNow = selected(fresh)
          if (selectedNow.some(each => !before.includes(each)) || !fresh.items?.some(each => each.el === el)) return
          return { target: el, affected, satisfied: selectedNow.includes(el), run: click }
        }, "inverse")
        if (status === "done") await until(() => panelReady(el, true, "region"))
      }
    }
    await quiet()
  }
  return { ready, restore }
}

async function walk(ctx: Dispatch, match?: (entries: Entry[]) => Entry | undefined) {
  const captures = new Map<string, Capture>()
  const outline: { path: string; labels: string[] }[] = []
  const routes: { route: Place[]; entry: Entry }[] = []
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
          const found = match?.(revealed)
          if (found) routes.push({ route: next, entry: found })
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

export function readClosed(ctx: Dispatch) {
  return walk(ctx)
}

export async function search(ctx: Dispatch, step: AgentStep, seen: (entries: Entry[]) => void) {
  const action = step.action === "click" ? "press" : step.action
  const text = typeof step.args?.[0] === "string" ? step.args[0] : undefined
  const result = await walk(ctx, entries => find(entries, step.ref, action, text))
  seen(result.captures.map(({ entry }) => entry))
  if (ctx.signal?.aborted) msg.fail(msg.cancelled(step.ref, action))
  if (result.routes.length > 1) msg.fail(msg.ambiguousPlaces(fromPlace(step.ref)?.name ?? step.ref, result.routes.map(({ route }) => route.map(each => each.label))))
  const winner = result.routes[0]
  if (winner) {
    const restores: (() => Promise<void>)[] = []
    let committed = false
    try {
      for (const place of winner.route) {
        const entered = await enter(ctx, place)
        if (entered) restores.push(entered.restore)
        if (!entered?.ready) return { outline: msg.outline(result.outline) }
      }
      const current = at(ctx, winner.entry.ref)
      if (current && find([current], step.ref, action, text)) {
        committed = true
        return { entry: current }
      }
    } finally {
      if (!committed) for (const restore of restores.reverse()) await restore()
    }
  }
  return { outline: msg.outline(result.outline) }
}
