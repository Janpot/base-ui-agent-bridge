// Adapted from UI SDK page/agent/agent.ts at b5468c6.
import { isMultipleSelect, panelOf, panelReady, setNativeValue, shown, task, until } from "./dom"
import type { Dispatch } from "./dispatch"
import { accordionAction, actionAlias, availableAlias, fromPlace, itemMatches, itemPlace } from "./find"
import { changePopup, clickExplicit, closeOpenedPopup } from "./press"
import type { PerformOptions } from "./drivers/driver"
import * as msg from "./messages"
import { compact, fold, same, wordsMatch } from "./text"
import type { Entry } from "./scan"
import type { AgentStep } from "./types"

function itemOf(ctx: Dispatch, entry: Entry, arg: unknown) {
  const exact = itemMatches(entry, arg, { exactOnly: true })
  const candidates = exact.length ? exact : itemMatches(entry, arg)
  if (candidates.length > 1) msg.fail(msg.ambiguousItem(entry, arg, candidates.map(item => exact.length ? item.value : item.label)))
  if (candidates.length) return { item: candidates[0], exact: !!exact.length }
  const elsewhere = entry.secret ? [] : ctx.scanner.scan().filter(other =>
    other.ref !== entry.ref && other.listed && !other.secret && itemMatches(other, arg, { exactOnly: true }).length > 0)
  return msg.fail(msg.noItem(entry, arg) + (elsewhere.length === 1 ? msg.itemLocation(elsewhere[0]) : ""))
}

function selectInput(trigger: HTMLElement) {
  // Base UI inserts focus guards and a portal ownership span before the companion when open.
  let next = trigger.nextElementSibling
  while (next?.matches('[data-base-ui-focus-guard],span[aria-owns]')) next = next.nextElementSibling
  if (next instanceof HTMLInputElement && next.type === "text" && next.matches('[aria-hidden=true][tabindex="-1"]')) return next
}

export async function selectValue(ctx: Dispatch, entry: Entry, action: string, args: unknown[]) {
  if (Array.isArray(args[0])) msg.fail(msg.onlyItem(entry, action))
  let opened: Entry | undefined
  try {
    if (!entry.state.open) opened = await changePopup(ctx, entry, action, args, { open: true })
    const current = ctx.live(entry) ?? msg.fail(msg.unavailable(entry.ref))
    if (isMultipleSelect(current.found.popup ?? current.found.anchor)) {
      msg.fail(msg.unsupported(entry, action, ["setOpen"]))
    }
    let { item: option } = itemOf(ctx, current, args[0])
    const rememberDisplay = (source: Entry, label: string, value = source.state.value) => {
      if (typeof value === "string" && fold(value) === fold(label) &&
        source.items?.filter(each => fold(each.label) === fold(label)).length === 1) {
        ctx.writtenValue = { key: "display", expected: label }
      }
    }
    if (option.selected) {
      rememberDisplay(current, option.label)
      return
    }
    let choices = current
    let selected = current.items?.find(each => each.selected)
    let display = current.state.value
    let textBeforeChoice: string | null = null
    let choiceArgs = args
    const status = await ctx.run(entry, action, args, fresh => {
      const { item: choice, exact } = itemOf(ctx, fresh, args[0])
      const actual = exact ? args : [choice.value, ...args.slice(1)]
      if (choice.selected) rememberDisplay(fresh, choice.label)
      return {
        target: choice.el, args: actual, chosen: [choice.el], displaced: fresh.rawItems!.filter(each => each.selected).map(each => each.el),
        satisfied: choice.selected,
        disabledMessage: msg.itemDisabled(fresh, choice.label),
        run(el) {
          choices = fresh
          option = choice
          choiceArgs = actual
          selected = fresh.items?.find(each => each.selected)
          display = fresh.state.value
          textBeforeChoice = fresh.found.anchor.textContent
          clickExplicit(ctx, fresh, el, choice.label)
        },
      }
    })
    if (status === "satisfied") return
    await ctx.settleBeforeVerification()
    const read = () => ctx.live(entry, { followRemount: true })
    const after = read()
    const matchesDisplay = (value: unknown) => typeof value === "string" && fold(value) === fold(option.label)
    const alreadyMatched = matchesDisplay(display)
    if (!after?.state.open && !alreadyMatched && matchesDisplay(after?.state.value)) {
      ctx.postcondition = await ctx.verify(entry, action, {
        before: display, want: option.label, read: () => read()?.state.value, matches: matchesDisplay,
      })
      rememberDisplay(choices, option.label, after?.state.value)
      return
    }
    // A standard-looking display that stays unchanged is indistinguishable from a veto.
    const unchanged = selected && fold(selected.label) === fold(String(display)) && same(display, after?.state.value)
    if (after && (after.state.open || !unchanged)) {
      const inputValue = (now?: Entry) => now && selectInput(now.found.anchor)?.value
      let beforeReopen: { text: string | null; input: string | undefined } | undefined
      const reopen = (closed: Entry) => {
        beforeReopen = { text: closed.found.anchor.textContent, input: inputValue(closed) }
        return changePopup(ctx, closed, action, choiceArgs, { open: true, mode: "verification" })
      }
      if (!after.state.open) opened = await reopen(after)
      const optionState = () => {
        const items = read()?.items
        const original = items?.find(each => each.el === option.el)
        if (original) return original.selected
        const matches = items?.filter(each => each.value === option.value && each.label === option.label)
        return matches?.length === 1 ? matches[0].selected : undefined
      }
      const check = await ctx.verify(after, action, { before: false, want: true, read: optionState })
      // Keep the list available for the settled read, then clean up openings made by this step.
      let verificationPopup = opened
      opened = undefined
      ctx.postcondition = async () => {
        let beforeCleanup: { text: string | null | undefined; input: string | undefined } | undefined
        try {
          const now = read()
          if (now?.state.open === false) verificationPopup = await reopen(now)
          check()
          if (verificationPopup && beforeReopen) {
            const verified = read()
            const input = inputValue(verified)
            const comparableText = beforeReopen.text === textBeforeChoice
            const staleText = beforeReopen.input === undefined ? comparableText : beforeReopen.input !== input
            // A late choice can leave stale closed text; the open text may use a different format.
            let text: string | null | undefined = beforeReopen.text
            if (staleText) text = comparableText ? verified?.found.anchor.textContent : undefined
            beforeCleanup = { text, input }
          }
        } finally {
          if (verificationPopup) await closeOpenedPopup(ctx, verificationPopup, action, args)
        }
        if (beforeCleanup) {
          await ctx.settling.quiet(2)
          await task()
          const afterCleanup = read()
          if (beforeCleanup.input !== inputValue(afterCleanup) ||
            (beforeCleanup.text !== undefined && beforeCleanup.text !== afterCleanup?.found.anchor.textContent)) {
            msg.fail(msg.cleanupChanged(entry.ref, action))
          }
        }
      }
      return
    }
    if (alreadyMatched) msg.fail(msg.noTake(entry, action, after?.state.value))
    ctx.postcondition = await ctx.verify(entry, action, { before: display, want: option.label, read: () => read()?.state.value })
  } finally {
    if (opened) await closeOpenedPopup(ctx, opened, action, args)
  }
}

