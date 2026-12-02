// Adapted from UI SDK page/agent/agent.ts at b5468c6.
import { Dispatch, scopedLinkChanged } from "./dispatch"
import type { Ask, Attribute, WrittenValue } from "./dispatch"
import { describe, listings } from "./describe"
import { comboboxValue } from "./drivers/combobox"
import { itemPanel, search } from "./behind"
import { frames, task } from "./dom"
import type { Settling } from "./dom"
import { actionAlias, find, fromPlace, innermost, itemMatches, matchingLinks, matchPress, openOwner, standalonePress, uniqueLink } from "./find"
import * as msg from "./messages"
import { expectation, perform } from "./perform"
import { ApprovalTimeout } from "./permissions"
import { brief, compact, fold, same } from "./text"
import type { Entry, Scanner } from "./scan"
import type { ActInput, ActResult, AgentChange, AgentStep, StepResult } from "./types"

const listed = (entries: Entry[]) => entries.filter(entry => entry.listed && entry.found.kind !== "link")
async function afterPress() {
  for (let i = 0; i < 6; i++) await frames()
}
// Keeps a link's guard through the result window, then gives its error if a navigation was cancelled.
async function leftPage(ctx: Dispatch) {
  const guard = ctx.linkNavigation
  if (!guard) return
  await (guard.window ??= afterPress().then(() => ctx.settling.quiet()))
  if (guard.cancelled()) return guard.message + (guard.partial || ctx.explicitDispatches > 1 ? msg.partialNavigation : "")
}
const keys = ["value", "checked", "open", "row"] as const
const indexed = (entries: Entry[]) => new Map(entries.map(entry => [entry.ref, entry]))
type RecordOfStep = { step: StepResult; changes: { entry: Entry; change: AgentChange }[]; gone: Entry[] }
type LostChange = { step: number; entry: Entry; now: unknown }

function capture(entries: Entry[], map: Map<string, Entry>) {
  for (const entry of listed(entries)) if (!map.has(entry.ref)) map.set(entry.ref, entry)
}

async function resolveTarget(ctx: Dispatch, step: AgentStep, prior: Map<string, Entry>,
  firstFound: Map<string, Entry>, visited: Map<string, Entry>): Promise<{
    entry: Entry; step: AgentStep; button?: string; el?: HTMLElement; restoreLookup?: () => Promise<void>; skipped?: string
  }> {
  await ctx.settling.quiet()
  const action = actionAlias(step.action)
  const text = typeof step.args?.[0] === "string" ? step.args[0] : undefined
  const ref = compact(step.ref)
  let entries = ctx.scanner.scan()
  let byRef: Entry | undefined
  let target: Entry | undefined
  let pending: ReturnType<typeof itemPanel> = []
  let unmatchedAlias = false
  for (;;) {
    if (action === "expect" && ctx.signal?.aborted) msg.fail(msg.cancelled(step.ref, action))
    ctx.checkEarlier?.(entries)
    capture(entries, prior)
    capture(entries, firstFound)
    byRef = ctx.scanner.lookup(ref)
    target = byRef?.listed ? byRef : find(entries, ref, action, { text })
    pending = target ? itemPanel(target, step) : []
    // A standalone button cannot take a setValue alias if its press text doesn't match.
    unmatchedAlias = !!target && target.ref !== ref && action === "setValue" && text !== undefined &&
      standalonePress(target) &&
      !matchPress(target, text).match
    if (performance.now() >= ctx.deadline || ctx.signal?.aborted ||
        (target && !pending.length && !unmatchedAlias && (action !== "expect" || target.secret || !expectation(target, step.args?.[0])))) break
    await frames()
    entries = ctx.scanner.scan()
  }
  for (const entry of prior.values()) visited.set(entry.ref, entry)
  const seen = (entries: Entry[]) => capture(entries, firstFound)
  if (target && !pending.length && !unmatchedAlias) return { entry: target, step }
  if (!target && action === "press" && !step.args?.length) {
    const owner = openOwner(entries, step.ref)
    if (owner) return { entry: owner, step: { ...step, args: [step.ref] } }
  }
  if (!target && action === "press") {
    entries = ctx.scanner.scan({ links: true })
    const link = uniqueLink(matchingLinks(entries, ref, { popupButtons: !step.args?.length }), ref)
    if (link) return { ...link, step }
  }
  if (byRef?.ref === step.ref && !byRef.listed) msg.fail(msg.unavailable(step.ref))
  const scope = fromPlace(step.ref)
  const open = innermost(entries)
  const cover = !scope && open.length === 1 && (entries.some(each => each.covered) || ctx.scanner.hasCoveredLink()) ? open[0] : undefined
  const looked = await search(ctx, step, seen, pending.length ? target : undefined, () => {
    const current = target && ctx.scanner.lookup(target.ref)
    return (unmatchedAlias ? undefined : current) ?? find(ctx.scanner.scan(), step.ref, action, { text, near: true }) ?? current
  })
  if (looked.entry) {
    const { entry, button, el, restoreLookup, skips } = looked
    return { entry, button, el, restoreLookup, step, skipped: msg.walkSkipNote(skips) }
  }

  const message = scope ? msg.missingIn(scope.name, scope.place, listed(entries).flatMap(entry => {
    if (entry.secret || !entry.driver.panels?.explicitOnly) return []
    const items = itemMatches(entry, fromPlace(scope.place)?.name ?? scope.place).filter(item => !item.selected)
    return items.length ? [`${msg.nameOf(entry)}: ${items.map(item => item.label).join(", ")}`] : []
  })) : msg.missing(step.ref, listed(entries), cover, !!looked.outline)
  msg.fail(message + looked.outline + msg.walkSkipNote(looked.skips))
}

