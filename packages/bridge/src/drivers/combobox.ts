import { aria, click, disabled, elements, escape, labelsOf, linked, setNativeValue, shown, until } from "../dom"
import type { Dispatch } from "../dispatch"
import { byLinks } from "../marks"
import * as msg from "../messages"
import type { Entry } from "../scan"
import { fold, same } from "../text"
import { expanded, required, single } from "./driver"
import type { Driver, Found, Item } from "./driver"
import type { Reader } from "../dom"

const inputSelector = "input[role=combobox][aria-haspopup=listbox]"
const triggerSelector = ":is(button,a[href])[role=combobox][aria-haspopup=dialog]"
const dismissSelector = "span[role=button][aria-label=Dismiss]"
// Combobox.Chip is a div with tabindex -1 and no role; its remove button and the input are excluded.
const chipSelector = ':not(input,button,a,[role])[tabindex="-1"]'
const chipButton = ':is(button,[role=button])[tabindex="-1"]'
const chipsSelector = "[role=toolbar],[data-slot=combobox-chips]"
const modes = new WeakMap<HTMLElement, "single" | "multiple">()
const chipContainers = new WeakMap<HTMLElement, HTMLElement>()
const named = new WeakSet<HTMLElement>()
const verified = new WeakMap<HTMLElement, { label: unknown; committed: string }>()
const selecting = new WeakSet<Dispatch>()

const unchanged = (entry: Entry, action: string) => `${action} on ${msg.nameOf(entry)} didn't take: its selection did not change.`
const unreadable = (entry: Entry, action: string) => `${action} on ${msg.nameOf(entry)} didn't take. The selection could not be read.`
const stillOpen = "Its list stays open: without chips or form inputs, only the open list shows the selection, so later steps can check it."
const changedAgain = (entry: Entry, action: string) =>
  `${action} on ${msg.nameOf(entry)} didn't take: its selection changed again after it was checked.`
const unlisted = (entry: Entry, action: string) =>
  `${action} on ${msg.nameOf(entry)} needs every selected option readable in its open list, with no search typed.`

// Combobox.Root renders its children, then a hidden companion input, then one hidden input per value of a named multiple Root.
function rootOf(el: HTMLElement) {
  // The trigger's own popup can be portalled into a container before the companion.
  const popup = linked(el)
  const foreign = (node: Element) => node.matches("[role=combobox]") && !popup?.contains(node)
  for (let node: HTMLElement | null = el; node; node = node.parentElement) {
    for (let sibling = node.nextElementSibling; sibling; sibling = sibling.nextElementSibling) {
      if (sibling instanceof HTMLInputElement && sibling.type === "text" && sibling.tabIndex === -1 && aria(sibling, "aria-hidden")) {
        return { node, field: sibling }
      }
      // Another combobox's markup means the companion belongs to a different Root.
      if (foreign(sibling) || elements(sibling, "[role=combobox]").some(foreign)) return
    }
  }
}
// A multiple Root's companion has neither name nor value, and its hidden inputs all carry the Root's name.
function hiddenValues(field: HTMLInputElement) {
  const values: string[] = []
  const first = field.nextElementSibling
  if (field.name || field.value || !(first instanceof HTMLInputElement)) return values
  for (let next: Element | null = first; next instanceof HTMLInputElement && next.type === "hidden" && next.name && next.name === first.name;
    next = next.nextElementSibling) values.push(next.value)
  return values
}
// A container belongs to this Combobox only inside the Root's own markup, which never contains the companion.
function own(el: HTMLElement, selector: string) {
  const container = el.parentElement?.closest<HTMLElement>(selector)
  if (container && rootOf(el)?.node.contains(container) && container.querySelectorAll(inputSelector).length === 1) return container
}

const inPopup = (found: Found) => found.anchor.matches(triggerSelector)
const inputOf = ({ anchor, popup }: Found) =>
  (anchor.matches(inputSelector) ? anchor : popup?.querySelector(inputSelector)) as HTMLInputElement | undefined
