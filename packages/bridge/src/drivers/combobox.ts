import { aria, click, companion, elements, escape, linked, setNativeValue, shown, until } from "../dom"
import type { Dispatch } from "../dispatch"
import * as msg from "../messages"
import type { Entry } from "../scan"
import { fold, same } from "../text"
import { expanded, item, required, single } from "./driver"
import type { Driver, Found } from "./driver"
import type { Reader } from "../dom"

const inputSelector = "input[role=combobox][aria-haspopup=listbox]"
const triggerSelector = ":is(button,a[href])[role=combobox][aria-haspopup=dialog]"
const dismiss = 'span[role=button][aria-label=Dismiss]'
const chipButton = ':is(button,[role=button])[tabindex="-1"]'
const toolbars = new WeakMap<HTMLElement, HTMLElement>()
const multiple = new WeakSet<HTMLElement>()
const selected = new WeakMap<HTMLElement, { label: unknown; committed: string }>()
const inputOf = ({ anchor, popup }: Found) =>
  (anchor.matches(inputSelector) ? anchor : popup?.querySelector(inputSelector)) as HTMLInputElement | undefined
const listOf = (found: Found) => {
  const input = inputOf(found)
  const list = input && linked(input)
  if (list?.matches("[role=listbox]")) return list
}
const chipElements = (toolbar: HTMLElement) =>
  elements(toolbar, ':scope > [tabindex="-1"]:not(input,button,[role=button])')
const chipsOf = ({ anchor }: Found) => {
  const toolbar = toolbars.get(anchor)
  return toolbar ? chipElements(toolbar) : []
}

const emptySelection = ({ anchor }: Found) =>
  (anchor.matches(inputSelector) ? anchor.closest("[role=group]") ?? anchor : anchor).hasAttribute("data-placeholder")
const bareMultiple = (anchor: HTMLElement) =>
  multiple.has(anchor) && anchor.matches(inputSelector) && !toolbars.has(anchor) && !anchor.closest("[role=group]")

function chipLabel(chip: HTMLElement, reader: Reader) {
  return reader.textOf(chip, { own: true, readPrivatePart: true, skip: new Set(elements(chip, chipButton)) })
}

function selectedLabels(list: HTMLElement, reader: Reader) {
  const { marks } = reader
  const options = elements(list, '[role=option][aria-selected=true]')
  if (!options.length || options.some(el => marks.hidden(el) || (marks.privateText(el) && !marks.privateText(list)))) return
  return options.map(el => reader.nameOf(el))
}

function formInput(input: HTMLElement) {
  for (let node: HTMLElement | null = input; node; node = node.parentElement) {
    let sibling: Element = node
    while (sibling.nextElementSibling?.matches("[data-base-ui-focus-guard],span[aria-owns]")) sibling = sibling.nextElementSibling
    const field = companion(sibling, "text")
    if (field?.tabIndex === -1) return field
  }
}

export const comboboxValue = (found: Found) => formInput(found.anchor)?.value

function type(input: HTMLElement, value: string) {
  setNativeValue(input, value, new InputEvent("input", {
    bubbles: true, inputType: value ? "insertText" : "deleteContentBackward", data: value || null,
  }))
}

const equalLabel = (label: unknown, asked: string) => typeof label === "string" && fold(label) === fold(asked)
const sameLabels = (now: unknown, labels: string[]) =>
  Array.isArray(now) && now.length === labels.length && labels.every(label => now.some(value => equalLabel(value, label)))

