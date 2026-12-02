// Adapted from UI SDK page/agent/agent.ts at b5468c6.
import { scopedLinkChanged } from "./dispatch"
import type { Dispatch } from "./dispatch"
import { aria, buttonSelector, click, escape, frames, linkSelector, otherLinkTarget, popupLink, popupSelector,
  sameDocumentFragment, task, until, visible } from "./dom"
import type { Item, PerformOptions } from "./drivers/driver"
import { find, findInOwner, fromPlace, itemPlace, matchingLinks, matchPress, scopedPopup } from "./find"
import * as msg from "./messages"
import type { Entry } from "./scan"
import { fold, same } from "./text"

const groupOf = (item: HTMLElement, popup?: HTMLElement) => {
  const group = item.closest('[role=group]')
  return group && popup?.contains(group) ? group : null
}
const groupsOf = (popup: HTMLElement) => [...popup.querySelectorAll('[role=group]')]
  .filter(group => group.closest(popupSelector) === popup)

type PopupOptions = {
  open: boolean; mode?: "explicit" | "verification" | "cleanup"; what?: string
  item?: (entry: Entry) => Item | undefined
}

export async function changePopup(ctx: Dispatch, entry: Entry, action: string, args: unknown[],
  { open, mode = "explicit", what, item }: PopupOptions) {
  let opened: Entry | undefined
  let opening: HTMLElement | undefined
  let closing: HTMLElement | undefined
  const status = await ctx.run(entry, action, args, current => {
    const member = item?.(current)
    const target = open ? item ? member?.el : current.found.trigger : current.found.popup
    const satisfied = item ? !!member?.selected === open : current.state.open === open
    if (!target && !satisfied) return
    const affected = current.found.popup ? [current.found.popup] : []
    return {
      target: target ?? current.found.anchor, satisfied, affected,
      ...(member && { chosen: [member.el], displaced: current.rawItems!.filter(each => each.selected).map(each => each.el) }),
      verificationReopen: mode === "verification",
      run(el) {
        if (open) {
          opened = current
          opening = el
          clickExplicit(ctx, current, el)
        } else {
          closing = el
          if (el instanceof HTMLDialogElement) {
            if (el.dispatchEvent(new Event("cancel", { cancelable: true }))) el.close()
          } else escape(el)
        }
      },
    }
  }, { mode: mode === "cleanup" ? mode : "explicit", what })
  if (status === "done") {
    const holds = () => {
      if (open) {
        const trigger = opening
        if (!trigger?.isConnected || item && !aria(trigger, "aria-expanded")) return false
        // Check the trigger's popup before scanning, including while it positions at opacity zero.
        const popup = entry.driver.group(trigger, new Set())?.popup
        if (!popup?.checkVisibility({ opacityProperty: true })) return false
      }
      const current = ctx.live(entry)
      if (open) return current?.found.popup !== undefined
      return (item && current ? !item(current)?.selected : !current?.found.popup) && (!closing || (closing instanceof HTMLDialogElement
        ? !closing.isConnected || !closing.open : !visible(closing)))
    }
    const ready = await until(holds, { pairs: 60, watchFirstPair: open })
    const fail = () => {
      const current = ctx.live(entry)
      const subject = current?.secret && !entry.secret ? { ...current, label: undefined } : entry
      msg.fail(msg.noTake(subject, action, !open))
    }
    if (ready && opened) ctx.deadline = Math.max(ctx.deadline, performance.now() + 500)
    if (!ready && mode !== "cleanup") {
      if (opened) await changePopup(ctx, opened, action, args, { open: false, mode: "cleanup", item })
      fail()
    }
    if (action === "setOpen" && mode === "explicit") ctx.postcondition = () => {
      if (!holds()) fail()
    }
  }
  return opened
}

export function closeOpenedPopup(ctx: Dispatch, opened: Entry, action: string, args: unknown[]) {
  return changePopup(ctx, opened, action, args, { open: false, mode: "cleanup" })
}

export async function setPopupOpen(ctx: Dispatch, entry: Entry, action: string, args: unknown[]) {
  const open = args[0]
  if (typeof open !== "boolean") return msg.fail(msg.boolType(entry, action, open))
  await changePopup(ctx, entry, action, args, { open })
}

// Cancels a navigation that would leave the document until the step's result window ends.
function guardNavigation(ctx: Dispatch, message: string) {
  if (ctx.linkNavigation) {
    ctx.linkNavigation.message = msg.stepLeavesPage
    return true
  }
  const navigation = window.navigation
  if (!navigation) return false
  let cancelled = false
  const cancel = (event: NavigateEvent) => {
    if (!event.destination.sameDocument && event.cancelable) {
      event.preventDefault()
      cancelled = true
    }
  }
  navigation.addEventListener("navigate", cancel, true)
  ctx.linkNavigation = {
    cancelled: () => cancelled, dispose: () => navigation.removeEventListener("navigate", cancel, true),
    message,
  }
  return true
}