const listOf = (found: Found) => {
  const input = inputOf(found)
  const list = input && linked(input)
  if (list?.matches("[role=listbox]")) return list
}
// Base UI marks Combobox.Trigger and Combobox.InputGroup with data-placeholder while nothing is selected.
const markerOf = (found: Found) => inPopup(found) ? found.anchor : own(found.anchor, "[role=group]")
const chipsOf = ({ anchor }: Found) => {
  const container = chipContainers.get(anchor)
  if (!container) return
  const chips = elements(container, chipSelector)
  return chips.filter(chip => !chips.some(other => other !== chip && other.contains(chip)))
}
const held = (found: Found) => {
  const field = rootOf(found.anchor)?.field
  return field ? hiddenValues(field) : []
}
// The form value: the companion's, or a multiple Root's hidden inputs, which survive its list closing.
export function comboboxValue(found: Found) {
  const hidden = held(found)
  return hidden.length ? JSON.stringify(hidden.sort()) : rootOf(found.anchor)?.field.value
}

function optionLabel(el: HTMLElement, reader: Reader) {
  // aria-labelledby names first (§4.4), read as names are while the open list hides the page from assistive technology.
  // nameOf reads nothing in a secret list, whose options are private parts.
  const labelled = el.hasAttribute("aria-labelledby") && !reader.marks.privateParts.has(el) ? reader.nameOf(el, { naming: true }) : ""
  return labelled || el.getAttribute("aria-label") || reader.textOf(el, { own: true, readPrivatePart: true })
}
// Base UI hides the chips from assistive technology while the list is open, so read them as names are read.
function chipLabel(chip: HTMLElement, reader: Reader) {
  return reader.textOf(chip, { own: true, naming: true, readPrivatePart: true, skip: new Set(elements(chip, chipButton)) })
}

// The selected options of an open list that no search filters, or undefined when they are not all readable.
function visibleSelection(found: Found, reader: Reader) {
  const list = listOf(found)
  if (!list || !found.popup || inputOf(found)?.value || !shown(list, { seen: true })) return
  const options = elements(list, "[role=option][aria-selected=true]")
  if (options.some(el => reader.marks.hidden(el) || (reader.marks.privateText(el) && !reader.marks.privateText(list)))) return
  return options.map(el => optionLabel(el, reader))
}
// The marker is current evidence; a remembered name only counts where there is no marker.
function emptyNow(found: Found) {
  const marker = markerOf(found)
  if (marker) return marker.hasAttribute("data-placeholder")
  return named.has(found.anchor) && !!rootOf(found.anchor) && !held(found).length
}

const equalLabel = (label: unknown, asked: string) => typeof label === "string" && fold(label) === fold(asked)
const sorted = (labels: unknown[]) => labels.map(label => fold(String(label))).sort()
// Selections are multisets: two values with the same label count twice.
const sameSelection = (now: unknown, labels: string[]) => Array.isArray(now) && same(sorted(now), sorted(labels))
function without(labels: string[], removed: string[]) {
  const rest = [...labels]
  for (const label of removed) {
    const index = rest.findIndex(each => equalLabel(each, label))
    if (index >= 0) rest.splice(index, 1)
  }
  return rest
}

function type(input: HTMLElement, value: string) {
  setNativeValue(input, value, new InputEvent("input", {
    bubbles: true, inputType: value ? "insertText" : "deleteContentBackward", data: value || null,
  }))
}

function live(ctx: Dispatch, entry: Entry) {
  return ctx.live(entry) ?? msg.fail(msg.unavailable(entry.ref))
}

function optionOf(entry: Entry, label: string) {
  const exact = entry.items?.filter(each => equalLabel(each.label, label)) ?? []
  if (exact.length > 1) msg.fail(msg.ambiguousItem(entry, label, exact.map(each => each.label)))
  return exact[0]
}

