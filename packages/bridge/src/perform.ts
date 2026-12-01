// Adapted from UI SDK page/agent/agent.ts at b5468c6.
import { click, companion, escape, frames, linked, quiet, setNativeValue, shown, until, visible } from "./dom"
import type { Dispatch } from "./dispatch"
import type { Found } from "./drivers/driver"
import { accordion } from "./drivers/accordion"
import { select } from "./drivers/select"
import { tabs } from "./drivers/tabs"
import { holder, matchPress } from "./find"
import * as msg from "./messages"
import { fold, same, wordsMatch } from "./text"
import type { Entry } from "./scan"
import type { AgentStep } from "./types"

export const aria = (el: Element, attr: string) => el.getAttribute(attr) === "true"

export function itemOf(entry: Entry, arg: unknown) {
  const values = entry.items?.filter(each => each.value === arg) ?? []
  const labels = entry.items?.filter(each => typeof arg === "string" && fold(each.label) === fold(arg)) ?? []
  const candidates = values.length ? values : labels
  if (candidates.length > 1) return msg.fail(msg.ambiguousItem(entry, arg, candidates.map(item => item.value)))
  return candidates[0] ?? msg.fail(msg.noItem(entry, arg))
}

const live = (ctx: Dispatch, entry: Entry) => ctx.scanner.scan().find(each =>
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

export const panelOf = (trigger: HTMLElement) => linked(trigger) ?? (trigger.id ? Array.from(
  trigger.ownerDocument.querySelectorAll<HTMLElement>('[aria-labelledby]')
).find(el => (el.getAttribute("aria-labelledby") ?? "").split(/\s+/).includes(trigger.id)) : undefined)

export function panelReady(trigger: HTMLElement, open: boolean, role?: string, prior?: HTMLElement) {
  const panel = panelOf(trigger) ?? prior
  if (!open) return !panel?.isConnected || !!panel.hidden
  return !!panel && (!role || panel.matches(`[role=${role}]`)) && shown(panel, true)
}

export function closesOver(found: Found) {
  return found.popup ? [found.popup] : []
}

async function changePopup(ctx: Dispatch, entry: Entry, action: string, args: unknown[], open: boolean,
  mode: "explicit" | "cleanup" = "explicit", what?: string) {
  let closing: HTMLElement | undefined
  const status = await ctx.run(entry, action, args, current => {
    const target = open ? current.found.trigger : current.found.popup
    const satisfied = current.state.open === open
    if (!target && !satisfied) return
    return { target: target ?? current.found.anchor, satisfied, affected: closesOver(current.found), run(el) {
      if (open) click(el)
      else {
        closing = el
        escape(el)
      }
    } }
  }, mode, what)
  if (status === "done") {
    const ready = await until(() => {
      const current = live(ctx, entry)
      // Base UI mounts anchored popups at the viewport origin with opacity 0 before positioning them.
      if (open) return !!current?.found.popup?.checkVisibility({ opacityProperty: true })
      return !current?.found.popup && (!closing || !visible(closing))
    }, 60)
    if (!ready && mode === "explicit") msg.fail(msg.noTake(entry, action, !open))
  }
  return status
}

async function selectValue(ctx: Dispatch, entry: Entry, args: unknown[]) {
  const action = "setValue"
  if (Array.isArray(args[0])) msg.fail(msg.onlyItem(entry, action))
  let opened = false
  try {
    if (!entry.state.open) opened = await changePopup(ctx, entry, action, args, true) === "done"
    const current = live(ctx, entry) ?? msg.fail(msg.unavailable(entry.ref))
    if (aria(current.found.popup ?? current.found.anchor, "aria-multiselectable")) {
      msg.fail(msg.unsupported(entry, action, ["setOpen"]))
    }
    let option = itemOf(current, args[0])
    if (option.selected) return
    let selected = current.items?.find(each => each.selected)
    let display = current.state.value
    const status = await ctx.run(entry, action, args, fresh => {
      const choice = itemOf(fresh, args[0])
      return {
        target: choice.el, chosen: [choice.el], displaced: (fresh.allItems ?? []).filter(each => each.selected).map(each => each.el),
        satisfied: choice.selected,
        disabledMessage: msg.itemDisabled(fresh, choice.label),
        run(el) {
          option = choice
          selected = fresh.items?.find(each => each.selected)
          display = fresh.state.value
          click(el)
        },
      }
    })
    if (status === "satisfied") return
    await quiet()
    const after = live(ctx, entry)
    if (after?.state.open) {
      await verify(ctx, entry, action, false, true, () => live(ctx, entry)?.items?.find(each => each.el === option.el)?.selected)
      return
    }
    if (fold(String(after?.state.value)) === fold(option.label)) return
    // A standard-looking display that stays unchanged is indistinguishable from a veto.
    const unchanged = selected && fold(selected.label) === fold(String(display)) && same(display, after?.state.value)
    if (!unchanged) {
      opened = await changePopup(ctx, entry, action, args, true) === "done"
      const reopened = live(ctx, entry)
      if (reopened?.items?.some(each => each.selected && fold(each.label) === fold(option.label))) return
    }
    await verify(ctx, entry, action, display, option.label, () => live(ctx, entry)?.state.value)
  } finally {
    if (opened && live(ctx, entry)?.state.open) await changePopup(ctx, entry, action, args, false, "cleanup")
  }
}

async function press(ctx: Dispatch, entry: Entry, args: unknown[]) {
  let opened = false
  const what = args.length && !entry.secret ? `press "${String(args[0])}"` : "make this change"
  try {
    let current = entry
    let matching = matchPress(current, args[0])
    const opensPopup = entry.found.kind === "menu" || entry.found.kind === "dialog"
    if (!matching.match && args.length && !entry.state.open && entry.found.trigger && opensPopup) {
      opened = await changePopup(ctx, entry, "press", args, true, "explicit", what) === "done"
    }
    for (let tries = 0; tries < 60 && !matching.match && (opened || performance.now() < ctx.deadline); tries++) {
      current = live(ctx, entry) ?? msg.fail(msg.unavailable(entry.ref))
      matching = matchPress(current, args[0])
      if (!matching.match) await frames()
    }
    let button = matching.match ?? msg.fail(msg.noButton(current, args[0], matching.buttons.map(each => each.label)))
    let wasChecked = false
    const status = await ctx.run(entry, "press", args, fresh => {
      const item = matchPress(fresh, args[0]).match
      if (!item) return
      const chosen = item.el
      const group = chosen.closest('[role=group]') ?? fresh.found.popup
      const displaced = chosen.matches('[role=menuitemradio]') ? fresh.allButtons.filter(el =>
        el !== chosen && group?.contains(el) && (el.closest('[role=group]') ?? fresh.found.popup) === group &&
        el.matches('[role=menuitemradio][aria-checked=true]')) : []
      return {
        target: chosen, chosen: [chosen], displaced,
        run(el) {
          button = item
          wasChecked = aria(el, "aria-checked")
          click(el)
        },
        satisfied: chosen.matches('[role=menuitemradio][aria-checked=true]'),
        disabledMessage: msg.disabled(fresh, fresh.secret ? undefined : item.label),
      }
    }, "explicit", what)
    if (status === "satisfied") {
      if (opened && live(ctx, entry)?.state.open) await changePopup(ctx, entry, "press", args, false, "cleanup")
      return
    }
    const radio = button.el.matches('[role=menuitemradio]')
    const checkbox = button.el.matches('[role=menuitemcheckbox]')
    const desired = radio || !wasChecked
    if (radio || checkbox) {
      if (button.el.isConnected) await frames()
      if (!button.el.isConnected || aria(button.el, "aria-checked") !== desired) {
        const after = live(ctx, entry)
        let reopened = false
        try {
          if (!after?.state.open && !button.el.isConnected) reopened = await changePopup(ctx, entry, "press", args, true, "explicit", what) === "done"
          await verify(ctx, entry, "press", wasChecked, desired, () => {
            const owner = live(ctx, entry)
            const item = owner && matchPress(owner, button.label).match
            return item && aria(item.el, "aria-checked")
          }, checkbox)
        } finally {
          if (reopened && live(ctx, entry)?.state.open) await changePopup(ctx, entry, "press", args, false, "cleanup")
        }
      }
    }
    await quiet()
    const after = live(ctx, entry)
    const label = entry.secret || current.secret || after?.secret ? "[redacted]" : button.label
    return msg.pressed(entry.ref, label, opened, current.state.open !== undefined && !after?.state.open)
  } catch (error) {
    if (opened && live(ctx, entry)?.state.open) await changePopup(ctx, entry, "press", args, false, "cleanup")
    throw error
  }
}

function sameValue(a: unknown, b: unknown): boolean {
  const plain = (value: unknown) =>
    value == null || (Array.isArray(value) && !value.length) ? "" :
      Array.isArray(value) && value.length === 1 ? value[0] : value
  const x = plain(a)
  const y = plain(b)
  return typeof x === "string" && typeof y === "string" ? fold(x.trim()) === fold(y.trim()) :
    Array.isArray(x) && Array.isArray(y) ? x.length === y.length && x.every((each, i) => sameValue(each, y[i])) : same(x, y)
}

export async function perform(ctx: Dispatch, entry: Entry, step: AgentStep) {
  let { action, args = [] } = step
  if (action === "click" || (action === "setValue" && typeof args[0] === "string" &&
    !entry.driver.actions.includes(action) && entry.driver.actions.includes("press"))) action = "press"
  if (holder(entry) && (action === "press" || (entry.driver === accordion && !args.length))) {
    const label = args[0] ?? step.ref.split(">").at(-1)?.trim()
    if (entry.items?.some(each => typeof label === "string" && fold(label) === fold(each.label))) {
      if (action === "press") action = entry.driver === tabs ? "setValue" : "open"
      args = [label]
    }
  }
  const arg = args[0]
  if (action === "expect") {
    if (entry.secret) return msg.fail(msg.forbiddenCheck(entry))
    const held = entry.state.checked ?? entry.state.value
    const label = entry.items?.find(each => each.selected)?.label
    if ((held !== undefined && sameValue(held, arg)) || (label !== undefined && sameValue(label, arg)) ||
      (typeof arg === "string" && wordsMatch(`${entry.label ?? ""} ${entry.rowText ?? ""}`, arg))) return
    return msg.fail(msg.expectMismatch(entry, entry.rowText ?? held, arg))
  }
  if (!entry.actions.includes(action)) return msg.fail(msg.unsupported(entry, action))
  if (action === "press") return press(ctx, entry, args)
  if (action === "setValue" && entry.driver === select) return selectValue(ctx, entry, args)

  if (action === "setOpen" || action === "setChecked") {
    if (typeof arg !== "boolean") return msg.fail(msg.boolType(entry, action, arg))
    if (action === "setOpen" && entry.found.kind !== "collapsible") {
      await changePopup(ctx, entry, action, args, arg)
      return
    }
    const key = action === "setOpen" ? "open" : "checked"
    const oldPanel = key === "open" ? panelOf(entry.found.anchor) : undefined
    const check = () => {
      const fresh = live(ctx, entry)
      if (!fresh) return arg === false && key === "open" ? false : undefined
      if (key === "open" && !panelReady(fresh.found.anchor, arg, undefined, oldPanel)) return !arg
      return fresh.state[key]
    }
    const status = await ctx.run(entry, action, args, fresh => {
      const el = fresh.found.anchor
      if (el instanceof HTMLInputElement && el.indeterminate && arg === el.checked) {
        msg.fail(msg.noTake(fresh, action, "mixed"))
      }
      return { target: el, satisfied: fresh.state[key] === arg, run: click }
    })
    if (status === "done") await verify(ctx, entry, action, entry.state[key], arg, check)
    return
  }
  if (entry.found.anchor instanceof HTMLInputElement && entry.found.kind === "input" || entry.found.kind === "textarea") {
    if (action !== "clear" && typeof arg !== "string" && typeof arg !== "number") return msg.fail(msg.textType(entry, arg))
    const value = action === "clear" ? "" : String(arg)
    const status = await ctx.run(entry, action, args, fresh => {
      const field = fresh.found.anchor as HTMLInputElement | HTMLTextAreaElement
      if (field.maxLength >= 0 && value.length > field.maxLength) msg.fail(msg.maxLength(fresh, field.maxLength, value.length))
      return { target: field, satisfied: !fresh.secret && field.value === value, run: el => setNativeValue(el, value) }
    })
    if (status === "done" && !entry.secret) await verify(ctx, entry, action, entry.state.value, value, () => live(ctx, entry)?.state.value)
    return
  }

  if (Array.isArray(arg)) return msg.fail(msg.onlyItem(entry, action))
  if (entry.driver === accordion && arg === undefined) return msg.fail(msg.itemRequired(entry, action))
  let item = itemOf(entry, arg)
  let want = action === "toggle" ? !item.selected : action !== "close"
  let priorPanel: HTMLElement | undefined
  const status = await ctx.run(entry, action, args, fresh => {
    const choice = itemOf(fresh, arg)
    const nativeSelect = fresh.found.anchor instanceof HTMLSelectElement
    if (nativeSelect && fresh.allItems?.find(each => each.value === choice.value)?.el !== choice.el) {
      msg.fail(msg.ambiguousItem(fresh, arg, (fresh.allItems ?? []).filter(each => each.value === choice.value).map(each => each.value)))
    }
    const companionInput = fresh.found.kind === "radio" && companion(choice.el, "radio")
    const displaced = (fresh.allItems ?? []).filter(each => each.selected && (fresh.driver === accordion || each.el !== choice.el))
    return {
      target: nativeSelect ? fresh.found.anchor : choice.el,
      chosen: [choice.el],
      displaced: displaced.map(each => each.el),
      affected: [choice.el, ...displaced.map(each => each.el)],
      satisfied: action !== "toggle" && choice.selected === want,
      gates: [choice.el, ...(companionInput ? [companionInput] : [])],
      disabledMessage: msg.itemDisabled(fresh, choice.label),
      run(el) {
        item = choice
        priorPanel = holder(entry) ? panelOf(choice.el) : undefined
        if (action === "toggle") want = !choice.selected
        if (nativeSelect) setNativeValue(el, choice.value)
        else click(el)
      },
    }
  })
  if (status !== "done") return
  const read = () => {
    const current = live(ctx, entry)
    const member = current?.items?.find(each => each.el === item.el)
    if (!member) return undefined
    if (holder(entry) && !panelReady(member.el, want, entry.driver === tabs ? "tabpanel" : "region", priorPanel)) return !want
    return member.selected
  }
  if (!await until(() => ctx.signal?.aborted || read() === want)) {
    const current = live(ctx, entry)
    const now = current?.state.value
    const subject = current?.secret ? current : entry
    msg.fail(same(entry.state.value, now) ? msg.noTake(subject, action, now) : msg.wrongTake(subject, action, now, arg))
  }
  if (ctx.signal?.aborted) msg.fail(msg.cancelled(entry.ref, action))
}