function stepDiff(after: Entry[], prior: Map<string, Entry>, firstFound: Map<string, Entry>) {
  const refs = new Set(after.map(entry => entry.ref))
  const gone = [...prior.values()].filter(entry => !refs.has(entry.ref))
  const changes: RecordOfStep["changes"] = []
  const add = (entry: Entry, key: AgentChange["key"], value: AgentChange["value"]) =>
    changes.push({ entry, change: { component: entry.found.kind, ...(entry.label && { label: entry.label }), key, value } })
  for (const entry of after) {
    const before = firstFound.get(entry.ref)
    if (!before) continue
    const now = describe(entry)
    const was = describe(before)
    for (const key of keys) if (!same(was[key], now[key])) add(entry, key, now[key])
  }
  for (const entry of gone) if (entry.state.open) add(entry, "open", false)
  return { changes, gone }
}

export async function act(scanner: Scanner, settling: Settling, input: ActInput, signal: AbortSignal | undefined,
  ask: Ask, attribute: Attribute): Promise<ActResult> {
  const invalid = msg.malformed(input)
  const sequence = invalid ? [] : input.steps
  const start = indexed(listed(scanner.scan()))
  const visited = new Map(start)
  const log: RecordOfStep[] = []
  const touched = new Set<string>()
  const written = new Map<string, WrittenValue & { step: number }>()
  let lateArrivalDeadline = 0
  let lastDispatchPressed = false
  let pressedLink = false
  let error: ActResult["error"] = invalid
  let lost: LostChange | undefined
  const findLostChange = (entries: Entry[], superseded?: string) => {
    let first: LostChange | undefined
    for (const entry of entries) {
      const write = written.get(entry.ref)
      if (!write || entry.ref === superseded || !entry.listed || entry.secret || (first && write.step >= first.step)) continue
      const { key, expected, step } = write
      const selected = key === "option" ? entry.items?.find(item => item.selected) : undefined
      if (key === "option" && !selected && entry.rawItems?.some(item => item.selected)) continue
      const now = key === "option" ? selected?.value ?? null : entry.state[key === "checked" ? "checked" : "value"]
      const holds = key === "display" && typeof now === "string" ? fold(now) === fold(expected) : same(now, expected)
      if (!holds || write.key === "combobox" && comboboxValue(entry.found) !== write.committed) first = { step, entry, now }
    }
    return first
  }
  const checkEarlier = (entries: Entry[], superseded?: string) => {
    lost = findLostChange(entries, superseded)
    if (lost) throw lost
  }
  for (const [index, step] of sequence.entries()) {
    const ctx = new Dispatch(scanner, settling, signal, lateArrivalDeadline, ask, attribute, written.size ? checkEarlier : undefined)
    let target: Entry | undefined
    let prior: Map<string, Entry> | undefined
    let skipped = ""
    try {
      if (signal?.aborted) msg.fail(msg.cancelled(step.ref, step.action))
      prior = indexed(listed(scanner.scan()))
      const firstFound = new Map(prior)
      let performed: Awaited<ReturnType<typeof perform>>
      for (let retries = 0;; retries++) {
        const { entry, step: resolved, button, el, restoreLookup, skipped: note } =
          await resolveTarget(ctx, step, prior, firstFound, visited)
        target = entry
        skipped = note ?? ""
        try {
          performed = button
            ? await entry.driver.actions.press(ctx, entry, "press", [button],
              { scoped: resolved, matched: el, restoreLookup })
            : await perform(ctx, entry, resolved, { restoreLookup })
          break
        } catch (error) {
          if (error !== scopedLinkChanged) throw error
          if (retries === 2) msg.fail(msg.changing(entry.ref))
        }
      }
      // Verify again after a settle even if the driver already settled before its initial read.
      if (ctx.postcondition) {
        settling.touch()
        await settling.quiet(2)
        await task()
        await ctx.postcondition()
        if (index + 1 < sequence.length) await task()
      } else await settling.quiet()
      const left = await leftPage(ctx)
      if (left) msg.fail(left)
      const result = typeof performed === "function" ? performed() : performed
      const after = listed(scanner.scan())
      log.push({
        step: { step: index, ref: target.ref, ...(result != null && { result }) },
        ...stepDiff(after, prior, firstFound),
      })
      if (target.found.kind === "link") pressedLink = true
      touched.add(target.ref)
      if (step.action !== "expect") written.delete(target.ref)
      const write = ctx.writtenValue
      if (write && !target.secret) written.set(target.ref, { ...write, step: index })
      for (const entry of after) visited.set(entry.ref, entry)
      lateArrivalDeadline = ctx.pressed ? performance.now() + 500 : 0
    } catch (thrown) {
      if (lost) break
      // A failed step waits too: a handler's timer can still navigate after the click.
      let left = await leftPage(ctx)
      if (prior && (left || ctx.dispatched && target?.driver.panels?.explicitOnly)) {
        const before = prior
        const after = listed(scanner.scan())
        const { changes, gone } = stepDiff(after, before, before)
        const added = after.filter(entry => !before.has(entry.ref))
        for (const { entry } of changes) touched.add(entry.ref)
        for (const entry of added) if (entry.state.open) touched.add(entry.ref)
        if (left && (changes.length || gone.length || added.length) && !left.endsWith(msg.partialNavigation)) {
          left += msg.partialNavigation
        }
      }
      const current = target && scanner.lookup(target.ref)
      const message = current?.hidden ? msg.unavailable(current.ref) : left ?? msg.messageOf(thrown)
      const timedOut = !current?.hidden && thrown instanceof ApprovalTimeout
      const remaining = signal?.aborted || timedOut ? 0 : input.steps.length - index - 1
      error = { step: index, message: msg.finishError(message + skipped, index, remaining) }
      break
    } finally {
      ctx.linkNavigation?.dispose()
      if (ctx.dispatched) lastDispatchPressed = ctx.pressed && !ctx.linkNavigation
      if (ctx.pressed && actionAlias(step.action) === "press") written.clear()
    }
  }
  if (lastDispatchPressed) await afterPress()
  await settling.quiet()
  const final = scanner.scan({ links: pressedLink })
  if (!error && written.size) lost ??= findLostChange(final)
  if (lost) {
    const { entry, step, now } = lost
    const current = final.find(each => each.ref === entry.ref)
    error = { step, message: msg.didNotLast(current?.hidden || current?.secret ? undefined : entry,
      now, step, log.length, sequence.length - log.length) }
  }
  return summarize(final, start, visited, log, touched, error, scanner.marks)
}

