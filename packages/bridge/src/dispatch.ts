import { frames, guarded, reach, shown, until } from "./dom"
import type { Settling } from "./dom"
import { portalOf } from "./marks"
import { Refused } from "./permissions"
import * as msg from "./messages"
import type { Entry, Scanner } from "./scan"
import { same } from "./text"
import type { AgentAction } from "./types"

interface Operation {
  target: HTMLElement
  args?: unknown[]
  chosen?: Element[]
  displaced?: Element[]
  affected?: Element[]
  gates?: HTMLElement[]
  satisfied?: boolean
  disabledMessage?: string
  verificationReopen?: boolean
  combobox?: "prepare" | "choose" | "multiple"
  run(target: HTMLElement): void
}
export type Plan = (entry: Entry) => Operation | undefined
export type Ask = (step: AgentAction, what: string) => Promise<void>
export type Attribute = (step: AgentAction, run: () => void) => void
export type WrittenValue = { key: "value"; expected: Entry["state"]["value"] }
  | { key: "combobox"; expected: Entry["state"]["value"]; committed: string } | { key: "option" | "display"; expected: string } | { key: "checked"; expected: boolean }

type Approval = Pick<AgentAction, "ref" | "action" | "args" | "confirm"> & {
  anchor: HTMLElement
  target: HTMLElement
  chosen: NonNullable<Operation["chosen"]>
  displaced: NonNullable<Operation["displaced"]>
}
const idsMatch = (a: unknown[], b: unknown[]) =>
  a.length === b.length && a.every((value, i) => value === b[i])
const sameApproval = (a: Approval, b: Approval) =>
  a.ref === b.ref && a.anchor === b.anchor && a.target === b.target && a.action === b.action && a.confirm === b.confirm &&
  idsMatch(a.args, b.args) && idsMatch(a.chosen, b.chosen) && idsMatch(a.displaced, b.displaced)

function approvalFor(entry: Entry, op: Operation, ref: string, action: string, args: unknown[]): Approval | undefined {
  const { found: { anchor }, reader: { marks } } = entry
  const { target, chosen = [], displaced = [], affected: extra = [] } = op
  const affected = [anchor, target, ...chosen, ...displaced, ...extra]
  if (affected.some(el => !el.isConnected || marks.hidden(el) || (el !== anchor && !entry.secret && marks.secret(el)))) return
  return { ref, anchor, target, action, confirm: marks.confirm(affected), args: op.args ?? args, chosen, displaced }
}

export const scopedLinkChanged = Symbol()

type RunOptions = {
  mode?: "explicit" | "speculative" | "inverse" | "cleanup"
  what?: string
  recheck?: () => boolean
}
type Verification = {
  before: unknown
  want: unknown
  read: () => unknown
  changedNothing?: boolean
  ready?: () => boolean
  matches?: (now: unknown) => boolean
}

export class Dispatch {
  dispatched = false
  explicitDispatches = 0
  pressed = false
  linkNavigation?: { cancelled(): boolean; dispose(): void; message: string; partial?: boolean; window?: Promise<void> }
  postcondition?: () => void | Promise<void>
  writtenValue?: WrittenValue
  settledBeforeVerification = false
  comboboxQuery?: { input: HTMLInputElement; before: string; typed: string }
  private readonly approvals: Approval[] = []
  private approvedReopen?: Approval
  private preparedCombobox?: Approval
  private resumed?: { entry: Entry; current: Entry }
  constructor(
    readonly scanner: Scanner,
    readonly settling: Settling,
    readonly signal: AbortSignal | undefined,
    public deadline: number,
    readonly ask: Ask,
    readonly attribute: Attribute,
    readonly checkEarlier?: (entries: Entry[], superseded?: string) => void,
  ) {}

  settleBeforeVerification() {
    // Panel and popup writes keep both settle windows for rollback detection.
    this.settledBeforeVerification = true
    return this.settling.quiet(2)
  }

  current(entry: Entry) {
    return this.scanner.lookup(this.resumed?.entry === entry ? this.resumed.current : entry)
  }

  live(entry: Entry, { followRemount = false } = {}) {
    const current = this.current(entry) ??
      (followRemount && !entry.found.anchor.isConnected ? this.scanner.lookup(entry.ref) : undefined)
    if (!current?.hidden) return current
  }

  listed(links = false) {
    return this.scanner.scan({ links }).filter(entry => entry.listed)
  }

  at(target: Entry | string) {
    const entry = this.scanner.lookup(target)
    if (entry?.listed) return entry
  }