function expectMatches(a: unknown, b: unknown): boolean {
  const plain = (value: unknown) => {
    if (value == null) return ""
    if (!Array.isArray(value)) return value
    if (!value.length) return ""
    return value.length === 1 ? value[0] : value
  }
  const x = plain(a)
  const y = plain(b)
  if (typeof x === "string" && typeof y === "string") return fold(x.trim()) === fold(y.trim())
  if (Array.isArray(x) && Array.isArray(y)) return x.length === y.length && x.every((each, i) => expectMatches(each, y[i]))
  return same(x, y)
}

function normalizeAction(entry: Entry, step: AgentStep) {
  let args = step.args ?? []
  let action = actionAlias(step.action)
  // §6.3 lets press-only controls take setValue(text) as a press.
  if (action === "setValue" && typeof args[0] === "string" &&
    !entry.driver.actions.setValue && entry.driver.actions.press && entry.found.kind !== "link") action = "press"
  const { panels } = entry.driver
  if (entry.found.kind === "navigation-menu" && action === "setOpen") {
    const ref = compact(step.ref)
    const label = fromPlace(ref)?.name ?? ref
    args = itemMatches(entry, label, { exactOnly: true }).length || itemPlace(entry, ref).length
      ? [args[0], label] : [args[0]]
  }
  // §6.3 lets a named accordion item supply the argument for a bare item action.
  if (panels && (action === "press" && (!panels.explicitOnly || !args.length) ||
      panels.exit && accordionAction(action) && !args.length)) {
    const ref = compact(step.ref)
    const label = args[0] ?? (fromPlace(ref)?.name ?? ref)
    const matches = args.length ? itemMatches(entry, label) : itemMatches(entry, label, { exactOnly: true })
    const named = matches.length > 0 || (!args.length && itemPlace(entry, ref).length > 0)
    if (named) {
      if (action === "press") action = panels.enter
      args = [label]
    }
  }
  return { action, args }
}

