import { frames, guarded, reach, shown, until } from "./dom"
import { portalOf } from "./marks"
import { Refused } from "./permissions"
import * as msg from "./messages"
import type { Entry, Scanner } from "./scan"
import { same } from "./text"
import type { AgentAction } from "./types"

export interface Operation {
  target: HTMLElement
  chosen?: (Element | string)[]
  displaced?: (Element | string)[]
  affected?: Element[]
  gates?: HTMLElement[]
  satisfied?: boolean
  disabledMessage?: string
  run(target: HTMLElement): void
}
export type Plan = (entry: Entry) => Operation | undefined
export type Ask = (step: AgentAction, what: string) => Promise<void>
export type Attribute = (step: AgentAction, run: () => void) => void

type Approval = Pick<AgentAction, "ref" | "action" | "args" | "confirm"> & {
  anchor: HTMLElement
  chosen: NonNullable<Operation["chosen"]>
  displaced: NonNullable<Operation["displaced"]>
}
const idsMatch = (a: unknown[], b: unknown[]) =>
  a.length === b.length && a.every((value, i) => value === b[i])
const sameApproval = (a: Approval, b: Approval) =>
  a.ref === b.ref && a.anchor === b.anchor && a.action === b.action && a.confirm === b.confirm &&
  idsMatch(a.args, b.args) && idsMatch(a.chosen, b.chosen) && idsMatch(a.displaced, b.displaced)

export class Dispatch {
  dispatched = false
  private readonly approvals: Approval[] = []
  constructor(
    readonly scanner: Scanner,
    readonly signal: AbortSignal | undefined,
    readonly deadline: number,
    readonly ask?: Ask,
    readonly attribute?: Attribute,
  ) {}

  async run(
    entry: Entry, action: string, args: unknown[], plan: Plan,
    mode: "explicit" | "speculative" | "inverse" | "cleanup" = "explicit",
    what = "make this change",
  ): Promise<"done" | "satisfied" | "skipped"> {
    const { ref, found } = entry
    const skip = mode === "speculative" || mode === "inverse" || mode === "cleanup"
    let approved: Approval | undefined
    let changes = 0
    for (;;) {
      if (this.signal?.aborted && mode !== "cleanup" && mode !== "inverse") msg.fail(msg.cancelled(ref, action))
      const entries = this.scanner.scan()
      const current = entries.find(each => each.ref === ref && each.found.anchor === found.anchor)
      if (!current || current.hidden || !current.listed) {
        if (skip) return "skipped"
        return msg.fail(current?.hidden ? msg.hidden(ref) : msg.unavailable(ref))
      }
      const op = plan(current)
      if (!op) {
        if (skip) return "skipped"
        return msg.fail(msg.unavailable(ref))
      }
      const marks = current.reader.marks
      const affected = [current.found.anchor, op.target,
        ...(op.chosen ?? []).filter(each => each instanceof Element),
        ...(op.displaced ?? []).filter(each => each instanceof Element),
        ...op.affected ?? []]
      if (affected.some(el => !el.isConnected || marks.hidden(el) || (el !== current.found.anchor &&
        !current.secret && marks.secret(el)))) {
        if (skip) return "skipped"
        return msg.fail(msg.unavailable(ref))
      }
      const confirm = marks.confirm(affected)
      const actualArgs = [...args]
      const step: AgentAction = {
        ref, component: current.found.kind, ...(current.label && { label: current.label }), action,
        args: [...actualArgs], ...(confirm && { confirm }),
      }
      const chosen = op.chosen ?? []
      const displaced = op.displaced ?? []
      const key: Approval = { ref, anchor: found.anchor, action, confirm, args: actualArgs, chosen, displaced }
      const known = (approved && sameApproval(approved, key)) ||
        (mode === "explicit" && this.approvals.some(each => sameApproval(each, key)))
      if (op.satisfied) return "satisfied"
      if (confirm && (mode === "inverse" || (mode === "cleanup" && confirm !== entry.confirm))) return "skipped"
      if (mode !== "inverse" && mode !== "cleanup" && !known) {
        if (approved && skip) return "skipped"
        if (changes++ === 3) msg.fail(msg.changing(ref))
        approved = key
        if (this.ask) {
          if (mode === "speculative" && confirm) return "skipped"
          try {
            await this.ask(step, what)
          } catch (error) {
            if (skip && error instanceof Refused) return "skipped"
            throw error
          }
          if (mode === "explicit") this.approvals.push(key)
          continue
        }
      }
      const blocked = [...current.gates, ...(op.gates ?? []), op.target].some(guarded)
      if (blocked || !shown(op.target, this.scanner.seenBefore(op.target))) {
        if (skip) return "skipped"
        return msg.fail(blocked ? op.disabledMessage ?? msg.disabled(current) : msg.unavailable(ref))
      }
      const hit = reach(op.target)
      if (!hit.ok) {
        if (skip) return "skipped"
        if (performance.now() < this.deadline) {
          await frames()
          continue
        }
        const cover = hit.cover && entries.find(each => each.listed && each.state.open &&
          each.found.popup && portalOf(each.found.popup) === hit.cover)
        return msg.fail(hit.cover ? msg.covered(current, cover || undefined) : msg.unavailable(ref))
      }
      if (this.attribute) this.attribute(step, () => op.run(op.target))
      else op.run(op.target)
      this.dispatched = true
      return "done"
    }
  }
}

export const live = (ctx: Dispatch, entry: Entry) => ctx.scanner.scan().find(each =>
  each.ref === entry.ref && each.found.anchor === entry.found.anchor && !each.hidden)

export async function verify(ctx: Dispatch, entry: Entry, action: string, before: unknown, asked: unknown, read: () => unknown, changedNothing = false) {
  if (await until(() => ctx.signal?.aborted || live(ctx, entry)?.secret || same(read(), asked))) {
    if (ctx.signal?.aborted) msg.fail(msg.cancelled(entry.ref, action))
    return
  }
  const now = read()
  msg.fail(same(before, now) || changedNothing
    ? msg.noTake(entry, action, now, changedNothing)
    : msg.wrongTake(entry, action, now, asked))
}
