// Adapted from UI SDK page/agent/agent.ts at b5468c6.
import type { Dispatch } from "./dispatch"
import { click, elements, frame, frames, otherLinkTarget, panelReady, sameDocumentFragment, shown, task, until } from "./dom"
import { expandingPanels } from "./drivers/driver"
import { accordionAction, actionAlias, availableAlias, find, findInOwner, fromPlace, itemMatches, itemPlace,
  matchingLinks, matchPress, openOwner, scopedPopup, unique, uniqueLink } from "./find"
import { byLinks, portalOf } from "./marks"
import * as msg from "./messages"
import type { Entry } from "./scan"
import { compact, fold } from "./text"
import type { AgentStep } from "./types"

interface Place { ref: string; label: string; el: HTMLElement; replacing: boolean }
interface Capture { entry: Entry; path: string[]; addedButtons?: true }
type Skips = Map<string, string>

const selected = (entry: Entry) => entry.items?.filter(each => each.selected).map(each => each.el) ?? []
function canReveal(entry: Entry, trigger: HTMLElement) {
  const anchor = trigger.closest("a[href]")
  return !anchor || (entry.found.kind === "tabs" && anchor instanceof HTMLAnchorElement && !otherLinkTarget(anchor) &&
    sameDocumentFragment(anchor.href, anchor.ownerDocument))
}

function skipLink(entry: Entry, target: HTMLElement, current: HTMLElement[], skips?: Skips, restoring = false) {
  const link = !canReveal(entry, target) ? target : current.find(el => !canReveal(entry, el))
  if (!link) return false
  const place = placeName(entry, target)
  skips?.set(msg.skippedForLink(place, placeName(entry, link), restoring), place)
  return true
}