async function popupOpen(ctx: Dispatch, entry: Entry, action: string, args: unknown[], open: boolean, cleanup = false, verificationReopen = false) {
  const status = await ctx.run(entry, action, args, fresh => {
    const input = inputOf(fresh.found)
    const multi = multiple.has(fresh.found.anchor)
    const target = open ? fresh.found.trigger! : input ?? fresh.found.popup ?? fresh.found.anchor
    if (open && !fresh.state.open && target !== input && target.closest("a[href]")) msg.fail(msg.unavailable(fresh.ref))
    const candidate = input?.previousElementSibling?.matches(dismiss) ? input.previousElementSibling
      : fresh.found.popup?.parentElement?.querySelector(dismiss)
    const internal = !open && candidate instanceof HTMLElement && candidate.style.clipPath === "inset(50%)" &&
      candidate.style.width === "1px" ? candidate : undefined
    return {
      target, satisfied: fresh.state.open === open, verificationReopen,
      combobox: !open ? undefined : multi && (action === "setValue" || action === "clear") ? "multiple"
        : action === "setValue" || action === "clear" ? "prepare" : undefined,
      affected: internal ? [internal] : [],
      run(el) {
        if (open && el === input) {
          el.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }))
        } else if (open) click(el)
        else if (internal) click(internal)
        else escape(el)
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

async function setOpen(ctx: Dispatch, entry: Entry, action: string, args: unknown[]) {
  const open = args[0]
  if (typeof open !== "boolean") return msg.fail(msg.boolType(entry, action, open))
  await withCleanup(ctx, entry, action, args, () => popupOpen(ctx, entry, action, args, open))
}

function optionOf(entry: Entry, label: string) {
  const exact = entry.items?.filter(each => equalLabel(each.label, label)) ?? []
  if (exact.length > 1) msg.fail(msg.ambiguousItem(entry, label, exact.map(each => each.label)))
  return exact[0]
}

function live(ctx: Dispatch, entry: Entry) {
  return ctx.live(entry) ?? msg.fail(msg.unavailable(entry.ref))
}

async function typeQuery(ctx: Dispatch, entry: Entry, action: string, args: unknown[], value: string, preserveSelection = false) {
  const replacing = (current: Entry) => current.rawItems
    ?.filter(each => each.selected && !equalLabel(each.label, value)).map(each => each.el) ?? []
  const marked = new Map<HTMLElement, string>()
  if (preserveSelection) {
    for (const el of replacing(entry)) {
      const confirm = entry.reader.marks.confirm([el])
      if (confirm) marked.set(el, confirm)
    }
  }
  return ctx.run(entry, action, args, fresh => {
    const displaced = preserveSelection ? replacing(fresh) : []
    for (const [el, confirm] of marked) {
      if (!displaced.includes(el) || !fresh.reader.marks.confirm([el])) {
        msg.fail(msg.needsPerson({ ref: fresh.ref, component: fresh.found.kind, action, args, confirm }, "make this change"))
      }
    }
    for (const el of displaced) {
      const confirm = fresh.reader.marks.confirm([el])
      if (confirm) marked.set(el, confirm)
    }
    const input = inputOf(fresh.found)
    if (!input) return
    return {
      target: input, displaced, combobox: multiple.has(fresh.found.anchor) ? "multiple" : "prepare",
      run() {
        const before = ctx.comboboxQuery?.input === input ? ctx.comboboxQuery.before : input.value
        ctx.comboboxQuery = { input, before, typed: value }
        type(input, value)
      },
    }
  })
}

async function clickOption(ctx: Dispatch, entry: Entry, action: string, args: unknown[], label: string, selected: boolean) {
  let target: HTMLElement | undefined
  await ctx.run(entry, action, args, fresh => {
    const choice = optionOf(fresh, label) ?? msg.fail(msg.noItem(fresh, label))
    const { el } = choice
    if (el.closest("a[href]")) msg.fail(msg.unavailable(fresh.ref))
    const named = [args[0]].flat().some(arg => equalLabel(arg, choice.label))
    const multi = multiple.has(fresh.found.anchor)
    if (multi && !el.matches('[aria-selected="true"],[aria-selected="false"]')) return
    const displaced = multi ? (selected ? [] : [el])
      : fresh.rawItems?.filter(each => each.selected && each.el !== el).map(each => each.el)
    target = el
    return {
      target: el, chosen: [el], displaced, combobox: multi ? "multiple" : named ? "choose" : undefined,
      satisfied: el.hasAttribute("aria-selected") && choice.selected === selected,
      disabledMessage: msg.itemDisabled(fresh, choice.label), run: click,
    }
  })
  return target
}

async function setSingle(ctx: Dispatch, entry: Entry, action: string, args: unknown[], value: string) {
  const starting = live(ctx, entry)
  const form = formInput(starting.found.anchor)!
  const committed = form.value
  const inPopup = entry.found.anchor.matches(triggerSelector)
  const before = inPopup ? committed : entry.state.value
  const prior = selected.get(entry.found.anchor)
  const alreadySelected = equalLabel(committed, value) || (prior?.committed === committed && equalLabel(prior.label, value))
  if (!starting.state.open && equalLabel(before, value) && alreadySelected) {
    ctx.writtenValue = { key: "combobox", expected: before, committed }
    return
  }
  if (!starting.state.open && before === value) await popupOpen(ctx, entry, action, args, true)
  else if (!inPopup || (value && !optionOf(starting, value))) await typeQuery(ctx, starting, action, args, value, true)
  if (value) {
    await until(() => !!optionOf(live(ctx, entry), value), { pairs: 60, watchFirstPair: true })
  }
  const current = live(ctx, entry)
  if (multiple.has(current.found.anchor)) {
    await setMultiple(ctx, entry, action, args, [value], false)
    return
  }
  const choice = value ? optionOf(current, value) : undefined
  if (value && !choice && (form.value !== value || inputOf(current.found)?.value !== value || committed === value && before !== value)) {
    msg.fail(msg.noItem(current, value))
  }
  if (choice) await clickOption(ctx, entry, action, args, value, true)
  if (live(ctx, entry).state.open) await popupOpen(ctx, entry, action, args, false, !entry.state.open)
  await ctx.settleBeforeVerification()
  const fresh = live(ctx, entry)
  const want = choice?.label ?? value
  let verified: string | undefined
  if (inPopup && choice) {
    const stored = comboboxValue(fresh.found)
    if (choice.selected && stored === committed) verified = stored
    else if (stored !== undefined && stored !== committed && !equalLabel(stored, want)) {
      // The popup input is only a query. Reopen to check a selection saved under an opaque ID.
      try {
        await popupOpen(ctx, entry, action, args, true, false, true)
        const read = () => optionOf(live(ctx, entry), value)?.selected
        await ctx.verify(fresh, action, { before: false, want: true, read })
        verified = comboboxValue(live(ctx, entry).found)
      } finally {
        if (ctx.live(entry)?.state.open) await popupOpen(ctx, entry, action, args, false, true).catch(() => undefined)
      }
    }
  }
  const matches = (now: unknown) => {
    const current = ctx.live(entry)
    if (!current || current.state.open) return false
    const stored = formInput(current.found.anchor)?.value
    if (inPopup) return verified === undefined ? equalLabel(stored, want) : stored === verified
    if (!equalLabel(now, want)) return false
    if (choice?.el.hasAttribute("aria-selected")) return stored !== undefined && (stored !== committed || choice.selected)
    return stored !== undefined && equalLabel(stored, want)
  }
  const read = () => {
    const current = ctx.live(entry)
    return current && (inPopup ? comboboxValue(current.found) : current.state.value)
  }
  const check = await ctx.verify(fresh, action, { before, want, read, matches })
  const after = live(ctx, entry)
  const stored = comboboxValue(after.found)!
  ctx.postcondition = () => {
    check()
    const current = live(ctx, entry)
    if (comboboxValue(current.found) !== stored) msg.fail(msg.noTake(current, action, current.state.value))
    selected.set(current.found.anchor, { label: current.state.value, committed: stored })
  }
  ctx.writtenValue = { key: "combobox", expected: after.state.value, committed: stored }
}

async function setMultiple(ctx: Dispatch, entry: Entry, action: string, args: unknown[], labels: string[], replace: boolean) {
  let current = live(ctx, entry)
  const { anchor } = current.found
  const usesChips = toolbars.has(anchor)
  if (!usesChips && replace && (labels.length || bareMultiple(anchor))) msg.fail(msg.onlyItem(current, action))
  if (Array.isArray(current.state.value) && (replace ? sameLabels(current.state.value, labels)
    : labels.every(label => (current.state.value as string[]).some(value => equalLabel(value, label))))) {
    ctx.writtenValue = { key: "value", expected: current.state.value }
    return
  }
  if (!usesChips) {
    if (!current.found.popup) {
      await popupOpen(ctx, entry, action, args, true)
      current = live(ctx, entry)
    }
    if (!replace) {
      const [label] = labels
      await until(() => !!optionOf(live(ctx, entry), label), { pairs: 60, watchFirstPair: true })
      const before = current.state.value
      const choice = optionOf(live(ctx, entry), label)
      const target = await clickOption(ctx, entry, action, args, label, true)
      if (Array.isArray(before) && before.every(value => typeof value === "string")) {
        const want = before.some(value => equalLabel(value, label)) ? before : [...before, choice?.label ?? label]
        ctx.postcondition = await ctx.verify(entry, action, {
          before, want, read: () => ctx.live(entry)?.state.value, matches: now => sameLabels(now, want),
        })
      } else {
        const read = () => {
          const fresh = live(ctx, entry)
          // A filtered outside input closes on selection, leaving the clicked item's last ARIA state.
          return (fresh.state.open ? optionOf(fresh, label)?.el : target)?.getAttribute("aria-selected")
        }
        ctx.postcondition = await ctx.verify(entry, action, { before: "false", want: "true", read })
      }
      const value = live(ctx, entry).state.value
      if (Array.isArray(value)) ctx.writtenValue = { key: "value", expected: value }
      return
    }
  }
  const before = current.state.value
  if (!Array.isArray(before)) msg.fail(msg.unavailable(current.ref))
  let expected = before as string[]
  const read = () => ctx.live(entry)?.state.value
  const verify = async (changed: string[]) => {
    const previous = expected
    expected = changed
    const matches = (now: unknown) => sameLabels(now, changed)
    ctx.postcondition = await ctx.verify(entry, action, { before: previous, want: changed, read, matches })
  }
  for (const label of replace ? expected.filter(value => !labels.some(label => equalLabel(value, label))) : []) {
    if (usesChips) {
      await ctx.run(entry, action, args, fresh => {
        if (!sameLabels(fresh.state.value, expected)) msg.fail(msg.wrongTake(fresh, action, fresh.state.value, expected))
        const chips = chipsOf(fresh.found).filter(chip => equalLabel(chipLabel(chip, fresh.reader), label))
        const target = chips.length === 1 && chips[0].querySelector<HTMLElement>(chipButton)
        if (!target) return
        if (target.closest("a[href]")) msg.fail(msg.unavailable(fresh.ref))
        return { target, chosen: [target], displaced: chips, combobox: "multiple", run: click }
      })
    } else await clickOption(ctx, entry, action, args, label, false)
    await verify(expected.filter(value => !equalLabel(value, label)))
  }
  for (const label of labels.filter(label => !expected.some(value => equalLabel(value, label)))) {
    await typeQuery(ctx, entry, action, args, label)
    await until(() => !!optionOf(live(ctx, entry), label), { pairs: 60, watchFirstPair: true })
    const choice = optionOf(live(ctx, entry), label)
    if (!choice) msg.fail(msg.noItem(live(ctx, entry), label))
    await clickOption(ctx, entry, action, args, label, true)
    await verify([...expected, choice.label])
  }
  if (!usesChips && replace && !labels.length && !emptySelection(entry.found)) {
    msg.fail(msg.wrongTake(live(ctx, entry), action, read(), []))
  }
  if (usesChips && !entry.state.open && live(ctx, entry).state.open) await popupOpen(ctx, entry, action, args, false, true)
  const value = live(ctx, entry).state.value
  ctx.writtenValue = { key: "value", expected: value }
}

async function setValue(ctx: Dispatch, entry: Entry, action: string, args: unknown[]) {
  const arg = action === "clear" ? "" : args[0]
  const labels = Array.isArray(arg) ? arg.filter((label): label is string => typeof label === "string" && !!label.trim()) : undefined
  if (Array.isArray(arg) ? labels!.length !== arg.length : typeof arg !== "string") return msg.fail(msg.textType(entry, arg))
  await withCleanup(ctx, entry, action, args, async () => {
    if ((!entry.found.popup && entry.found.anchor.matches(triggerSelector)) ||
      (labels && !multiple.has(entry.found.anchor))) await popupOpen(ctx, entry, action, args, true)
    const current = live(ctx, entry)
    if (multiple.has(current.found.anchor)) {
      const wanted = labels ?? (arg ? [arg as string] : [])
      const unique = wanted.filter((label, index) => !wanted.slice(0, index).some(other => equalLabel(label, other)))
      await setMultiple(ctx, entry, action, args, unique, !!labels || !arg)
    } else if (labels) msg.fail(msg.onlyItem(current, action))
    else await setSingle(ctx, entry, action, args, arg as string)
  })
}

async function withCleanup(ctx: Dispatch, entry: Entry, action: string, args: unknown[], run: () => Promise<void>) {
  const clean = async (error: unknown) => {
    const current = ctx.live(entry)
    const opened = ctx.dispatched && !entry.state.open && current?.state.open
    if (opened) {
      // Keep the original error if the page also refuses to close its popup.
      await popupOpen(ctx, entry, action, args, false, true).catch(() => undefined)
      await ctx.settling.quiet(2)
    }
    const query = ctx.comboboxQuery
    if (query && query.typed !== query.before && query.input.value === query.typed) {
      await ctx.run(entry, action, args, fresh => {
        if (inputOf(fresh.found) !== query.input || query.input.value !== query.typed) return
        // Clearing an outside single-select input can also clear the committed option.
        if (!query.before && fresh.found.anchor === query.input && !multiple.has(query.input) && comboboxValue(fresh.found)) return
        return { target: query.input, run: () => type(query.input, query.before) }
      }, { mode: "cleanup" }).catch(() => undefined)
      await ctx.settling.quiet(2)
    }
    const after = ctx.live(entry)
    const value = after?.state.value ?? current?.state.value
    const popup = opened && after?.state.open ? " The popup is still open."
      : query && entry.state.open && after?.state.open === false ? " The popup is now closed." : ""
    const remaining = query && query.typed !== query.before && after && inputOf(after.found) === query.input &&
      query.input.value !== query.before
      ? ` Search text now: ${JSON.stringify(entry.secret || after.secret ? "[redacted]" : query.input.value)}.` : ""
    const partial = Array.isArray(value) && !same(entry.state.value, value)
      ? ` Selection now: ${JSON.stringify(entry.secret || current?.secret || after?.secret ? "[redacted]" : value)}.` : ""
    const unreadable = value === undefined && ctx.dispatched && multiple.has(entry.found.anchor) ? " The selection could not be read." : ""
    if (popup || partial || unreadable || remaining) msg.fail(msg.messageOf(error) + popup + partial + unreadable + remaining)
    throw error
  }
  try {
    await run()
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
}

export const combobox: Driver = {
  selector: `${triggerSelector},${inputSelector}`,
  group(el) {
    const outside = el.matches(inputSelector)
    const popup = linked(el)
    const open = popup?.matches(outside ? "[role=listbox]" : "[role=dialog]") && shown(popup, { seen: true }) ? popup : undefined
    const group = outside ? el.closest("[role=group]") : null
    const buttons = group && group.querySelectorAll(inputSelector).length === 1
      ? elements(group, '[aria-haspopup=listbox]:not([role])[tabindex="-1"][aria-expanded]') : []
    const button = buttons.length === 1 && (!linked(buttons[0]) || linked(buttons[0]) === popup) ? buttons[0] : undefined
    const found = { ...single("combobox", el), named: !outside && open ? open : el, popup: open, trigger: button ?? el }
    const list = listOf(found)
    const form = formInput(el)
    if (!form) return
    const previousToolbar = toolbars.get(el)
    const toolbar = outside ? el.closest<HTMLElement>("[role=toolbar],[data-slot=combobox-chips]") ?? previousToolbar : undefined
    if (toolbar?.contains(el) && toolbar.querySelectorAll(inputSelector).length === 1 &&
      (toolbar === previousToolbar || chipElements(toolbar).length > 0)) toolbars.set(el, toolbar)
    else toolbars.delete(el)
    if (toolbars.has(el) || list && aria(list, "aria-multiselectable")) multiple.add(el)
    const input = inputOf(found)
    const chips = chipsOf(found)
    const parts = [el, ...button ? [button] : [], ...open ? [open] : [], ...input && input !== el ? [input] : [],
      ...list && list !== open ? [list] : [], form,
      ...chips.flatMap(chip => [chip, ...elements(chip, chipButton)]),
    ]
    return { ...found, parts, privateParts: chips }
  },
  read(found, reader) {
    const input = inputOf(found)
    const { anchor } = found
    const list = listOf(found)
    const value = multiple.has(anchor) ? toolbars.has(anchor)
      ? chipsOf(found).map(chip => chipLabel(chip, reader))
      : emptySelection(found) ? [] : list && !input?.value ? selectedLabels(list, reader) : undefined
      : input?.value
    return { value, open: expanded(anchor), required: required(input ?? anchor), placeholder: input?.placeholder || undefined }
  },
  items(found, reader) {
    const list = listOf(found)
    if (list && shown(list, { seen: true })) return elements(list, "[role=option]").map(el => item(el, reader, aria(el, "aria-selected")))
  },
  gates: found => {
    const input = inputOf(found)
    const form = formInput(found.anchor)
    return [found.anchor, ...input && input !== found.anchor ? [input] : [], ...form ? [form] : []]
  },
  restrictActions: ({ anchor }) => bareMultiple(anchor) ? ["setValue", "setOpen"] : undefined,
  actions: { setValue, setOpen, clear: setValue },
}
