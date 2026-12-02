// Adapted from UI SDK page/agent/agent.ts at b5468c6.
import { live, verify } from "./dispatch"
import type { Dispatch } from "./dispatch"
import { aria, click, escape, frames, until, visible } from "./dom"
import { matchPress } from "./find"
import * as msg from "./messages"
import type { Entry } from "./scan"

export async function changePopup(ctx: Dispatch, entry: Entry, action: string, args: unknown[], open: boolean,
  mode: "explicit" | "cleanup" = "explicit", what?: string) {
  let opened: Entry | undefined
  let closing: HTMLElement | undefined
  const status = await ctx.run(entry, action, args, current => {
    const target = open ? current.found.trigger : current.found.popup
    const satisfied = current.state.open === open
    if (!target && !satisfied) return
    const affected = current.found.popup ? [current.found.popup] : []
    return { target: target ?? current.found.anchor, satisfied, affected, run(el) {
      if (open) {
        opened = current
        click(el)
      } else {
        closing = el
        if (el instanceof HTMLDialogElement) {
          if (el.dispatchEvent(new Event("cancel", { cancelable: true }))) el.close()
        } else escape(el)
      }
    } }
  }, mode, what)
  if (status === "done") {
    const ready = await until(() => {
      const current = live(ctx, entry)
      // Base UI mounts anchored popups at the viewport origin with opacity 0 before positioning them.
      if (open) return !!current?.found.popup?.checkVisibility({ opacityProperty: true })
      return !current?.found.popup && (!closing || (closing instanceof HTMLDialogElement
        ? !closing.isConnected || !closing.open : !visible(closing)))
    }, 60, open)
    if (ready && opened) ctx.deadline = Math.max(ctx.deadline, performance.now() + 500)
    if (!ready && mode === "explicit") {
      if (opened) await changePopup(ctx, opened, action, args, false, "cleanup")
      msg.fail(msg.noTake(entry, action, !open))
    }
  }
  return opened
}

export async function press(ctx: Dispatch, entry: Entry, args: unknown[]) {
  let opened: Entry | undefined
  const what = args.length && !entry.secret ? `press "${String(args[0])}"` : "make this change"
  try {
    let current = entry
    let matching = matchPress(current, args[0])
    const opensPopup = entry.found.kind === "menu" || entry.found.kind === "dialog"
    if (!matching.match && args.length && !entry.state.open && entry.found.trigger && opensPopup) {
      opened = await changePopup(ctx, entry, "press", args, true, "explicit", what)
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
          ctx.pressed = true
          click(el)
        },
        satisfied: chosen.matches('[role=menuitemradio][aria-checked=true]'),
        disabledMessage: msg.disabled(fresh, fresh.secret ? undefined : item.label),
      }
    }, "explicit", what)
    if (status === "satisfied") {
      if (opened) await changePopup(ctx, opened, "press", args, false, "cleanup")
      return
    }
    const radio = button.el.matches('[role=menuitemradio]')
    const checkbox = button.el.matches('[role=menuitemcheckbox]')
    const desired = radio || !wasChecked
    const result = () => {
      const after = live(ctx, entry)
      const label = entry.secret || current.secret || after?.secret ? "[redacted]" : button.label
      return msg.pressed(entry.ref, label, !!opened, current.state.open !== undefined && !after?.state.open)
    }
    if (radio || checkbox) {
      const read = () => {
        const owner = live(ctx, entry)
        const item = owner && matchPress(owner, button.label).match
        if (item && item.el.getAttribute("role") === button.el.getAttribute("role")) return aria(item.el, "aria-checked")
      }
      if (button.el.isConnected) await frames()
      let reopened: Entry | undefined
      const reopen = async () => {
        const owner = live(ctx, entry)
        if (owner?.state.open === false && !owner.secret) {
          reopened = await changePopup(ctx, entry, "press", args, true, "explicit", what)
        }
      }
      const close = (popup: Entry) => changePopup(ctx, popup, "press", args, false, "cleanup")
      let check: () => void
      try {
        await reopen()
        check = await verify(ctx, entry, "press", wasChecked, desired, read, checkbox)
      } catch (error) {
        if (reopened) await close(reopened)
        throw error
      }
      ctx.postcondition = async () => {
        let holds = false
        try {
          await reopen()
          check()
          holds = true
        } finally {
          const cleanup = reopened ?? (!holds ? opened : undefined)
          if (cleanup) await close(cleanup)
        }
      }
    }
    if (radio || checkbox) await ctx.settleBeforeVerification()
    else await ctx.settling.quiet()
    return radio || checkbox ? result : result()
  } catch (error) {
    if (opened) await changePopup(ctx, opened, "press", args, false, "cleanup")
    throw error
  }
}