async function popupOpen(ctx: Dispatch, entry: Entry, action: string, args: unknown[], open: boolean,
  { cleanup = false, verificationReopen = false } = {}) {
  const status = await ctx.run(entry, action, args, fresh => {
    const { anchor, popup } = fresh.found
    const input = inputOf(fresh.found)
    // Opens with the anchor: a click on the trigger or ArrowDown on the input. Never through a button whose tie is unproven.
    const target = open ? anchor : input ?? popup ?? anchor
    const candidate = input?.previousElementSibling?.matches(dismissSelector) ? input.previousElementSibling
      : popup?.parentElement?.querySelector(dismissSelector)
    const dismiss = !open && candidate instanceof HTMLElement && candidate.style.clipPath === "inset(50%)" &&
      candidate.style.width === "1px" ? candidate : undefined
    const clicked = dismiss ?? (open && target === anchor && !anchor.matches(inputSelector) ? anchor : undefined)
    if (fresh.state.open !== open && clicked?.closest("a[href]")) msg.fail(msg.unavailable(fresh.ref))
    return {
      target, satisfied: fresh.state.open === open, verificationReopen,
      combobox: open && (action === "setValue" || action === "clear")
        ? modes.get(anchor) === "multiple" ? "multiple" : "prepare" : undefined,
      affected: dismiss ? [dismiss] : [],
      run(el) {
        if (dismiss) click(dismiss)
        else if (!open) escape(el)
        else if (el.matches(inputSelector)) {
          el.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }))
        } else click(el)
      },
    }
  }, { mode: cleanup ? "cleanup" : "explicit" })
  const holds = () => {
    const current = ctx.live(entry)
    return current?.state.open === open && (!open || !!current.found.popup)
  }
  if (status === "done" || (open && status === "satisfied" && !holds())) {
    const fail = () => {
      if (!holds()) msg.fail(msg.noTake(entry, action, !open))
    }
    await until(holds, { pairs: 60, watchFirstPair: open })
    fail()
    if (action === "setOpen") ctx.postcondition = fail
  }
}

async function closeOpened(ctx: Dispatch, entry: Entry, action: string, args: unknown[]) {
  if (!entry.state.open && live(ctx, entry).state.open) await popupOpen(ctx, entry, action, args, false, { cleanup: true })
}

async function setOpen(ctx: Dispatch, entry: Entry, action: string, args: unknown[]) {
  const open = args[0]
  if (typeof open !== "boolean") return msg.fail(msg.boolType(entry, action, open))
  await withCleanup(ctx, entry, action, args, () => popupOpen(ctx, entry, action, args, open))
}

async function typeQuery(ctx: Dispatch, entry: Entry, action: string, args: unknown[], value: string, displacing = false) {
  // A confirmed selection that typing filters away keeps the mark node seen first; losing that node fails closed.
  const seen = new Map<HTMLElement, { node: Element; confirm: string }>()
  const replacing = (current: Entry) => displacing ? current.rawItems
    ?.filter(each => each.selected && !equalLabel(each.label, value)).map(each => each.el) ?? [] : []
  const record = (current: Entry) => {
    for (const el of replacing(current)) {
      const node = current.reader.marks.marked(el, "data-agent-confirm")
      if (node && !seen.has(el)) seen.set(el, { node, confirm: current.reader.marks.confirm([el])! })
    }
  }
  record(entry)
  return ctx.run(entry, action, args, fresh => {
    const displaced = replacing(fresh)
    for (const [el, { node, confirm }] of seen) {
      if (!displaced.includes(el) || fresh.reader.marks.marked(el, "data-agent-confirm") !== node) {
        msg.fail(msg.needsPerson({ ref: fresh.ref, component: fresh.found.kind, action, args, confirm }, "make this change"))
      }
    }
    record(fresh)
    const input = inputOf(fresh.found)
    if (!input) return
    return {
      target: input, displaced, combobox: modes.get(fresh.found.anchor) === "multiple" ? "multiple" : "prepare",
      run() {
        const before = ctx.comboboxQuery?.input === input ? ctx.comboboxQuery.before : input.value
        ctx.comboboxQuery = { input, before, typed: value }
        type(input, value)
      },
    }
  })
}

