// Adapted from UI SDK page/agent/agent.ts at b5468c6.
import { live, verify } from "./dispatch"
import type { Dispatch } from "./dispatch"
import { aria, click, escape, frames, task, until, visible } from "./dom"
import { popupSelector } from "./drivers/button"
import { matchPress } from "./find"
import * as msg from "./messages"
import type { Entry } from "./scan"
import { fold, same } from "./text"
import type { AgentStep } from "./types"

const groupOf = (item: HTMLElement, popup?: HTMLElement) => {
  const group = item.closest('[role=group]')
  return group && popup?.contains(group) ? group : null
}
const groupsOf = (popup: HTMLElement) => [...popup.querySelectorAll('[role=group]')]
  .filter(group => group.closest(popupSelector) === popup)

export async function changePopup(ctx: Dispatch, entry: Entry, action: string, args: unknown[], open: boolean,
  mode: "explicit" | "verification" | "cleanup" = "explicit", what?: string) {
  let opened: Entry | undefined
  let closing: HTMLElement | undefined
  const status = await ctx.run(entry, action, args, current => {
    const target = open ? current.found.trigger : current.found.popup
    const satisfied = current.state.open === open
    if (!target && !satisfied) return
    const affected = current.found.popup ? [current.found.popup] : []
    return { target: target ?? current.found.anchor, satisfied, affected, verificationReopen: mode === "verification", run(el) {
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
  }, mode === "cleanup" ? mode : "explicit", what)
  if (status === "done") {
    const holds = () => {
      if (open) {
        const trigger = opened?.found.trigger
        if (!trigger?.isConnected) return false
        // Check the trigger's popup before scanning, including while it positions at opacity zero.
        const popup = entry.driver.group(trigger, new Set())?.popup
        if (!popup?.checkVisibility({ opacityProperty: true })) return false
      }
      const current = live(ctx, entry)
      if (open) return current?.found.popup !== undefined
      return !current?.found.popup && (!closing || (closing instanceof HTMLDialogElement
        ? !closing.isConnected || !closing.open : !visible(closing)))
    }
    const ready = await until(holds, 60, open)
    const fail = () => {
      const current = live(ctx, entry)
      const subject = current?.secret && !entry.secret ? { ...current, label: undefined } : entry
      msg.fail(msg.noTake(subject, action, !open))
    }
    if (ready && opened) ctx.deadline = Math.max(ctx.deadline, performance.now() + 500)
    if (!ready && mode !== "cleanup") {
      if (opened) await changePopup(ctx, opened, action, args, false, "cleanup")
      fail()
    }
    if (action === "setOpen" && mode === "explicit") ctx.postcondition = () => {
      if (!holds()) fail()
    }
  }
  return opened
}

export async function press(ctx: Dispatch, entry: Entry, args: unknown[], scoped?: AgentStep) {
  let opened: Entry | undefined
  const what = args.length && !entry.secret ? `press "${String(args[0])}"` : "make this change"
  try {
    let current = entry
    const match = (fresh: Entry) => matchPress(fresh, args[0], !!scoped)
    let matching = match(current)
    const opensPopup = scoped || entry.found.kind === "menu" || entry.found.kind === "dialog"
    if (!matching.match && args.length && !entry.state.open && entry.found.trigger && opensPopup) {
      opened = await changePopup(ctx, entry, "press", args, true, "explicit", what)
    }
    for (let tries = 0; tries < 60 && !matching.match && (opened || performance.now() < ctx.deadline); tries++) {
      current = live(ctx, entry) ?? msg.fail(msg.unavailable(entry.ref))
      matching = match(current)
      if (!matching.match) await frames()
    }
    const missing = (fresh: Entry, arg: unknown, buttons: Entry["buttons"]) =>
      scoped?.action === "setValue" ? msg.noItem(fresh, arg, buttons) : msg.noButton(fresh, arg, buttons.map(each => each.label))
    let button = matching.match ?? msg.fail(missing(current, args[0], matching.buttons))
    let wasChecked = false
    let role: string | null = null
    let group: Element | null = null
    let groupIndex = -1
    let groupName = ""
    let itemIndex = -1
    let buttonArgs = args
    const asked = scoped?.args?.[0]
    const checked = scoped?.action === "setChecked" && typeof asked === "boolean" ? asked : undefined
    const status = await ctx.run(entry, "press", args, fresh => {
      const { match: item, buttons } = match(fresh)
      if (!item) return
      if (scoped?.action === "setValue" && asked !== undefined && (typeof asked !== "string" || fold(asked) !== fold(item.label))) {
        msg.fail(msg.noItem(fresh, asked, buttons))
      }
      const chosen = item.el
      const radio = chosen.matches("[role=menuitemradio]")
      const checkbox = chosen.matches("[role=menuitemcheckbox]")
      if (scoped && (scoped.action === "setValue" && !radio ||
          scoped.action === "setChecked" && !(checkbox || (radio && checked === true)))) {
        msg.fail(msg.unsupported(fresh, scoped.action))
      }
      const popup = fresh.found.popup
      const chosenGroup = groupOf(chosen, popup)
      const displaced = radio ? fresh.allButtons.filter(el =>
        el !== chosen && groupOf(el, popup) === chosenGroup &&
        el.matches('[role=menuitemradio][aria-checked=true]')) : []
      const actual = scoped ? [item.label] : args
      return {
        target: chosen, args: actual, chosen: [chosen], displaced,
        run(el) {
          button = item
          buttonArgs = actual
          wasChecked = aria(el, "aria-checked")
          role = el.getAttribute("role")
          if (popup && (role === "menuitemradio" || role === "menuitemcheckbox")) {
            group = chosenGroup
            groupIndex = group ? groupsOf(popup).indexOf(group) : -1
            groupName = group ? fresh.reader.nameOf(group, false) : ""
            itemIndex = fresh.allButtons.filter(each => groupOf(each, popup) === group).indexOf(el)
          }
          ctx.pressed = true
          click(el)
        },
        satisfied: (radio || (checkbox && checked !== undefined)) &&
          chosen.getAttribute("aria-checked") === String(radio || checked),
        disabledMessage: msg.disabled(fresh, fresh.secret ? undefined : item.label),
      }
    }, "explicit", what)
    if (status === "satisfied") {
      if (opened) await changePopup(ctx, opened, "press", args, false, "cleanup")
      return
    }
    const radio = role === "menuitemradio"
    const checkbox = role === "menuitemcheckbox"
    const desired = checked ?? (radio || !wasChecked)
    const result = () => {
      const after = live(ctx, entry)
      const label = entry.secret || current.secret || after?.secret ? "[redacted]" : button.label
      return msg.pressed(entry.ref, label, !!opened, current.state.open !== undefined && !after?.state.open)
    }
    if (radio || checkbox) {
      const read = () => {
        const owner = live(ctx, entry)
        const popup = owner?.found.popup
        if (!owner || !popup) return
        const correctRole = (el: HTMLElement) => el.getAttribute("role") === role
        if (button.el.isConnected) {
          if (owner.allButtons.includes(button.el) && correctRole(button.el) && !owner.reader.marks.hidden(button.el)) {
            return aria(button.el, "aria-checked")
          }
          return
        }
        const groups = groupsOf(popup)
        const currentGroup = group && (groups.includes(group) ? group : groups[groupIndex])
        if (group && (!currentGroup || owner.reader.nameOf(currentGroup, false) !== groupName)) return
        const atPosition = owner.allButtons.filter(each => groupOf(each, popup) === currentGroup)[itemIndex]
        const matches = owner.buttons.filter(each => each.label === button.label && correctRole(each.el) &&
          groupOf(each.el, popup) === currentGroup)
        if (matches.length === 1 && matches[0].el === atPosition) return aria(atPosition, "aria-checked")
      }
      if (button.el.isConnected) await frames()
      const evidence = (owner?: Entry) =>
        ({ label: owner?.label, row: owner?.rowText, text: owner?.found.trigger?.textContent })
      let reopened: Entry | undefined
      let beforeReopen: ReturnType<typeof evidence> | undefined
      const reopen = async () => {
        const owner = live(ctx, entry)
        if (owner?.state.open === false && !owner.secret) {
          beforeReopen = evidence(owner)
          reopened = await changePopup(ctx, entry, "press", buttonArgs, true, "verification", what)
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
        if (reopened && beforeReopen) {
          await ctx.settling.quiet(2)
          await task()
          if (!same(beforeReopen, evidence(live(ctx, entry)))) msg.fail(msg.cleanupChanged(entry.ref, "press"))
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