export function clickExplicit(ctx: Dispatch, entry: Entry, el: HTMLElement, name?: string, link = false) {
  const anchor = el.closest("a[href]")
  if (link || anchor) {
    const leaves = msg.leavesPage(entry, name ?? (entry.reader.nameOf(el) || entry.label || ""))
    let url: URL | undefined
    if (link) {
      if (otherLinkTarget(anchor ?? el) || anchor && anchor !== el &&
        (el.hasAttribute("download") || el.getAttribute("target") && otherLinkTarget(el))) msg.fail(leaves)
      const href = anchor?.getAttribute("href")
      try {
        if (href != null) url = new URL(href, el.baseURI)
      } catch {
        return msg.fail(leaves)
      }
      if (url && ["javascript:", "mailto:", "tel:"].includes(url.protocol)) msg.fail(leaves)
    }
    // Without the Navigation API only a same-document fragment can be pressed as a link.
    if (!guardNavigation(ctx, leaves) && link && !sameDocumentFragment(url?.href ?? "", el.ownerDocument)) {
      msg.fail(leaves)
    }
  }
  click(el)
}

export async function press(ctx: Dispatch, entry: Entry, action: string, args: unknown[],
  { scoped, originalRef, matched, restoreLookup }: PerformOptions = {}) {
  let opened: Entry | undefined
  const what = args.length && !entry.secret ? `press "${String(args[0])}"` : "make this change"
  const explicitItems = entry.driver.panels?.explicitOnly
  const ref = originalRef ?? entry.ref
  const item = (fresh: Entry) => {
    const matches = itemPlace(fresh, ref)
    if (matches.length > 1) msg.fail(msg.ambiguousItem(fresh, ref, matches.map(each => each.label)))
    return matches[0]
  }
  const named = explicitItems && args.length ? item(entry) : undefined
  const matchedLink = !!matched && popupLink(matched)
  const match = (fresh: Entry) => {
    if (matched) return { buttons: fresh.buttons, match: fresh.buttons.find(button => button.el === matched &&
      popupLink(button.el) === matchedLink && (!matchedLink || !fresh.secret)) }
    if (entry.found.kind === "link" && (fresh.found.kind !== "link" || fresh.found.anchor !== entry.found.anchor)) {
      return { buttons: fresh.buttons }
    }
    if (named) {
      if (item(fresh)?.el !== named.el || fresh.found.trigger !== named.el || !fresh.found.popup) return { buttons: [] }
      return matchPress({ ...fresh, buttons: fresh.buttons.filter(button => popupLink(button.el)) }, args[0], { scoped: true })
    }
    return matchPress(fresh, args[0], { scoped: !!scoped })
  }
  try {
    let current = entry
    let matching = match(current)
    const opensPopup = scoped || entry.driver.popupPress
    if (!matching.match && named && !named.selected) {
      const currentItem = (fresh: Entry) => {
        const current = item(fresh)
        if (current?.el === named.el) return current
      }
      opened = await changePopup(ctx, entry, action, args, { open: true, what, item: currentItem })
    } else if (explicitItems && !entry.state.open) {
      msg.fail(msg.itemRequired(entry, action))
    } else if (!matching.match && args.length && !entry.state.open && entry.found.trigger && opensPopup) {
      opened = await changePopup(ctx, entry, action, args, { open: true, what })
    }
    for (let tries = 0; tries < 60 && !matching.match && (opened || performance.now() < ctx.deadline); tries++) {
      current = ctx.live(entry) ?? msg.fail(msg.unavailable(entry.ref))
      matching = match(current)
      if (!matching.match) await frames()
    }
    const missing = (fresh: Entry, arg: unknown, buttons: Entry["buttons"]) =>
      scoped?.action === "setValue" ? msg.noItem(fresh, arg, buttons) : msg.noButton(fresh, arg, buttons.map(each => each.label))
    let button = matching.match ?? msg.fail(missing(current, args[0], matching.buttons))
    const scopedRef = scoped?.ref ?? ref
    const scope = fromPlace(scopedRef)
    const linkElement = button.el
    const recheck = scope && (entry.found.kind === "link" || scoped && popupLink(linkElement)) ? () => {
      const entries = ctx.listed(true)
      if (find(entries, scopedRef, "press")) return false
      if (scoped && !matched) {
        for (const near of [false, true]) {
          if (findInOwner(entries, scope, "press", { near })) return false
          const owner = scopedPopup(entries, scoped, near)
          if (owner) {
            const link = matchPress(owner.entry, owner.button, { scoped: true }).match
            return link?.el === linkElement && popupLink(linkElement)
          }
        }
        return false
      }
      const popupButtons = !scoped?.args?.length && (entry.found.kind !== "link" || !args.length)
      const exact = matchingLinks(entries, scopedRef, { popupButtons })
      const links = exact.length ? exact : matchingLinks(entries, scopedRef, { popupButtons, near: true })
      return links.length === 1 && links[0].el === linkElement
    } : undefined
    let wasChecked = false
    let role: string | null = null
    let group: Element | null = null
    let groupIndex = -1
    let groupName = ""
    let itemIndex = -1
    let buttonArgs = args
    const asked = scoped?.args?.[0]
    const checked = scoped?.action === "setChecked" && typeof asked === "boolean" ? asked : undefined
    const status = await ctx.run(entry, action, args, fresh => {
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
      const displaced = radio ? fresh.rawButtons.filter(el =>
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
            groupName = group ? fresh.reader.nameOf(group, { useContent: false }) : ""
            itemIndex = fresh.rawButtons.filter(each => groupOf(each, popup) === group).indexOf(el)
          }
          const link = el.matches(linkSelector) && (fresh.found.kind === "link" || !!popup && !el.matches(buttonSelector))
          clickExplicit(ctx, fresh, el, item.label, link)
          ctx.pressed = true
        },
        satisfied: (radio || (checkbox && checked !== undefined)) &&
          chosen.getAttribute("aria-checked") === String(radio || checked),
        disabledMessage: msg.disabled(fresh, fresh.secret ? undefined : item.label),
      }
    }, { what, recheck })
    if (status === "satisfied") {
      if (opened) await closeOpenedPopup(ctx, opened, action, args)
      return
    }
    const radio = role === "menuitemradio"
    const checkbox = role === "menuitemcheckbox"
    const desired = checked ?? (radio || !wasChecked)
    const result = () => {
      const after = ctx.live(entry)
      const label = entry.secret || current.secret || after?.secret ? "[redacted]" : button.label
      return msg.pressed(entry.ref, label, !!opened, current.state.open !== undefined && !after?.state.open)
    }
    if (radio || checkbox) {
      const read = () => {
        const owner = ctx.live(entry)
        const popup = owner?.found.popup
        if (!owner || !popup) return
        const correctRole = (el: HTMLElement) => el.getAttribute("role") === role
        if (button.el.isConnected) {
          if (owner.rawButtons.includes(button.el) && correctRole(button.el) && !owner.reader.marks.hidden(button.el)) {
            return aria(button.el, "aria-checked")
          }
          return
        }
        const groups = groupsOf(popup)
        const currentGroup = group && (groups.includes(group) ? group : groups[groupIndex])
        if (group && (!currentGroup || owner.reader.nameOf(currentGroup, { useContent: false }) !== groupName)) return
        const atPosition = owner.rawButtons.filter(each => groupOf(each, popup) === currentGroup)[itemIndex]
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
        const owner = ctx.live(entry)
        if (owner?.state.open === false && !owner.secret) {
          beforeReopen = evidence(owner)
          reopened = await changePopup(ctx, entry, action, buttonArgs, { open: true, mode: "verification", what })
        }
      }
      let check: () => void
      try {
        await reopen()
        check = await ctx.verify(entry, action, { before: wasChecked, want: desired, read, changedNothing: checkbox })
      } catch (error) {
        if (reopened) await closeOpenedPopup(ctx, reopened, action, args)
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
          if (cleanup) await closeOpenedPopup(ctx, cleanup, action, args)
        }
        if (reopened && beforeReopen) {
          await ctx.settling.quiet(2)
          await task()
          if (!same(beforeReopen, evidence(ctx.live(entry)))) msg.fail(msg.cleanupChanged(entry.ref, action))
        }
      }
    }
    if (radio || checkbox) await ctx.settleBeforeVerification()
    else await ctx.settling.quiet()
    return radio || checkbox ? result : result()
  } catch (error) {
    if (opened) {
      if (named) {
        const openedItem = (fresh: Entry) => fresh.items?.find(each => each.el === named.el)
        await changePopup(ctx, opened, action, args, { open: false, mode: "cleanup", item: openedItem })
        const current = ctx.live(entry)
        if (current && openedItem(current)?.selected) {
          msg.fail(msg.messageOf(error) + msg.itemStillOpen(current, named.label))
        }
      } else await closeOpenedPopup(ctx, opened, action, args)
    }
    if (restoreLookup && !ctx.pressed) {
      const current = ctx.live(entry)
      if (error === scopedLinkChanged || !current?.listed || !match(current).match) await restoreLookup()
    }
    throw error
  }
}