async function clickOption(ctx: Dispatch, entry: Entry, action: string, args: unknown[], label: string, selected: boolean) {
  await ctx.run(entry, action, args, fresh => {
    const choice = optionOf(fresh, label) ?? msg.fail(msg.noItem(fresh, label))
    const { el } = choice
    if (el.closest("a[href]")) msg.fail(msg.unavailable(fresh.ref))
    const multi = modes.get(fresh.found.anchor) === "multiple"
    if (multi && !el.matches('[aria-selected="true"],[aria-selected="false"]')) return
    const requested = [args[0]].flat().some(arg => equalLabel(arg, choice.label))
    return {
      target: el, chosen: [el], combobox: multi ? "multiple" : requested ? "choose" : undefined,
      displaced: multi ? (selected ? [] : [el]) : fresh.rawItems?.filter(each => each.selected && each.el !== el).map(each => each.el),
      satisfied: el.hasAttribute("aria-selected") && choice.selected === selected,
      disabledMessage: msg.itemDisabled(fresh, choice.label),
      run(target) {
        selecting.add(ctx)
        click(target)
      },
    }
  })
}

async function setSingle(ctx: Dispatch, entry: Entry, action: string, args: unknown[], value: string) {
  const start = live(ctx, entry)
  const { anchor } = start.found
  const popupLayout = inPopup(start.found)
  const committed = comboboxValue(start.found)!
  const prior = verified.get(anchor)
  // Base UI offers no way to clear a single selection from a popup-mounted input (§5).
  if (popupLayout && !value && committed) msg.fail(msg.unsupported(start, action, ["setValue", "setOpen"]))
  // Already satisfied by Base UI's empty companion, or by an outside input showing the request that the companion holds
  // as free text or from this bridge's verified write. A popup display can be anything, so its choice is read in the list.
  if (popupLayout ? !value : !entry.state.open && equalLabel(start.state.value, value) &&
    (value ? committed === value || (prior?.committed === committed && equalLabel(prior.label, value)) : !committed)) {
    ctx.writtenValue = { key: "combobox", expected: start.state.value, committed }
    return closeOpened(ctx, entry, action, args)
  }
  if (popupLayout) {
    if (!start.state.open) await popupOpen(ctx, entry, action, args, true)
    if (!optionOf(live(ctx, entry), value)) await typeQuery(ctx, live(ctx, entry), action, args, value, true)
  } else if (!start.state.open && equalLabel(start.state.value, value) && value) {
    await popupOpen(ctx, entry, action, args, true)
  } else await typeQuery(ctx, start, action, args, value, true)
  if (value) await until(() => !!optionOf(live(ctx, entry), value), { pairs: 60, watchFirstPair: true })
  const current = live(ctx, entry)
  const choice = value ? optionOf(current, value) : undefined
  // Autocomplete keeps free text as its form value; a Combobox needs an option.
  if (value && !choice && (comboboxValue(current.found) !== value || inputOf(current.found)?.value !== value || committed === value)) {
    msg.fail(msg.noItem(current, value))
  }
  if (choice) await clickOption(ctx, entry, action, args, value, true)
  if (live(ctx, entry).state.open) await popupOpen(ctx, entry, action, args, false, { cleanup: !entry.state.open })
  await ctx.settleBeforeVerification()
  const want = choice?.label ?? value
  const stored = () => comboboxValue(live(ctx, entry).found) ?? ""
  let form = stored()
  if (popupLayout) {
    // The popup input is only a search: the companion must change, then the reopened list shows the option selected.
    if (choice && !choice.selected) {
      if (!await until(() => stored() !== committed)) msg.fail(unchanged(live(ctx, entry), action))
      try {
        await popupOpen(ctx, entry, action, args, true, { verificationReopen: true })
        const read = () => optionOf(live(ctx, entry), value)?.selected
        await ctx.verify(live(ctx, entry), action, { before: false, want: true, read })
        form = stored()
      } finally {
        if (ctx.live(entry)?.state.open) await popupOpen(ctx, entry, action, args, false, { cleanup: true })
      }
    } else if (stored() !== committed) msg.fail(changedAgain(live(ctx, entry), action))
  } else {
    // Base UI shows the selected option's label in an outside input once the companion holds its value.
    const matches = () => {
      const now = ctx.live(entry)
      if (!now || now.state.open || !equalLabel(now.state.value, want)) return false
      const held = comboboxValue(now.found)
      return choice?.el.hasAttribute("aria-selected") ? held !== committed || choice.selected : equalLabel(held, want)
    }
    ctx.postcondition = await ctx.verify(current, action, {
      before: start.state.value, want, read: () => ctx.live(entry)?.state.value, matches,
    })
    form = stored()
  }
  const after = live(ctx, entry)
  const check = ctx.postcondition
  ctx.postcondition = async () => {
    await check?.()
    const now = live(ctx, entry)
    if (comboboxValue(now.found) !== form) msg.fail(msg.noTake(now, action, now.state.value))
    if (!popupLayout) verified.set(anchor, { label: now.state.value, committed: form })
  }
  ctx.writtenValue = { key: "combobox", expected: after.state.value, committed: form }
}