export function places(entries: Entry[], known = new Set<string>(), skips?: Skips): Place[] {
  return entries.filter(entry => entry.driver.panels && !entry.driver.panels.explicitOnly &&
    entry.actions.length && !known.has(entry.ref) && !entry.secret)
    .flatMap(entry => {
      const current = selected(entry)
      const replacing = !entry.driver.panels!.exit || current.length > 0
      return entry.items!.filter(item => !item.selected && !item.disabled && !skipLink(entry, item.el, current, skips) && !entry.reader.marks.confirm([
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

function skipOutsidePopup(front: ReturnType<typeof frontPopup>, target: HTMLElement, place: string, skips: Skips, { restoring = false } = {}) {
  if (front && !front.el.contains(target)) {
    const { entry: popup } = front
    skips.set(msg.skippedForPopup(place, popup.secret ? popup.found.kind : popup.label ?? popup.found.kind, restoring), place)
    return true
  }
  return false
}

function skipUnsafeClick(ctx: Dispatch, entry: Entry, target: HTMLElement, displacing: (el: HTMLElement) => boolean,
  skips: Skips, { restoring = false } = {}) {
  if (skipLink(entry, target, selected(entry), skips, restoring)) return true
  const place = placeName(entry, target)
  if (skipOutsidePopup(frontPopup(ctx.listed()), target, place, skips, { restoring })) return true
  const draft = entry.rawItems?.find(item => item.selected && displacing(item.el) && edited(item.el))
  if (draft) {
    skips.set(msg.skippedForDraft(place, placeName(entry, draft.el), restoring), place)
    return true
  }
  return false
}

async function enter(ctx: Dispatch, place: Place, skips: Skips, scope?: string) {
  const entry = ctx.at(place.ref)
  if (!entry || !entry.actions.length) return
  // The anchor can change drivers while the walk is in progress.
  const { find: findPanel, state: stateAttr, enter: action, exit } = entry.driver.panels ?? expandingPanels
  const reselect = !exit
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
  }, { mode: "speculative" })
  if (status === "skipped" || !destination) return
  const item = destination
  let after: HTMLElement[] = []
  const readSelection = () => {
    const current = ctx.at(entry)
    after = current?.items?.some(each => each.el === item && each.selected) ? selected(current) : []
    return !!after.length
  }
  if (!await until(() => panelReady(item, { open: true, find: findPanel }) && readSelection())) readSelection()
  if (after.length) {
    const panel = findPanel(item)
    if (status === "done" && panel && shown(panel, { seen: true })) {
      await frames()
      await task()
    } else await frame()
  }
  const ready = !!after.length && item.getAttribute(stateAttr) === "true"
  if (status === "satisfied") return { ready, item, alreadySelected: true, restore: async () => {} }
  if (!after.length) return
  const displaced = before.filter(el => !after.includes(el))
  const restore = async () => {
    const current = ctx.at(entry)
    if (!current) return
    const now = selected(current)
    if (!now.includes(item) || now.some(el => !after.includes(el))) return
    const target = reselect ? displaced[0] : item
    const affected = [entry.found.anchor, item, ...displaced]
    if (!target || affected.some(el => !el.isConnected) || current.reader.marks.confirm(affected)) return
    if (reselect && current.items?.filter(each => each.el === target).length !== 1) return
    const labelOf = (el: HTMLElement) => current.items?.find(each => each.el === el)?.label ?? ""
    const panel = findPanel(target)
    const inverseStatus = await ctx.run(current, exit ?? action, [labelOf(target)], fresh => {
      if (skipUnsafeClick(ctx, fresh, target, el => el === item, skips, { restoring: true })) return
      return { target, affected, run: click }
    }, { mode: "inverse" })
    if (inverseStatus !== "done") return
    await until(() => target.getAttribute(stateAttr) === String(reselect) &&
      panelReady(target, { open: reselect, prior: panel, find: findPanel }))
    if (exit) {
      for (const el of displaced) {
        const status = await ctx.run(current, action, [labelOf(el)], fresh => {
          const selectedNow = selected(fresh)
          if (selectedNow.some(each => !before.includes(each)) || !fresh.items?.some(each => each.el === el)) return
          if (!selectedNow.includes(el) && skipUnsafeClick(ctx, fresh, el, each => each !== el, skips, { restoring: true })) return
          return { target: el, affected, satisfied: selectedNow.includes(el), run: click }
        }, { mode: "inverse" })
        if (status === "done") await until(() => el.getAttribute(stateAttr) === "true" && panelReady(el, { open: true, find: findPanel }))
      }
    }
    await frame()
  }
  return { ready, item, alreadySelected: false, restore }
}

export function itemPanel(entry: Entry, step: AgentStep) {
  const action = actionAlias(step.action)
  const arg = step.args?.[0]
  if (typeof arg !== "string" || action === "press" && entry.driver.panels?.explicitOnly ||
      (action !== "setValue" && !accordionAction(action) && action !== "press") ||
      itemMatches(entry, arg, { exactOnly: true }).length) return []
  return itemPlace(entry, step.ref)
}

function inPanel(entries: Entry[], owner: Entry, item: HTMLElement) {
  const panel = (owner.driver.panels ?? expandingPanels).find(item)
  return panel ? entries.filter(entry => [...entry.reader.marks.chain(entry.found.anchor)].includes(panel)) : []
}

function nestedItem(entries: Entry[], entry: Entry, step: AgentStep) {
  const action = actionAlias(step.action)
  const arg = step.args?.[0]
  const candidates = entries.filter(other => !other.secret && (other.actions.includes(action) ||
    availableAlias(other, action) ||
    (action === "press" && other.driver.panels && other.actions.length)))
  const exact = candidates.filter(other => itemMatches(other, arg, { exactOnly: true }).length)
  const winner = unique(exact.length || itemMatches(entry, arg).length
    ? exact : candidates.filter(other => itemMatches(other, arg).length), String(arg))
  if (winner) {
    const matches = itemMatches(winner, arg)
    if (matches.length > 1) msg.fail(msg.ambiguousItem(winner, arg, matches.map(item => item.label)))
    return winner
  }
}

async function insideItem(ctx: Dispatch, entry: Entry, step: AgentStep, seen: (entries: Entry[]) => void, skips: Skips) {
  const named = itemPanel(entry, step)
  if (named.length > 1) msg.fail(msg.ambiguousItem(entry, step.ref, named.map(item => item.label)))
  if (!named.length) return
  const item = named[0]
  if (item.selected) return nestedItem(inPanel(ctx.listed(), entry, item.el), entry, step)
  const destination = places([entry], undefined, skips).find(place => place.el === item.el)
  if (!destination) return
  const entered = await enter(ctx, destination, skips)
  let committed = false
  try {
    if (!entered?.ready) return
    const entries = inPanel(ctx.listed(), entry, entered.item)
    seen(entries)
    const winner = nestedItem(entries, entry, step)
    committed = !!winner
    return winner
  } finally {
    if (!committed) await entered?.restore()
  }
}

type Route = { route: Place[]; revealed: Entry[]; buttonOwners: Entry[] }
type ReplayMatch = { entry: Entry; button?: string; el?: HTMLElement; restoreLookup?: () => Promise<void> }

function visibleButtons(entry: Entry) {
  return entry.buttons.filter(({ el }) => shown(el, { seen: true }))
}

function revealedButtonOwners(entries: Entry[], previous: Map<string, Entry["buttons"]>) {
  return entries.flatMap(entry => {
    const buttons = previous.get(entry.ref)
    if (!buttons) return []
    const added = visibleButtons(entry).filter(({ el }) => !buttons.some(button => button.el === el))
    return added.length ? [{ ...entry, buttons: added }] : []
  })
}

function labelCounts(entries: Entry[]) {
  const counts = new Map<string, number>()
  for (const { found, label } of entries) {
    if (found.kind !== "link" && label) counts.set(label, (counts.get(label) ?? 0) + 1)
  }
  return counts
}

export async function walk(ctx: Dispatch, { match, scope, links = false }: {
  match?: (entries: Entry[], item: HTMLElement, buttonOwners: Entry[]) => Entry | undefined
  scope?: string
  links?: boolean
} = {}) {
  const captures = new Map<string, Capture>()
  const initialLabels = labelCounts(ctx.listed(links))
  const outline: { path: string; labels: string[] }[] = []
  const routes: Route[] = []
  const visited: Route[] = []
  const skips: Skips = new Map()
  let budget = 24
  async function visit(route: Place[], known: Set<string>) {
    const start = ctx.listed(links)
    const previous = new Set(start.map(each => each.ref))
    const front = frontPopup(start)
    const closed = places(start, known, skips).filter(place => !skipOutsidePopup(front, place.el, place.label, skips))
    for (const replacing of [false, true]) {
      const beforeRoutes = routes.length
      for (const place of closed.filter(each => each.replacing === replacing)) {
        if (ctx.signal?.aborted || budget-- <= 0) return
        const before = !match || links ? new Map(ctx.listed().map(entry => [entry.ref, visibleButtons(entry)])) : new Map()
        const entered = await enter(ctx, place, skips, scope)
        if (!entered) continue
        try {
          if (!entered.ready) continue
          const next = [...route, place]
          const path = next.map(each => each.label)
          const entries = ctx.listed(links)
          const revealed = entries.filter(entry => !previous.has(entry.ref))
          const counts = labelCounts(entries)
          const labels = revealed.flatMap(({ found, label }) => {
            if (found.kind === "link" || !label || counts.get(label)! <= (initialLabels.get(label) ?? 0)) return []
            counts.set(label, counts.get(label)! - 1)
            return [label]
          })
          if (labels.length) outline.push({ path: path.join(" > "), labels })
          for (const entry of revealed) if (!captures.has(entry.ref)) captures.set(entry.ref, { entry, path })
          const buttonOwners = revealedButtonOwners(entries, before)
          if (!match) for (const entry of buttonOwners) {
            if (!entry.secret) {
              const key = JSON.stringify([entry.ref, path])
              if (!captures.has(key)) captures.set(key, { entry: { ...entry, items: undefined, text: [] }, path, addedButtons: true })
            }
          }
          const found = { route: next, revealed, buttonOwners }
          if (match?.(revealed, entered.item, buttonOwners)) routes.push(found)
          else {
            if (match) visited.push(found)
            await visit(next, new Set([...known, ...previous]))
          }
        } finally {
          await entered.restore()
        }
      }
      if (routes.length > beforeRoutes) break
    }
  }
  await visit([], new Set())
  return { captures: [...captures.values()], outline, routes, visited, skips }
}

export async function search(ctx: Dispatch, step: AgentStep, seen: (entries: Entry[]) => void,
  namedOwner: Entry | undefined, liveFallback: () => Entry | undefined) {
  const action = actionAlias(step.action)
  const text = typeof step.args?.[0] === "string" ? step.args[0] : undefined
  const exact = (entries: Entry[]) => {
    const entry = find(entries, step.ref, action, { text })
    if (entry && !itemPanel(entry, step).length) return entry
  }
  const near = (entries: Entry[]) => find(entries, step.ref, action, { text, near: true })
  const scope = fromPlace(compact(step.ref))
  const named = namedOwner && itemPanel(namedOwner, step)
  const destination = named?.length === 1 && !named[0].selected ? named[0].el : undefined
  let panelEntries: Entry[] = []
  const popupMatches = new Set<Entry>()
  const barePress = action === "press" && !step.args?.length
  const links = action === "press"
  const result = await walk(ctx, {
    links,
    scope: scope?.place,
    match(entries, item, buttonOwners) {
      if (item === destination) panelEntries = inPanel(entries, namedOwner!, item)
      const entry = exact(entries)
      if (!entry && barePress) {
        const owner = openOwner([...entries, ...buttonOwners], step.ref)
        if (owner) popupMatches.add(owner)
      }
      return entry
    },
  })
  const { skips } = result
  seen(result.captures.map(({ entry }) => entry))
  if (ctx.signal?.aborted) msg.fail(msg.cancelled(step.ref, action))

  const replay = async (routes: Route[], match: (entries: Entry[], item: HTMLElement, buttonOwners: Entry[]) =>
    ReplayMatch | undefined): Promise<ReplayMatch | undefined> => {
    if (routes.length > 1) msg.fail(msg.ambiguousPlaces(scope?.name ?? step.ref, routes.map(({ route }) => route.map(each => each.label))) +
      msg.walkSkipNote(skips))
    const winner = routes[0]
    if (!winner) return
    const restores: (() => Promise<void>)[] = []
    const restoreLookup = async () => {
      for (const restore of restores.reverse()) await restore()
    }
    let committed = false
    try {
      let entries: Entry[] = []
      let revealed: Entry[] = []
      let buttonOwners: Entry[] = []
      let item: HTMLElement | undefined
      for (const place of winner.route) {
        const start = ctx.listed(links)
        const before = new Set(start.map(entry => entry.ref))
        const beforeButtons = new Map(start.map(entry => [entry.ref, visibleButtons(entry)]))
        const entered = await enter(ctx, place, skips, scope?.place)
        if (entered) restores.push(entered.restore)
        if (!entered?.ready) {
          item = undefined
          break
        }
        // A skipped restore can leave the route open, so reuse its original reveal set in that case.
        item = entered.item
        entries = ctx.listed(links)
        revealed = entries.filter(entry => entered.alreadySelected
          ? winner.revealed.some(original => original.ref === entry.ref) : !before.has(entry.ref))
        buttonOwners = entered.alreadySelected ? entries.flatMap(entry => {
          const original = winner.buttonOwners.find(each => each.ref === entry.ref)
          return original ? [{ ...entry, buttons: visibleButtons(entry).filter(button =>
            original.buttons.some(each => each.el === button.el)) }] : []
        }) : revealedButtonOwners(entries, beforeButtons)
      }
      const current = item && match(revealed, item, buttonOwners)
      if (current) {
        ctx.checkEarlier?.(entries)
        committed = true
        return current.el ? { ...current, restoreLookup } : current
      }
    } finally {
      if (!committed) await restoreLookup()
    }
  }

  const component = (entry?: Entry) => entry && { entry }
  let match = await replay(result.routes, entries => component(exact(entries)))
  if (!match && action !== "expect") {
    const live = liveFallback()
    if (live) {
      if (destination && live.ref === namedOwner?.ref) {
        const route = result.visited.find(each => each.route.at(-1)?.el === destination)
        if (route && nestedItem(panelEntries, live, step)) {
          match = await replay([route], (entries, item) => component(nestedItem(inPanel(entries, live, item), live, step)))
        }
      } else {
        match = component(await insideItem(ctx, live, step, seen, skips))
      }
      match ??= { entry: live }
    }
    if (!match) {
      const fallback = (entries: Entry[]) => find(entries, step.ref, action, { text }) ?? near(entries)
      const behind = await replay(result.visited.filter(({ revealed }) => fallback(revealed)),
        entries => component(fallback(entries)))
      if (behind) match = { entry: await insideItem(ctx, behind.entry, step, seen, skips) ?? behind.entry }
    }
    if (!match && popupMatches.size) {
      match = await replay(result.visited.filter(({ revealed, buttonOwners }) =>
        [...revealed, ...buttonOwners].some(entry => popupMatches.has(entry))), (entries, _, buttonOwners) => {
        const entry = openOwner([...entries, ...buttonOwners], step.ref)
        const button = entry && matchPress(entry, step.ref, { scoped: true }).match
        return button && { entry, button: step.ref, el: button.el }
      })
    }
  }
  if (!match && scope) {
    const owners = (entries: Entry[], near: boolean) => component(findInOwner(entries, scope, action, { text, near })) ??
      (action === "expect" ? undefined : scopedPopup(entries, step, near))
    for (const near of action === "expect" ? [false] : [false, true]) {
      const matchOwner = (entries: Entry[]) => owners(entries, near)
      match = matchOwner(ctx.listed()) ?? await replay(result.visited.filter(({ revealed }) => matchOwner(revealed)), matchOwner)
      if (match) break
    }
  }
  if (!match && action === "press") {
    const candidates = (entries: Entry[], near: boolean) => matchingLinks(entries, step.ref, { near, popupButtons: !step.args?.length })
    for (const near of [false, true]) {
      const live = near ? candidates(ctx.listed(true), true) : []
      const routes = result.visited.filter(({ revealed, buttonOwners }) => candidates([...revealed, ...buttonOwners], near).length)
      if (live.length) {
        const alreadyLive = new Set(live.map(link => link.el))
        for (const { revealed, buttonOwners } of routes) {
          live.push(...candidates([...revealed, ...buttonOwners], near).filter(link => !alreadyLive.has(link.el)))
        }
        match = uniqueLink(live, step.ref)
      } else {
        match = await replay(routes, (entries, _, buttonOwners) => uniqueLink(candidates([...entries, ...buttonOwners], near), step.ref))
      }
      if (match) break
    }
  }
  return { ...match, outline: msg.outline(result.outline), skips }
}