function summarize(final: Entry[], start: Map<string, Entry>, visited: Map<string, Entry>,
  log: RecordOfStep[], touched: Set<string>, error: ActResult["error"], marks: Entry["reader"]["marks"]): ActResult {
  const after = listed(final)
  const last = indexed(final.filter(entry => !!entry.ref))
  const visible = (entry: Entry) => !last.get(entry.ref)?.hidden && !entry.found.parts.some(el => marks.hidden(el))
  const secret = (entry: Entry) => entry.secret || last.get(entry.ref)?.secret || entry.found.parts.some(el => marks.secret(el))
  const redactChange = ({ entry, change }: RecordOfStep["changes"][number]) =>
    secret(entry) && !["open", "row"].includes(change.key) && change.value !== "" && change.value != null
      ? { ...change, value: "[redacted]" } : change
  const steps = log.map(({ step, changes, gone }) => {
    if (last.get(step.ref)?.hidden) delete step.result
    const clean = changes.filter(({ entry }) => visible(entry)).map(redactChange)
    const left = gone.filter(visible)
    const names = left.length > 10 ? [...left.slice(0, 10).map(entry => entry.ref), `and ${left.length - 10} more`] :
      left.map(entry => {
        const title = [entry.label, entry.rowText && brief(entry.rowText)].filter(Boolean).join(", ")
        return title ? `${entry.ref} ${title}` : entry.ref
      })
    return { ...step, ...(clean.length && { changes: clean }), ...(names.length && { gone: names }) }
  })
  const descriptions = listings(after)
  const appeared = descriptions.filter((entry, i) => !start.has(entry.ref) && !after[i].covered && !after[i].disabled)
  const open = descriptions.filter(entry => touched.has(entry.ref) && entry.open)
  for (const entry of after) visited.set(entry.ref, entry)
  const values = fields(after, visited, start, touched, { visible, secret })
  return { ok: !error, ...(error && { error }), steps, ...(open.length && { open }), appeared, values }
}