async function setChips(ctx: Dispatch, entry: Entry, action: string, args: unknown[], labels: string[], replace: boolean) {
  const current = live(ctx, entry)
  if (!Array.isArray(current.state.value)) msg.fail(unreadable(current, action))
  let expected = current.state.value as string[]
  if (replace ? sameSelection(expected, labels) : labels.every(label => expected.some(value => equalLabel(value, label)))) {
    ctx.writtenValue = { key: "value", expected }
    return
  }
  const read = () => ctx.live(entry)?.state.value
  const verify = async (changed: string[]) => {
    const previous = expected
    expected = changed
    ctx.postcondition = await ctx.verify(entry, action, { before: previous, want: changed, read, matches: now => sameSelection(now, changed) })
  }
  for (const label of replace ? without(expected, labels) : []) {
    await ctx.run(entry, action, args, fresh => {
      if (!sameSelection(fresh.state.value, expected)) msg.fail(msg.wrongTake(fresh, action, fresh.state.value, expected))
      const chip = chipsOf(fresh.found)?.find(each => equalLabel(chipLabel(each, fresh.reader), label))
      const target = chip?.querySelector<HTMLElement>(chipButton)
      if (!target) return
      if (target.closest("a[href]")) msg.fail(msg.unavailable(fresh.ref))
      return { target, chosen: [target], displaced: [chip!], combobox: "multiple", run(el) {
        selecting.add(ctx)
        click(el)
      } }
    })
    await verify(without(expected, [label]))
  }
  for (const label of replace ? without(labels, expected) : labels.filter(label => !expected.some(value => equalLabel(value, label)))) {
    await typeQuery(ctx, entry, action, args, label)
    await until(() => !!optionOf(live(ctx, entry), label), { pairs: 60, watchFirstPair: true })
    const choice = optionOf(live(ctx, entry), label) ?? msg.fail(msg.noItem(live(ctx, entry), label))
    await clickOption(ctx, entry, action, args, label, true)
    await verify([...expected, choice.label])
  }
  await closeOpened(ctx, entry, action, args)
  ctx.writtenValue = { key: "value", expected: live(ctx, entry).state.value }
}