  async verify(entry: Entry, action: string,
    { before, want, read, changedNothing = false, ready, matches = now => same(now, want) }: Verification) {
    const took = await until(() => this.signal?.aborted || (matches(read()) && (!ready || ready())))
    if (this.signal?.aborted) msg.fail(msg.cancelled(entry.ref, action))
    const check = () => {
      const now = read()
      if (matches(now)) return
      const current = this.live(entry)
      const subject = current?.secret ? current : entry
      msg.fail(same(before, now) || changedNothing
        ? msg.noTake(subject, action, now, changedNothing)
        : msg.wrongTake(subject, action, now, want))
    }
    if (!took) check()
    return check
  }

  async run(
    entry: Entry, action: string, args: unknown[], plan: Plan,
    { mode = "explicit", what = "make this change", recheck }: RunOptions = {},
  ): Promise<"done" | "satisfied" | "skipped"> {
    const { ref } = entry
    const skip = mode !== "explicit"
    const preapproved = mode === "inverse" || mode === "cleanup"
    const failOrSkip = (message: string) => skip ? "skipped" as const : msg.fail(message)
    let approved: Approval | undefined
    let changes = 0
    let rechecking = false
    for (;;) {
      if (this.linkNavigation?.cancelled()) {
        this.linkNavigation.partial = true
        return failOrSkip(this.linkNavigation.message)
      }
      if (this.signal?.aborted && !preapproved) msg.fail(msg.cancelled(ref, action))
      if (mode === "explicit" && !this.pressed && !this.settledBeforeVerification) {
        this.checkEarlier?.(this.scanner.scan(), this.dispatched ? ref : undefined)
      }
      if (recheck?.() === false) throw scopedLinkChanged
      let current = skip ? this.scanner.lookup(entry) : this.current(entry)
      if (!current && rechecking) {
        current = this.scanner.lookup(ref)
        if (current) this.resumed = { entry, current }
      }
      rechecking = false
      if (!current || current.hidden || !current.listed) {
        return failOrSkip(current?.hidden ? msg.hidden(ref) : msg.unavailable(ref))
      }
      const op = plan(current)
      if (!op) return failOrSkip(msg.unavailable(ref))
      const key = approvalFor(current, op, ref, action, args)
      if (!key) return failOrSkip(msg.unavailable(ref))
      const { confirm, chosen, args: actual } = key
      const preparation = this.preparedCombobox
      const prepared = !approved && preparation && preparation.anchor === key.anchor && preparation.action === action &&
        preparation.confirm === confirm && idsMatch(preparation.args, actual) &&
        (op.combobox === "choose" || (op.combobox === "multiple" && confirm === current.confirm))
      const known = prepared || (approved && sameApproval(approved, key)) ||
        (mode === "explicit" && this.approvals.some(each => sameApproval(each, key))) ||
        (op.verificationReopen && this.approvedReopen && sameApproval(this.approvedReopen, key))
      if (op.satisfied) return "satisfied"
      if (confirm && (mode === "inverse" || (mode === "cleanup" && confirm !== entry.confirm))) return "skipped"
      const step: AgentAction = {
        ref, component: current.found.kind, ...(current.label && { label: current.label }), action,
        args: [...actual], ...(confirm && { confirm }),
      }
      if (!preapproved && !known) {
        if (approved && skip) return "skipped"
        if (changes++ === 3) msg.fail(msg.changing(ref))
        approved = { ...key, args: [...actual] }
        if (mode === "speculative" && confirm) return "skipped"
        try {
          await this.ask(step, what)
        } catch (error) {
          if (skip && error instanceof Refused) return "skipped"
          throw error
        }
        if (mode === "explicit") {
          if (!recheck) this.approvals.push(approved)
          rechecking = true
        }
        // Re-plan after approval because the page may have changed while waiting (§8).
        continue
      }
      const blocked = [...current.gates, ...(op.gates ?? []), op.target].some(guarded)
      if (blocked || !shown(op.target, { seen: this.scanner.seenBefore(op.target) })) {
        return failOrSkip(blocked ? op.disabledMessage ?? msg.disabled(current) : msg.unavailable(ref))
      }
      const hit = reach(op.target)
      if (!hit.ok) {
        if (!skip && performance.now() < this.deadline) {
          await frames()
          continue
        }
        const cover = !skip && hit.cover && this.scanner.scan().find(each => each.listed && each.state.open &&
          each.found.popup && (each.found.popup === hit.cover || portalOf(each.found.popup) === hit.cover))
        return failOrSkip(hit.cover ? msg.covered(current, cover || undefined) : msg.unavailable(ref))
      }
      this.settling.touch()
      if (mode === "explicit" && chosen.length && current.found.trigger) {
        this.approvedReopen = { ...key, target: current.found.trigger, chosen: [], displaced: [], confirm: current.confirm }
      }
      if (mode === "explicit" && (op.combobox === "prepare" || op.combobox === "multiple" && confirm === current.confirm)) {
        this.preparedCombobox = key
      }
      this.attribute(step, () => op.run(op.target))
      this.dispatched = true
      if (mode === "explicit") this.explicitDispatches++
      return "done"
    }
  }
}