function fields(after: Entry[], visited: Map<string, Entry>, start: Map<string, Entry>, touched: Set<string>,
  { visible, secret }: { visible: (entry: Entry) => boolean; secret: (entry: Entry) => boolean | undefined }) {
  const current = indexed(after)
  const fields = [...after, ...[...visited.values()].filter(entry => !current.has(entry.ref))]
    .flatMap(entry => {
      if (!visible(entry) || (current.has(entry.ref) && entry.state.open)) return []
      const field = entry.state.checked !== undefined ? "checked" : entry.state.value !== undefined ? "value" : undefined
      if (!field) return []
      const raw = entry.state[field] as Exclude<Entry["state"][typeof field], undefined>
      const value = secret(entry) && raw !== "" && raw != null ? "[redacted]" : raw
      return [{ entry, label: entry.label ?? entry.found.kind, value, changed: touched.has(entry.ref) || !same(start.get(entry.ref)?.state[field], raw) }]
    })
  const kept = new Set([...fields.filter(field => field.changed), ...fields.filter(field => !field.changed)].slice(0, 100))
  const values: ActResult["values"] = {}
  for (const field of fields) {
    if (!kept.has(field)) continue
    const section = field.entry.sections.at(-1)
    const label = section && fields.some(other => other !== field && field.label === other.label)
      ? `${section} > ${field.label}` : field.label
    values[`${field.entry.ref} ${label}`] = field.value
  }
  if (fields.length > kept.size) values.more = fields.length - kept.size
  return values
}