async function setChipless(ctx: Dispatch, entry: Entry, action: string, args: unknown[], label?: string) {
  const start = live(ctx, entry)
  const { anchor } = start.found
  // Satisfied without opening only by an empty selection; an addition is read in the open list.
  if (!label && emptyNow(start.found)) {
    ctx.writtenValue = { key: "combobox", expected: start.state.value, committed: comboboxValue(start.found)! }
    return closeOpened(ctx, entry, action, args)
  }
  if (!label && !markerOf(start.found) && !named.has(anchor)) msg.fail(msg.onlyItem(start, action))
  if (!start.state.open || !start.found.popup) await popupOpen(ctx, entry, action, args, true)
  if (label) await until(() => !!optionOf(live(ctx, entry), label), { pairs: 60, watchFirstPair: true })
  const current = live(ctx, entry)
  const before = visibleSelection(current.found, current.reader)
  // A limit can hide a selected value that the hidden inputs still hold.
  const hidden = held(current.found).length
  if (!before || (hidden && hidden !== before.length)) msg.fail(unlisted(current, action))
  const read = () => {
    const now = ctx.live(entry)
    return now && visibleSelection(now.found, now.reader)
  }
  let expected = before
  if (label) {
    const choice = optionOf(current, label) ?? msg.fail(msg.noItem(current, label))
    if (!choice.selected) {
      await clickOption(ctx, entry, action, args, label, true)
      expected = [...before, choice.label]
      ctx.postcondition = await ctx.verify(entry, action, { before, want: expected, read, matches: now => sameSelection(now, expected) })
    } else if (!hidden) return closeOpened(ctx, entry, action, args)
  } else {
    for (const selected of before) {
      const previous = expected
      await clickOption(ctx, entry, action, args, selected, false)
      expected = without(previous, [selected])
      ctx.postcondition = await ctx.verify(entry, action, { before: previous, want: expected, read, matches: now => sameSelection(now, expected) })
    }
    const empty = () => {
      const now = ctx.live(entry)
      if (!now || !emptyNow(now.found)) msg.fail(unreadable(now ?? entry, action))
    }
    await until(() => !!ctx.live(entry) && emptyNow(live(ctx, entry).found))
    empty()
    ctx.postcondition = empty
  }
  const after = live(ctx, entry)
  // Hidden inputs after an addition, or the empty-selection evidence after a clear, keep the result checkable once the list closes.
  if (label ? held(after.found).length : named.has(anchor) || markerOf(after.found)) {
    const form = comboboxValue(after.found)!
    // The open-list check of an addition cannot run once the list closes; the empty check of a clear can.
    const check = label ? undefined : ctx.postcondition
    ctx.postcondition = async () => {
      await check?.()
      const now = live(ctx, entry)
      if (comboboxValue(now.found) !== form) msg.fail(changedAgain(now, action))
    }
    await closeOpened(ctx, entry, action, args)
    ctx.writtenValue = { key: "combobox", expected: live(ctx, entry).state.value, committed: form }
    return
  }
  ctx.writtenValue = { key: "value", expected: after.state.value }
  return stillOpen
}

async function setValue(ctx: Dispatch, entry: Entry, action: string, args: unknown[]) {
  const arg = action === "clear" ? "" : args[0]
  const labels = Array.isArray(arg) ? arg.filter((label): label is string => typeof label === "string" && !!label.trim()) : undefined
  if (Array.isArray(arg) ? labels!.length !== arg.length : typeof arg !== "string") return msg.fail(msg.textType(entry, arg))
  return withCleanup(ctx, entry, action, args, async () => {
    const { anchor } = entry.found
    // Single or multiple is read from the open list when nothing else shows it.
    if (!modes.has(anchor)) {
      await popupOpen(ctx, entry, action, args, true)
      await until(() => modes.has(anchor))
    }
    const current = live(ctx, entry)
    const mode = modes.get(anchor) ?? msg.fail(msg.unavailable(current.ref))
    if (mode === "single") {
      if (labels) msg.fail(msg.onlyItem(current, action))
      return setSingle(ctx, entry, action, args, arg as string)
    }
    const wanted = labels ?? (arg ? [arg as string] : [])
    const unique = wanted.filter((label, index) => !wanted.slice(0, index).some(other => equalLabel(label, other)))
    if (chipsOf(current.found)) return setChips(ctx, entry, action, args, unique, !!labels || !arg)
    if (unique.length > 1 || (labels && unique.length)) msg.fail(msg.onlyItem(current, action))
    return setChipless(ctx, entry, action, args, unique[0])
  })
}