export async function setFlag(ctx: Dispatch, entry: Entry, action: string, args: unknown[], { originalRef }: PerformOptions = {}) {
  const toggle = action === "press"
  const requested = args[0]
  const matchesPress = (fresh: Entry) => !args.length || args.length === 1 && typeof requested === "string" &&
    (requested === originalRef || !!fresh.label && fold(fresh.label) === fold(requested))
  if (toggle && !matchesPress(entry)) return msg.fail(msg.noButton(entry, requested, []))
  if (!toggle && typeof requested !== "boolean") return msg.fail(msg.boolType(entry, action, requested))
  let arg = requested === true
  const key = action === "setChecked" ? "checked" : "open"
  let oldPanel: HTMLElement | undefined
  const check = () => {
    const fresh = ctx.live(entry, { followRemount: key === "open" })
    if (!fresh) return arg === false && key === "open" ? !!oldPanel && shown(oldPanel, { seen: true }) : undefined
    if (key === "open" && fresh.found.anchor.getAttribute("aria-expanded") !== String(fresh.state.open)) return undefined
    return fresh.state[key]
  }
  const status = await ctx.run(entry, action, args, fresh => {
    if (toggle && !matchesPress(fresh)) msg.fail(msg.noButton(fresh, requested, []))
    const el = fresh.found.anchor
    if (el instanceof HTMLInputElement && el.indeterminate && arg === el.checked) {
      msg.fail(msg.noTake(fresh, action, "mixed"))
    }
    return { target: el, satisfied: !toggle && fresh.state[key] === arg, run() {
      if (key === "open") oldPanel = panelOf(el)
      if (toggle) {
        arg = !fresh.state.open
        ctx.pressed = true
      }
      clickExplicit(ctx, fresh, el)
    } }
  })
  if (key === "checked") ctx.writtenValue = { key, expected: arg }
  if (status !== "done") return
  if (key === "open") await ctx.settleBeforeVerification()
  ctx.postcondition = await ctx.verify(entry, action, {
    before: entry.state[key], want: arg, read: check,
    ready: key === "open" ? () => {
      const fresh = ctx.live(entry, { followRemount: true })
      return !fresh || panelReady(fresh.found.anchor, { open: arg, prior: oldPanel })
    } : undefined,
  })
}

export async function setText(ctx: Dispatch, entry: Entry, action: string, args: unknown[]) {
  const arg = args[0]
  if (action !== "clear" && typeof arg !== "string" && typeof arg !== "number") return msg.fail(msg.textType(entry, arg))
  const value = action === "clear" ? "" : String(arg)
  let secret = entry.secret
  const status = await ctx.run(entry, action, args, fresh => {
    const field = fresh.found.anchor as HTMLInputElement | HTMLTextAreaElement
    if (field.maxLength >= 0 && value.length > field.maxLength) msg.fail(msg.maxLength(fresh, field.maxLength, value.length))
    return { target: field, satisfied: !fresh.secret && field.value === value, run(el) {
      secret ||= fresh.secret
      setNativeValue(el, value)
    } }
  })
  if (!secret) {
    ctx.writtenValue = { key: "value", expected: value }
    if (status === "done") {
      ctx.postcondition = await ctx.verify(entry, action, {
        before: entry.state.value, want: value, read: () => {
          const current = ctx.live(entry)
          return current?.secret ? value : current?.state.value
        },
      })
    }
  }
}

