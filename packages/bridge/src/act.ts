// Adapted from UI SDK page/agent/agent.ts at b5468c6.
import { Dispatch } from "./dispatch"
import type { Ask, Attribute } from "./dispatch"
import { describe, listings } from "./describe"
import { frames, quiet } from "./dom"
import { find, fromPlace, innermost, openOwner } from "./find"
import * as msg from "./messages"
import { Marks } from "./marks"
import { perform } from "./perform"
import { brief, same } from "./text"
import type { Entry, Scanner } from "./scan"
import type { ActResult, AgentChange, AgentStep, StepResult } from "./types"

const listed = (entries: Entry[]) => entries.filter(entry => entry.listed)
const keys = ["value", "checked", "open", "row"] as const
const indexed = (entries: Entry[]) => new Map(entries.map(entry => [entry.ref, entry]))
type RecordOfStep = { step: StepResult; changes: { entry: Entry; change: AgentChange }[]; gone: Entry[] }
type Search = (ctx: Dispatch, step: AgentStep, seen: (entries: Entry[]) => void) => Promise<{ entry?: Entry; outline?: string }>

export async function act(scanner: Scanner, input: { steps: AgentStep[] }, signal?: AbortSignal,
  ask?: Ask, attribute?: Attribute, search?: Search): Promise<ActResult> {
  const invalid = msg.malformed(input)
  const sequence = invalid ? [] : input.steps
  const start = indexed(listed(scanner.scan()))
  const visited = new Map(start)
  const log: RecordOfStep[] = []
  const touched = new Set<string>()
  let lastDispatch = 0
  let error: ActResult["error"] = invalid
  for (const [index, step] of sequence.entries()) {
    const ctx = new Dispatch(scanner, signal, lastDispatch ? lastDispatch + 500 : 0, ask, attribute)
    let target: Entry | undefined
    try {
      if (signal?.aborted) msg.fail(msg.cancelled(step.ref, step.action))
      const prior = indexed(listed(scanner.scan()))
      const firstFound = new Map(prior)
      const capture = (entries: Entry[], map: Map<string, Entry>) => {
        for (const entry of listed(entries)) if (!map.has(entry.ref)) map.set(entry.ref, entry)
      }
      await quiet()
      const action = step.action === "click" ? "press" : step.action
      const text = typeof step.args?.[0] === "string" ? step.args[0] : undefined
      let entries = scanner.scan()
      for (;;) {
        capture(entries, prior)
        capture(entries, firstFound)
        target = find(entries, step.ref, action, text)
        if (target || performance.now() >= ctx.deadline || signal?.aborted) break
        await frames()
        entries = scanner.scan()
      }
      for (const entry of prior.values()) visited.set(entry.ref, entry)
      let fallback = false
      if (!target && action === "press" && !step.args?.length) {
        target = openOwner(entries, step.ref)
        fallback = !!target
      }
      if (!target) {
        const hidden = entries.find(entry => entry.ref && entry.ref === step.ref && !entry.listed)
        if (hidden) msg.fail(hidden.hidden ? msg.hidden(step.ref) : msg.unavailable(step.ref))
        const looked = await search?.(ctx, step, entries => capture(entries, firstFound))
        target = looked?.entry
        if (!target) {
          const open = innermost(entries)
          const scope = fromPlace(step.ref)
          const message = scope ? msg.missingIn(scope.name, scope.place) :
            msg.missing(step.ref, listed(entries), open.length === 1 && entries.some(each => each.covered) ? open[0] : undefined, !!looked?.outline)
          msg.fail(message + (looked?.outline ?? ""))
        }
      }
      if (!target) msg.fail(msg.unavailable(step.ref))
      const resolved = target!
      const result = await perform(ctx, resolved, fallback ? { ...step, args: [step.ref] } : step)
      await quiet()
      if (ctx.dispatched) lastDispatch = performance.now()
      const after = listed(scanner.scan())
      const refs = new Set(after.map(entry => entry.ref))
      const gone = [...prior.values()].filter(entry => !refs.has(entry.ref))
      const changes: RecordOfStep["changes"] = []
      const add = (entry: Entry, key: string, value: unknown) =>
        changes.push({ entry, change: { component: entry.found.kind, ...(entry.label && { label: entry.label }), key, value } })
      for (const entry of after) {
        const before = firstFound.get(entry.ref)
        if (!before) continue
        const now = describe(entry)
        const was = describe(before)
        for (const key of keys) if (!same(was[key], now[key])) add(entry, key, now[key])
      }
      for (const entry of gone) if (entry.state.open) add(entry, "open", false)
      log.push({ step: { step: index, ref: resolved.ref, ...(result != null && { result }) }, changes, gone })
      touched.add(resolved.ref)
      for (const entry of after) visited.set(entry.ref, entry)
    } catch (thrown) {
      const current = target && scanner.scan().find(entry => entry.ref === target?.ref)
      const message = current?.hidden ? msg.unavailable(current.ref) : msg.messageOf(thrown)
      error = { step: index, message: msg.finishError(message, index, signal?.aborted || message.startsWith("No answer to ") ? 0 : input.steps.length - index - 1) }
      break
    }
  }
  await quiet()
  const final = scanner.scan()
  const after = listed(final)
  const last = indexed(final.filter(entry => !!entry.ref))
  const marks = final[0]?.reader.marks ?? new Marks(document)
  const visible = (entry: Entry) => !last.get(entry.ref)?.hidden && !entry.found.parts.some(el => marks.hidden(el))
  const secret = (entry: Entry) => entry.secret || last.get(entry.ref)?.secret || entry.found.parts.some(el => marks.secret(el))
  const steps = log.flatMap(({ step, changes, gone }) => {
    if (last.get(step.ref)?.hidden) delete step.result
    const clean = changes.filter(({ entry }) => visible(entry)).map(({ entry, change }) => secret(entry) &&
      !["open", "row"].includes(change.key) && change.value !== "" && change.value != null
      ? { ...change, value: "[redacted]" } : change)
    const left = gone.filter(visible)
    const names = left.length > 10 ? [...left.slice(0, 10).map(entry => entry.ref), `and ${left.length - 10} more`] :
      left.map(entry => {
        const title = [entry.label, entry.rowText && brief(entry.rowText)].filter(Boolean).join(", ")
        return title ? `${entry.ref} ${title}` : entry.ref
      })
    return [{ ...step, ...(clean.length && { changes: clean }), ...(names.length && { gone: names }) }]
  })
  const descriptions = listings(after)
  const appeared = descriptions.filter((entry, i) => !start.has(entry.ref) && !after[i].covered && !after[i].disabled)
  const open = descriptions.filter(entry => touched.has(entry.ref) && entry.open)
  for (const entry of after) visited.set(entry.ref, entry)
  const values = fields(after, visited, start, touched, visible, secret)
  return { ok: !error, ...(error && { error }), steps, ...(open.length && { open }), appeared, values }
}

function fields(after: Entry[], visited: Map<string, Entry>, start: Map<string, Entry>, touched: Set<string>,
  visible: (entry: Entry) => boolean, secret: (entry: Entry) => boolean | undefined) {
  const current = indexed(after)
  const fields = [...after, ...[...visited.values()].filter(entry => !current.has(entry.ref))]
    .flatMap(entry => {
      if (!visible(entry) || (current.has(entry.ref) && entry.state.open)) return []
      const field = entry.state.checked !== undefined ? "checked" : entry.state.value !== undefined ? "value" : undefined
      if (!field) return []
      const raw = entry.state[field]
      const value = secret(entry) && raw !== "" && raw != null ? "[redacted]" : raw
      return [{ entry, label: entry.label ?? entry.found.kind, value, first: touched.has(entry.ref) || !same(start.get(entry.ref)?.state[field], raw) }]
    })
  const kept = new Set([...fields.filter(field => field.first), ...fields.filter(field => !field.first)].slice(0, 100))
  const values: Record<string, unknown> = {}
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