async function withCleanup(ctx: Dispatch, entry: Entry, action: string, args: unknown[], run: () => Promise<string | void>) {
  const committed = comboboxValue(entry.found)
  const search = inputOf(entry.found)?.value ?? ""
  const clean = async (error: unknown) => {
    const current = ctx.live(entry)
    if (ctx.dispatched && !entry.state.open && current?.state.open) {
      // Keep the original error if the page also refuses to close its popup.
      await popupOpen(ctx, entry, action, args, false, { cleanup: true }).catch(() => undefined)
      await ctx.settling.quiet(2)
    }
    const query = ctx.comboboxQuery
    if (query && query.typed !== query.before) {
      await ctx.run(entry, action, args, fresh => {
        if (inputOf(fresh.found) !== query.input || query.input.value !== query.typed) return
        // Clearing an outside single-select input also clears the committed option.
        if (!query.before && fresh.found.anchor === query.input && modes.get(query.input) !== "multiple" && comboboxValue(fresh.found)) return
        return { target: query.input, run: () => type(query.input, query.before) }
      }, { mode: "cleanup" })
      await ctx.settling.quiet(2)
    }
    // A replaced input still shows what is left in it.
    const after = ctx.live(entry, { followRemount: true })
    const shown = (value: unknown) => JSON.stringify(entry.secret || current?.secret || after?.secret ? "[redacted]" : value)
    const notes: string[] = []
    if (after && after.state.open !== entry.state.open) notes.push(after.state.open ? " The popup is still open." : " The popup is now closed.")
    const value = after?.state.value
    const form = after && comboboxValue(after.found)
    if (Array.isArray(value) && !same(entry.state.value, value)) notes.push(` Selection now: ${shown(value)}.`)
    else if (after && form !== undefined && form !== committed) {
      notes.push(` Selection now: ${shown(modes.get(after.found.anchor) === "multiple" ? held(after.found) : form)}.`)
    }
    if (value === undefined && selecting.has(ctx) && modes.get(entry.found.anchor) === "multiple") notes.push(" The selection could not be read.")
    const text = after && inputOf(after.found)?.value
    if (text !== undefined && text !== search && query) notes.push(` Search text now: ${shown(text)}.`)
    if (notes.length) msg.fail(msg.messageOf(error) + notes.join(""))
    throw error
  }
  let result: string | void
  try {
    result = await run()
  } catch (error) {
    return clean(error)
  }
  const check = ctx.postcondition
  if (check) ctx.postcondition = async () => {
    try {
      await check()
    } catch (error) {
      await clean(error)
    }
  }
  return result
}