export async function setItem(ctx: Dispatch, entry: Entry, action: string, args: unknown[]) {
  const index = action === "setOpen" ? 1 : 0
  const arg = args[index]
  if (Array.isArray(arg)) return msg.fail(msg.onlyItem(entry, action))
  const resolve = (current: Entry) => {
    if (!current.driver.panels?.exit || arg !== undefined) return itemOf(ctx, current, arg)
    if (current.items?.length === 1) return { item: current.items[0], exact: false }
    return msg.fail(msg.itemRequired(current, action))
  }
  const { panels } = entry.driver
  const followRemount = !!panels || entry.found.anchor instanceof HTMLSelectElement
  let { item } = resolve(entry)
  let want = action === "toggle" ? !item.selected : action === "setOpen" ? args[0] === true : action !== "close"
  let priorPanel: HTMLElement | undefined
  const status = await ctx.run(entry, action, args, fresh => {
    const { item: choice, exact } = resolve(fresh)
    const nativeOption = choice.el instanceof HTMLOptionElement ? choice.el : undefined
    if (nativeOption) {
      const matches = fresh.rawItems!.filter(each => (each.el as HTMLOptionElement).value === nativeOption.value)
      if (matches[0]?.el !== nativeOption) msg.fail(msg.ambiguousItem(fresh, arg, matches.map(each => each.value)))
    }
    if (nativeOption || fresh.driver.item?.rememberValue) {
      ctx.writtenValue = { key: nativeOption ? "option" : "value", expected: choice.value }
    }
    const companionInput = fresh.driver.item?.gate(choice.el)
    const displaced = fresh.rawItems!.filter(each => each.selected && (fresh.driver.panels?.exit || each.el !== choice.el))
    return {
      target: nativeOption ? fresh.found.anchor : choice.el,
      args: exact ? args : [...args.slice(0, index), choice.value, ...args.slice(index + 1)],
      chosen: [choice.el],
      displaced: displaced.map(each => each.el),
      affected: [choice.el, ...displaced.map(each => each.el)],
      satisfied: action !== "toggle" && choice.selected === want,
      gates: [choice.el, ...(companionInput ? [companionInput] : [])],
      disabledMessage: msg.itemDisabled(fresh, choice.label),
      run(el) {
        item = choice
        priorPanel = panels?.find(choice.el)
        if (action === "toggle") want = !choice.selected
        if (nativeOption) setNativeValue(el, nativeOption.value)
        else clickExplicit(ctx, fresh, el, choice.label)
      },
    }
  })
  if (status !== "done") return
  if (panels) await ctx.settleBeforeVerification()
  const check = () => {
    const current = ctx.live(entry, { followRemount })
    let member = current?.items?.find(each => each.el === item.el)
    if (!member && followRemount && !item.el.isConnected) {
      const previous = item.el
      const matches = current?.items?.filter(each => each.label === item.label &&
        (previous instanceof HTMLOptionElement && each.el instanceof HTMLOptionElement
          ? each.el.value === previous.value : each.value === item.value))
      if (matches?.length === 1) member = matches[0]
    }
    return member && (panels?.exit
      ? member.el.getAttribute(panels.state) === String(want) : member.selected === want) ? member.el : undefined
  }
  const took = await until(() => {
    if (ctx.signal?.aborted) return true
    const member = check()
    return !!member && (!panels || panelReady(member, { open: want, prior: priorPanel, find: panels.find }))
  })
  if (ctx.signal?.aborted) msg.fail(msg.cancelled(entry.ref, action))
  const verifyMember = () => {
    if (check()) return
    const current = ctx.live(entry, { followRemount })
    const now = current?.state.value
    const subject = current?.secret ? current : entry
    msg.fail(same(entry.state.value, now) ? msg.noTake(subject, action, now) : msg.wrongTake(subject, action, now, arg))
  }
  if (!took) verifyMember()
  ctx.postcondition = verifyMember
}

export async function openItems(ctx: Dispatch, entry: Entry, action: string, args: unknown[]) {
  const labels: unknown[] = Array.isArray(args[0]) ? args[0] : [args[0]]
  for (const label of labels) itemOf(ctx, entry, label)
  const checks: NonNullable<Dispatch["postcondition"]>[] = []
  for (const label of labels) {
    ctx.postcondition = undefined
    await setItem(ctx, ctx.live(entry) ?? msg.fail(msg.unavailable(entry.ref)), "open", [label])
    if (ctx.postcondition) checks.push(ctx.postcondition)
  }
  ctx.postcondition = () => {
    for (const check of checks) check()
    const current = ctx.live(entry) ?? msg.fail(msg.unavailable(entry.ref))
    for (const label of labels) {
      if (!itemOf(ctx, current, label).item.selected) msg.fail(msg.wrongTake(current, action, current.state.value, labels))
    }
  }
}

export function expectation(entry: Entry, arg: unknown) {
  if (entry.secret) return msg.forbiddenCheck(entry)
  const { checked, value, open } = entry.state
  const hasValue = "value" in entry.state || "checked" in entry.state
  const held = hasValue ? checked ?? value : typeof arg === "boolean" ? open : undefined
  if (held !== undefined) {
    const labels = entry.items?.filter(each => each.selected).map(each => each.label)
    if (expectMatches(held, arg) || (labels?.length && expectMatches(labels, arg))) return
    return msg.expectMismatch(entry, held, arg)
  }
  if (hasValue) {
    // A visible selection proves membership even when the complete value is unavailable.
    if (typeof arg === "string" && entry.items?.some(item => item.selected && expectMatches(item.label, arg))) return
    return msg.unreadableValue(entry, open === false)
  }
  if (typeof arg === "string" && wordsMatch(`${entry.label ?? ""} ${entry.rowText ?? ""}`, arg)) return
  return msg.expectMismatch(entry, entry.rowText, arg)
}

export async function perform(ctx: Dispatch, entry: Entry, step: AgentStep, options?: PerformOptions) {
  const { action, args } = normalizeAction(entry, step)
  if (action === "expect") {
    const mismatch = expectation(entry, args[0])
    if (mismatch) msg.fail(mismatch)
    return
  }
  const run = entry.actions.includes(action) ? entry.driver.actions[action] : availableAlias(entry, action)
  if (!run) return msg.fail(msg.unsupported(entry, action))
  return run(ctx, entry, action, args, { ...options, originalRef: step.ref })
}