export const combobox: Driver = {
  selector: `${triggerSelector},${inputSelector}`,
  group(el) {
    const root = rootOf(el)
    if (!root) return
    const outside = el.matches(inputSelector)
    const popup = linked(el)
    const open = popup?.matches(outside ? "[role=listbox]" : "[role=dialog]") && shown(popup, { seen: true }) ? popup : undefined
    const found: Found = { ...single("combobox", el), named: !outside && open ? open : el, popup: open, trigger: el }
    const input = inputOf(found)
    const list = listOf(found)
    const group = outside ? own(el, "[role=group]") : undefined
    const triggers = group ? elements(group, "button[aria-haspopup=listbox]:not([role])") : []
    // Combobox.Chips is a toolbar once it holds a chip; shadcn marks it with data-slot. Base UI keeps the node when emptied.
    const previous = chipContainers.get(el)
    const container = outside ? own(el, chipsSelector) ??
      (previous?.contains(el) && root.node.contains(previous) ? previous : undefined) : undefined
    if (container) chipContainers.set(el, container)
    else chipContainers.delete(el)
    const hidden = hiddenValues(root.field)
    if (hidden.length) named.add(el)
    // The list says which, a named or filled companion says single (a multiple Root's has neither), then chips or hidden inputs.
    if (list) modes.set(el, aria(list, "aria-multiselectable") ? "multiple" : "single")
    else if (root.field.name || root.field.value) modes.set(el, "single")
    else if (container || hidden.length) modes.set(el, "multiple")
    const chips = chipsOf(found) ?? []
    const parts = [el, ...triggers, ...open ? [open] : [], ...input && input !== el ? [input] : [],
      ...list && list !== open ? [list] : [], root.field, ...chips.flatMap(chip => [chip, ...elements(chip, chipButton)])]
    return { ...found, parts, privateParts: privateOf(el, root, list) }
  },
  read(found, reader) {
    const input = inputOf(found)
    const { anchor } = found
    const mode = modes.get(anchor)
    const chips = chipsOf(found)
    let value: string | string[] | undefined
    if (mode === "single") value = input?.value
    // Chips that read empty while the form or the marker shows a selection were not all recognised.
    else if (chips) value = chips.length || (!held(found).length && markerOf(found)?.hasAttribute("data-placeholder") !== false)
      ? chips.map(chip => chipLabel(chip, reader)) : undefined
    else if (mode === "multiple") {
      // A list showing nothing selected does not prove an empty selection; only the marker or hidden inputs do.
      const visible = visibleSelection(found, reader)
      value = emptyNow(found) ? [] : visible?.length ? visible : undefined
    }
    return { value, open: expanded(anchor), required: required(input ?? anchor), placeholder: input?.placeholder || undefined }
  },
  items(found, reader) {
    const list = listOf(found)
    if (!list || !shown(list, { seen: true })) return
    return elements(list, "[role=option]").map((el): Item => {
      const label = optionLabel(el, reader)
      return { label, value: label, el, selected: aria(el, "aria-selected"), disabled: disabled(el) }
    })
  },
  gates: found => {
    const input = inputOf(found)
    const form = rootOf(found.anchor)?.field
    return [found.anchor, ...input && input !== found.anchor ? [input] : [], ...form ? [form] : []]
  },
  // clear is listed only where it can be carried out: an outside input that is single or not yet known, chips, or
  // empty-selection evidence. A popup single can never be cleared, so an unknown popup does not list it either.
  restrictActions(found) {
    const { anchor } = found
    if (modes.get(anchor) === "multiple" ? !chipContainers.has(anchor) && !markerOf(found) && !named.has(anchor) : inPopup(found)) {
      return ["setValue", "setOpen"]
    }
  },
  actions: { setValue, setOpen, clear: setValue },
}

// For a secret Combobox: everything in the Root's own markup that can carry selection text, except the field's label.
function privateOf(anchor: HTMLElement, { node, field }: { node: HTMLElement; field: HTMLElement }, list?: HTMLElement) {
  const labels: Element[] = [...labelsOf(anchor), ...byLinks(anchor, "aria-labelledby")]
  const parts: HTMLElement[] = list ? [list] : []
  const chips = (el: Element) => el.matches(chipsSelector) ? [el as HTMLElement] : elements(el, chipsSelector)
  const consider = (el: Element) => {
    if (!(el instanceof HTMLElement)) return
    // A label keeps its own words; only what holds the input or chips in it is read further.
    if (labels.includes(el)) {
      for (const child of el.children) {
        if (child.contains(anchor)) consider(child)
        else parts.push(...chips(child))
      }
    } else if (el === anchor || el.contains(anchor) || labels.some(label => el.contains(label))) [...el.children].forEach(consider)
    else parts.push(el)
  }
  // Chips can come before the input; an input or another combobox marks where the Root's markup starts at the latest.
  for (let prev = node.previousElementSibling; prev && !prev.matches("input,[role=combobox]") && !prev.querySelector("[role=combobox]");
    prev = prev.previousElementSibling) parts.push(...chips(prev))
  consider(node)
  for (let next = node.nextElementSibling; next && next !== field; next = next.nextElementSibling) consider(next)
  return parts
}
