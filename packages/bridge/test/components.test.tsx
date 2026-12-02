import { Accordion } from "@base-ui/react/accordion"
import { Autocomplete } from "@base-ui/react/autocomplete"
import { Combobox } from "@base-ui/react/combobox"
import { NumberField } from "@base-ui/react/number-field"
import { Slider } from "@base-ui/react/slider"
import { createRef, useState } from "react"
import { flushSync } from "react-dom"
import { OTPField } from "@base-ui/react/otp-field"
import { expect, test, vi } from "vitest"
import { createAgent } from "../src"
import { escape, until, visible } from "../src/dom"
import { components, Notifications, Warning } from "./fixtures/components"
import { get, html, mount } from "./fixtures/dom"
import { Country, Modal } from "./fixtures/popups"
import type { AgentAction, AgentComponent } from "../src"

type Agent = ReturnType<typeof createAgent>
const act = (agent: Agent, ref: string, action: string, ...args: unknown[]) => agent.act({ steps: [{ ref, action, args }] })
const live = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)]
  .find(el => visible(el) && !el.closest("[data-ending-style]"))
const waitForPopup = async (selector: string) => {
  expect(await until(() => !!live(selector))).toBe(true)
  return get(document, selector)
}
const waitForClose = async (selector: string) => expect(await until(() => !live(selector))).toBe(true)
const btn = (label: string, ref = "c1"): AgentComponent => ({ ref, component: "button", label, actions: ["press"] })
const input = (label: string, value: string, ref = "c1"): AgentComponent => ({ ref, component: "input", label, value, actions: ["setValue", "clear"] })
const popupEntry = (component: string, label: string, open = false): AgentComponent => ({ ref: "c1", component, label, open, actions: ["press", "setOpen"] })
const item = (label: string, value = label) => ({ label, value })
const emptyQuery = { error: "query takes text, within, kind or closed. snapshot lists what is on the page." }
const linkCount = (count: number): AgentComponent => ({ ref: "links", component: "links", more: count, use: "query", actions: [] })
const miss = (ref: string, labels = "none") => `No component "${ref}" on the page. Its labels: ${labels}.`
const outline = (...closed: string[]): AgentComponent => ({ ref: "closed", component: "closed", closed, actions: [],
  note: "act finds a component in these by its label and opens the tab or section itself, so one act can hold every step. query with closed: true lists what they hold." })

async function read(agent: Agent, entries: AgentComponent[], extra: AgentComponent[] = []) {
  const snapshot = agent.snapshot()
  await expect(agent.query({})).resolves.toEqual(emptyQuery)
  await expect(agent.query({ closed: true })).resolves.toEqual(entries)
  expect(snapshot).toEqual([...entries, ...extra])
}

async function rejectStep(agent: Agent, message: string, ref: string, action: string, ...args: unknown[]) {
  const result = await act(agent, ref, action, ...args)
  expect(result).toMatchObject({ ok: false, error: { step: 0, message }, steps: [], appeared: [] })
  return result
}

async function press(agent: Agent, result: string, ref: string, ...args: unknown[]) {
  await expect(act(agent, ref, "press", ...args)).resolves.toMatchObject({ ok: true, steps: [{ result }] })
}

function hover(element: HTMLElement) {
  element.dispatchEvent(new MouseEvent("mouseenter", { view: window }))
}

test("opens an Accordion item by its visible heading", async () => {
  const changed = vi.fn()
  const root = mount(components.accordion(changed))
  const agent = createAgent()
  const entry = { ref: "c1", component: "accordion", value: [], items: [item("Shipping")], actions: ["open", "close", "toggle"] }
  await read(agent, [entry], [outline("Shipping")])
  changed.mockClear()
  await expect(act(agent, "accordion", "open", "Shipping")).resolves.toMatchObject({ ok: true })
  expect(changed).toHaveBeenCalledExactlyOnceWith(["shipping"], expect.any(Object))
  expect(get(root, "[role=region]").textContent).toBe("Ships on Monday")
  await read(agent, [{ ...entry, value: ["Shipping"] }])
  get(root, "button").click()
  await waitForClose("[role=region]")
})

test("names an Accordion by its root's ARIA label", () => {
  mount(components.accordion(vi.fn(), "Help"))
  expect(createAgent().snapshot()[0]).toEqual({ ref: "c1", component: "accordion", label: "Help", value: [], items: [item("Shipping")], actions: ["open", "close", "toggle"] })
})

test.each([
  { name: "AlertDialog", fixture: (closed: () => void, opened: (value: unknown) => void) => <Warning opened={opened} closed={closed} />,
    label: "Warning", trigger: "Open warning", kind: "alert-dialog", close: "Cancel", text: ["Warning", "This cannot be undone", "Cancel"] },
  { name: "Dialog", fixture: (closed: () => void) => <Modal onClose={closed} />,
    label: "Details", trigger: "Open Details", kind: "dialog", close: "Close", text: ["Details", "Close"] },
  { name: "Drawer", fixture: (closed: () => void, opened: (value: unknown) => void) => components.drawer(opened, closed),
    label: "Filters", trigger: "Open filters", kind: "dialog", close: "Done", text: ["Filters", "Done"] },
])("opens a real $name and presses its own close button after a person opens it", async ({ name, fixture, label, trigger, kind, close, text }) => {
  const closed = vi.fn(), opened = vi.fn()
  const root = mount(fixture(closed, opened))
  const agent = createAgent()
  const selector = `[role=${kind === "alert-dialog" ? "alertdialog" : "dialog"}]`
  const initial = popupEntry("dialog", trigger)
  const active = { ...popupEntry(kind, label, true), buttons: [close], text }
  await read(agent, [initial])
  await expect(act(agent, trigger, "setOpen", true)).resolves.toMatchObject({ ok: true, open: [active] })
  if (name !== "Dialog") expect(opened).toHaveBeenCalledExactlyOnceWith(true, expect.any(Object))
  await waitForPopup(selector)
  get(document, `${selector} button`).click()
  await waitForClose(selector)

  closed.mockClear()
  opened.mockClear()
  get(root, "button").click()
  await waitForPopup(selector)
  await read(agent, [active])
  await press(agent, `Pressed "${close}". c1 is closed now.`, label, close)
  expect(closed).toHaveBeenCalledTimes(1)
  if (name !== "Dialog") expect(opened.mock.calls.map(([state]) => state)).toEqual([true, false])
  await waitForClose(selector)
  expect(agent.snapshot()).toEqual([initial])
})

test.each([
  { name: "Avatar", fixture: components.avatar, label: "Ada Lovelace", action: "press", args: [] },
  { name: "Meter", fixture: components.meter, label: "Storage used", action: "setValue", args: [80] },
  { name: "Progress", fixture: components.progress, label: "Upload progress", action: "setValue", args: [50] },
  { name: "Separator", fixture: components.separator, label: "Account divider", action: "press", args: [] },
])("currently omits display-only $name and refuses to act on it", async ({ fixture, label, action, args }) => {
  const root = mount(fixture())
  const clicked = vi.fn()
  root.addEventListener("click", clicked)
  const agent = createAgent()
  await read(agent, [])
  await rejectStep(agent, miss(label), label, action, ...args)
  expect(clicked).not.toHaveBeenCalled()
})

test("presses a Base UI Button once through its native button", async () => {
  const clicked = vi.fn()
  mount(components.button(clicked))
  const agent = createAgent()
  await read(agent, [btn("Save")])
  await press(agent, 'Pressed "Save".', "Save")
  expect(clicked).toHaveBeenCalledTimes(1)
})

test.each([
  { kind: "checkbox", label: "Email receipt", fixture: components.checkbox },
  { kind: "switch", label: "Live updates", fixture: components.switch },
])("reads and checks a Base UI $kind through its labelled role element", async ({ kind, label, fixture }) => {
  const changed = vi.fn()
  const root = mount(fixture(changed))
  const agent = createAgent()
  const entry = { ref: "c1", component: kind, label, checked: false, actions: ["setChecked"] }
  await read(agent, [entry])
  await expect(act(agent, label, "setChecked", true)).resolves.toMatchObject({ ok: true })
  expect(changed).toHaveBeenCalledExactlyOnceWith(true, expect.any(Object))
  expect(get(root, `[role=${kind}]`).getAttribute("aria-checked")).toBe("true")
  expect(agent.snapshot()).toEqual([{ ...entry, checked: true }])
})

test("lists CheckboxGroup members individually and lets an agent check one", async () => {
  const groupChanged = vi.fn(), checkboxChanged = vi.fn()
  mount(components.checkboxGroup(groupChanged, checkboxChanged))
  const agent = createAgent()
  const email = { ref: "c1", component: "checkbox", label: "Email", checked: false, actions: ["setChecked"] }
  const sms = { ...email, ref: "c2", label: "SMS" }
  await read(agent, [email, sms])
  await rejectStep(agent, miss("Notifications", "Email, SMS"), "Notifications", "setValue", ["email"])
  expect(groupChanged).not.toHaveBeenCalled()
  expect(checkboxChanged).not.toHaveBeenCalled()
  await expect(act(agent, "Email", "setChecked", true)).resolves.toMatchObject({ ok: true })
  expect(groupChanged).toHaveBeenCalledExactlyOnceWith(["email"], expect.any(Object))
  expect(checkboxChanged).toHaveBeenCalledExactlyOnceWith(true, expect.any(Object))
  expect(agent.snapshot()).toEqual([{ ...email, checked: true }, sms])
})

test("opens a Collapsible explicitly without visiting it during query", async () => {
  const changed = vi.fn()
  const root = mount(components.collapsible(changed))
  const agent = createAgent()
  const entry = { ref: "c1", component: "collapsible", label: "More info", open: false, actions: ["setOpen"] }
  await read(agent, [entry])
  expect(changed).not.toHaveBeenCalled()
  await rejectStep(agent, 'No button "Extra" in c1. Buttons: none.', "More info", "press", "Extra")
  await expect(act(agent, "More info", "expect", false)).resolves.toMatchObject({ ok: true })
  await expect(act(agent, "More info", "press")).resolves.toMatchObject({ ok: true })
  expect(changed).toHaveBeenCalledExactlyOnceWith(true, expect.any(Object))
  await read(agent, [{ ...entry, open: true }])
  await expect(act(agent, "More info", "click")).resolves.toMatchObject({ ok: true })
  expect(changed.mock.calls.map(([state]) => state)).toEqual([true, false])
  expect(get(root, "button").getAttribute("aria-expanded")).toBe("false")
})

test.each([
  { name: "Autocomplete", fixture: components.autocomplete, label: "Fruit search" },
  { name: "Combobox", fixture: components.combobox, label: "Fruit" },
])("reads and selects an exact option in $name", async ({ fixture, label }) => {
  const changed = vi.fn(), opened = vi.fn(), allow = vi.fn((_step: unknown) => true)
  mount(fixture(changed, opened))
  const agent = createAgent({ allow })
  const entry = { ref: "c1", component: "combobox", label, value: "", open: false, actions: ["setValue", "setOpen", "clear"] }
  // Nothing on a closed, unnamed and empty picker shows whether it is single or multiple, so it claims no value yet.
  const { value: _, ...unknown } = entry
  await read(agent, [unknown])
  await expect(act(agent, label, "setValue", "pear")).resolves.toMatchObject({ ok: true, values: { [`c1 ${label}`]: "Pear" } })
  expect(changed.mock.calls.at(-1)?.[0]).toBe("Pear")
  expect(allow).toHaveBeenCalledTimes(1)
  expect(allow.mock.calls[0]).toEqual([expect.objectContaining({ action: "setValue", args: ["pear"] }), expect.any(Object)])
  await expect(act(agent, label, "setValue", "pear")).resolves.toMatchObject({ ok: true })
  expect(allow).toHaveBeenCalledTimes(1)
  expect(opened.mock.calls.map(([state]) => state)).toEqual([true, false])
  await expect(act(agent, label, "clear")).resolves.toMatchObject({ ok: true })
  expect(changed.mock.calls.at(-1)?.[0]).toBe(label === "Fruit" ? null : "")
  await expect(act(agent, label, "clear")).resolves.toMatchObject({ ok: true })
  expect(allow).toHaveBeenCalledTimes(2)
  await read(agent, [entry])
})

test.each([
  { name: "Autocomplete", fixture: components.autocomplete, label: "Fruit search" },
  { name: "Combobox", fixture: components.combobox, label: "Fruit" },
])("lists the open $name and its options without Dismiss buttons", async ({ fixture, label }) => {
  const changed = vi.fn(), opened = vi.fn()
  mount(fixture(changed, opened))
  const agent = createAgent()
  await expect(act(agent, label, "setOpen", true)).resolves.toMatchObject({ ok: true })
  await read(agent, [{ ref: "c1", component: "combobox", label, value: "", open: true,
    items: [item("Apple"), item("Pear")], actions: ["setValue", "setOpen", "clear"] }])
  await expect(act(agent, label, "setOpen", true)).resolves.toMatchObject({ ok: true })
  expect(opened.mock.calls.map(([state]) => state)).toEqual([true])
  await expect(act(agent, label, "setOpen", false)).resolves.toMatchObject({ ok: true })
  expect(opened.mock.calls.map(([state]) => state)).toEqual([true, false])
  expect(changed).not.toHaveBeenCalled()
  await waitForClose("[role=listbox]")
})

test("uses a ContextMenu after a person opens it", async () => {
  const clicked = vi.fn(), opened = vi.fn()
  const root = mount(components.contextMenu(clicked, opened))
  const agent = createAgent()
  await read(agent, [])
  const trigger = get(root, "#photo-actions")
  const { left, top } = trigger.getBoundingClientRect()
  const open = async () => {
    trigger.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX: left + 5, clientY: top + 5 }))
    await waitForPopup("[role=menu]")
    const menu = agent.snapshot()[0]
    expect(menu).toMatchObject({ component: "menu", open: true, buttons: ["Copy photo"], actions: ["press", "setOpen"] })
    return menu.ref
  }
  await expect(act(agent, await open(), "expect", true)).resolves.toMatchObject({ ok: true })
  await expect(act(agent, "Copy photo", "press")).resolves.toMatchObject({ ok: true })
  await waitForClose("[role=menu]")
  expect(clicked).toHaveBeenCalledTimes(1)
  await expect(act(agent, await open(), "setOpen", false)).resolves.toMatchObject({ ok: true })
  await waitForClose("[role=menu]")
  expect(opened.mock.calls.map(([state]) => state)).toEqual([true, false, true, false])
})

test("writes a Field.Control named by Field.Label and reads its description and error", async () => {
  const changed = vi.fn()
  const root = mount(components.field(changed))
  const agent = createAgent()
  const entry = { ...input("Work email", "ada@example.org"), required: true, placeholder: "name@example.org",
    text: ["Use your work address", "Domain must be approved"] }
  await read(agent, [entry])
  await expect(act(agent, "Work email", "setValue", "grace@example.org")).resolves.toMatchObject({ ok: true })
  expect(changed).toHaveBeenCalledExactlyOnceWith("grace@example.org", expect.any(Object))
  expect(root.querySelector("input")?.value).toBe("grace@example.org")
  expect(agent.snapshot()).toEqual([{ ...entry, value: "grace@example.org" }])
})

const shipping = { ref: "c1", component: "radio", value: "standard", items: [item("Standard", "standard"), item("Express", "express")], actions: ["setValue"] }

test("names a native radio group from the default Fieldset.Legend", async () => {
  const changed = vi.fn()
  const root = mount(components.fieldset(changed))
  const agent = createAgent()
  await read(agent, [{ ...shipping, label: "Shipping speed" }])
  const fieldset = get(root, "fieldset")
  expect(document.getElementById(fieldset.getAttribute("aria-labelledby") ?? "")?.tagName).toBe("DIV")
  await expect(act(agent, "Shipping speed", "setValue", "Express")).resolves.toMatchObject({ ok: true })
  expect(changed).toHaveBeenCalledTimes(1)
  expect(agent.snapshot()).toEqual([{ ...shipping, label: "Shipping speed", value: "express" }])
})

test("names a radio group from a Fieldset.Legend rendered as a native legend", async () => {
  const changed = vi.fn()
  mount(components.fieldset(changed, true))
  const agent = createAgent()
  const entry = { ...shipping, label: "Shipping speed" }
  await read(agent, [entry])
  await expect(act(agent, "Shipping speed", "setValue", "Express")).resolves.toMatchObject({ ok: true })
  expect(changed).toHaveBeenCalledTimes(1)
  expect(agent.snapshot()).toEqual([{ ...entry, value: "express" }])
})

test("submits a Base UI Form by pressing its listed submit button", async () => {
  const submitted = vi.fn()
  mount(components.form(submitted))
  const agent = createAgent()
  await read(agent, [input("Email", "ada@example.org"), btn("Subscribe", "c2")])
  await press(agent, 'Pressed "Subscribe".', "Subscribe")
  expect(submitted).toHaveBeenCalledExactlyOnceWith({ email: "ada@example.org" }, expect.any(Object))
})

test("writes a Base UI Input and observes its own callback", async () => {
  const changed = vi.fn()
  const root = mount(components.input(changed))
  const agent = createAgent()
  await read(agent, [input("Nickname", "Ada")])
  await expect(act(agent, "Nickname", "setValue", "Grace")).resolves.toMatchObject({ ok: true })
  expect(changed).toHaveBeenCalledExactlyOnceWith("Grace", expect.any(Object))
  expect(root.querySelector("input")?.value).toBe("Grace")
  expect(agent.snapshot()).toEqual([input("Nickname", "Grace")])
})

test("lists Menu items under their trigger and presses one from either state", async () => {
  const clicked = vi.fn(), opened = vi.fn()
  const root = mount(components.menu(clicked, opened))
  const agent = createAgent()
  const entry = popupEntry("menu", "File")
  await read(agent, [entry])
  await press(agent, 'Pressed "Rename", after opening c1. c1 is closed now.', "File", "Rename")
  expect(clicked).toHaveBeenCalledTimes(1)
  expect(opened.mock.calls.map(([state]) => state)).toEqual([true, false])
  await waitForClose("[role=menu]")
  clicked.mockClear()
  opened.mockClear()

  get(root, "button").click()
  await waitForPopup("[role=menu]")
  await read(agent, [{ ...entry, open: true, buttons: ["Rename"] }])
  await press(agent, 'Pressed "Rename". c1 is closed now.', "File", "Rename")
  expect(clicked).toHaveBeenCalledTimes(1)
  expect(opened.mock.calls.map(([state]) => state)).toEqual([true, false])
  await waitForClose("[role=menu]")
})

test("lists Menubar triggers as menus and presses a command", async () => {
  const clicked = vi.fn(), opened = vi.fn()
  const root = mount(components.menubar(clicked, opened))
  const agent = createAgent()
  const triggers = [popupEntry("menu", "File"), { ...popupEntry("menu", "Edit"), ref: "c2" }]
  await read(agent, triggers)
  get(root, "button").click()
  await waitForPopup("[role=menu]")
  expect(agent.snapshot()[0]).toEqual({ ...triggers[0], open: true, buttons: ["Rename"] })
  await expect(act(agent, "Rename", "press")).resolves.toMatchObject({ ok: true })
  await waitForClose("[role=menu]")
  await expect(act(agent, "File", "expect", false)).resolves.toMatchObject({ ok: true })
  await expect(act(agent, "File", "press", "Rename")).resolves.toMatchObject({ ok: true })
  expect(clicked).toHaveBeenCalledTimes(2)
  expect(opened.mock.calls.map(([state]) => state)).toEqual([true, false, true, false])
})

test("lists a NavigationMenu and explicitly opens an item to press its link in one call", async () => {
  const changed = vi.fn()
  mount(components.navigationMenu(changed))
  const agent = createAgent()
  const items = [item("Documentation"), item("Products")]
  const entry = { ref: "c1", component: "navigation-menu", label: "Site navigation", value: null, open: false,
    items, actions: ["setValue", "close", "press", "setOpen"] }
  expect(agent.snapshot()).toEqual([entry])
  await expect(act(agent, "Site navigation", "setValue", "Documentation")).resolves.toMatchObject({ ok: true })
  await waitForPopup("#nav-content")
  expect(agent.snapshot()).toEqual([
    { ...entry, value: "Documentation", open: true, buttons: ["API reference"] },
    input("Search docs", "", "c2"),
  ])
  await expect(act(agent, "Site navigation", "close")).resolves.toMatchObject({ ok: true })
  await waitForClose("#nav-content")
  changed.mockClear()
  const before = location.href
  try {
    await expect(act(agent, "API reference", "press")).resolves.toMatchObject({
      ok: false,
      error: { message: expect.stringContaining("It may be behind one of these, which a step can open first: Site navigation (c1): Documentation, Products.") },
    })
    expect(changed).not.toHaveBeenCalled()
    expect(location.href).toBe(before)
    await expect(agent.act({ steps: [
      { ref: "Documentation", action: "press" },
      { ref: "API reference", action: "press" },
    ] })).resolves.toMatchObject({ ok: true, steps: [{ step: 0 }, { step: 1 }] })
    expect(location.hash).toBe("#reference")
    expect(changed.mock.calls.map(([value]) => value)).toEqual(["docs"])
    expect(live("#nav-content")).toBeDefined()
  } finally {
    history.replaceState(null, "", before)
  }
})

test("leaves a closed NavigationMenu untouched after a miss or closed query", async () => {
  const changed = vi.fn()
  mount(components.navigationMenu(changed))
  const agent = createAgent()
  await expect(act(agent, "Missing section", "setChecked", true)).resolves.toMatchObject({ ok: false })
  expect(agent.snapshot()[0]).toMatchObject({ component: "navigation-menu", value: null, open: false })
  expect(changed).not.toHaveBeenCalled()
  await expect(agent.query({ kind: "link", closed: true })).resolves.toEqual([])
  expect(agent.snapshot()[0]).toMatchObject({ component: "navigation-menu", value: null, open: false })
  expect(changed).not.toHaveBeenCalled()

  mount(<Accordion.Root><Accordion.Item>
    <Accordion.Header><Accordion.Trigger>Support</Accordion.Trigger></Accordion.Header>
    <Accordion.Panel><button>Contact us</button></Accordion.Panel>
  </Accordion.Item></Accordion.Root>)
  const result = await act(agent, "API reference", "press")
  expect(result.ok).toBe(false)
  expect(result.error?.message).toContain("Site navigation (c1): Documentation, Products.")
  expect(result.error?.message).toContain("Behind what is closed: Support: Contact us.")
  expect(changed).not.toHaveBeenCalled()
})

test("a scoped NavigationMenu miss tells the agent which item to open first", async () => {
  const changed = vi.fn()
  mount(components.navigationMenu(changed))
  await expect(act(createAgent(), "Products > Product guide", "press")).resolves.toMatchObject({
    ok: false, error: {
      message: 'No "Product guide" in a section or tab named like "Products". It may be behind one of these, which a step can open first: Site navigation (c1): Products.',
    },
  })
  expect(changed).not.toHaveBeenCalled()
})

test("keeps the open NavigationMenu item and its edited input during lookup", async () => {
  const changed = vi.fn()
  mount(components.navigationMenu(changed))
  const agent = createAgent()
  await expect(act(agent, "Documentation", "press")).resolves.toMatchObject({ ok: true })
  await waitForPopup("#nav-content")
  changed.mockClear()
  await expect(agent.query({ kind: "link", closed: true })).resolves.toEqual([])
  expect(changed).not.toHaveBeenCalled()
  const field = get(document, "#nav-content input") as HTMLInputElement
  field.value = "draft"
  await expect(act(agent, "Product guide", "press")).resolves.toMatchObject({
    ok: false, error: { message: expect.stringContaining("Site navigation (c1): Products.") },
  })
  expect(agent.snapshot()[0]).toMatchObject({ value: "Documentation", open: true, buttons: ["API reference"] })
  expect(field.value).toBe("draft")
  expect(changed).not.toHaveBeenCalled()
})

test("keeps a NavigationMenu closed while another popup is open", async () => {
  const changed = vi.fn()
  mount(components.navigationMenu(changed))
  html('<div role="menu" aria-label="Open actions"><button role="menuitem">Done</button></div>')
  const agent = createAgent()
  await expect(act(agent, "API reference", "press")).resolves.toMatchObject({
    ok: false, error: { message: expect.stringContaining("Site navigation (c1): Documentation, Products.") },
  })
  expect(agent.snapshot()[0]).toMatchObject({ component: "navigation-menu", open: false })
  expect(changed).not.toHaveBeenCalled()
})

test("sets the open state of a named NavigationMenu item and keeps bare press idempotent", async () => {
  const changed = vi.fn()
  const allow = vi.fn((_step: AgentAction) => true)
  mount(components.navigationMenu(changed))
  const agent = createAgent({ allow })
  await expect(act(agent, "Documentation", "setOpen", true)).resolves.toMatchObject({ ok: true })
  await waitForPopup("#nav-content")
  await expect(act(agent, "Documentation", "press")).resolves.toMatchObject({ ok: true })
  await expect(act(agent, "Products", "setOpen", false)).resolves.toMatchObject({ ok: true })
  expect(agent.snapshot()[0]).toMatchObject({ value: "Documentation", open: true })
  await expect(act(agent, "Documentation", "setOpen", false)).resolves.toMatchObject({ ok: true })
  await waitForClose("#nav-content")
  expect(changed.mock.calls.map(([value]) => value)).toEqual(["docs", null])
  expect(allow.mock.calls.map(([step]) => step)).toEqual([
    expect.objectContaining({ action: "setOpen", args: [true, "Documentation"] }),
    expect.objectContaining({ action: "setOpen", args: [false, "Documentation"] }),
  ])
  await expect(act(agent, "Documentation", "setOpen", "true")).resolves.toMatchObject({
    ok: false, error: { message: expect.stringContaining("takes true or false") },
  })
  await expect(act(agent, "Site navigation", "setOpen", true)).resolves.toMatchObject({
    ok: false, error: { message: expect.stringContaining("takes one of its items") },
  })
})

test("sets a NumberField and preserves its stepper buttons", async () => {
  const changed = vi.fn(), allow = vi.fn(() => true)
  const root = mount(components.numberField(changed))
  const agent = createAgent({ allow })
  const number = { ref: "c2", component: "number-input", label: "Quantity", value: 2, step: 1, actions: ["setValue"] }
  const entries = [btn("Decrease quantity"), number, btn("Increase quantity", "c3")]
  await read(agent, entries)
  await expect(act(agent, "Quantity", "setValue", 4)).resolves.toMatchObject({ ok: true })
  expect(get(root, "input[aria-roledescription]")).toHaveProperty("value", "4")
  await expect(act(agent, "Quantity", "setValue", 4)).resolves.toMatchObject({ ok: true })
  expect(allow).toHaveBeenCalledTimes(1)
  expect(changed).toHaveBeenCalledExactlyOnceWith(4, expect.any(Object))
  await press(agent, 'Pressed "+".', "Increase quantity")
  expect(changed.mock.calls.at(-1)?.[0]).toBe(5)
  expect(agent.snapshot()).toEqual([entries[0], { ...number, value: 5 }, entries[2]])
})

test("redacts every OTP slot and requires a ref to set the whole code", async () => {
  const changed = vi.fn(), completed = vi.fn()
  const root = mount(components.otpField(changed, completed))
  const agent = createAgent()
  const label = "Verification code"
  const slots = [1, 2, 3].map(index => ({ ...input(label, "[redacted]", `c${index}`), section: label }))
  await read(agent, slots)
  expect(JSON.stringify(agent.snapshot())).not.toMatch(/[456]/)
  expect(JSON.stringify(await agent.query({ closed: true }))).not.toMatch(/[456]/)
  const error = '"Verification code" names 3 components: c1 Verification code > Verification code, c2 Verification code > Verification code, c3 Verification code > Verification code. Use a ref, or put its section first, like "Verification code > Verification code". A page tells them apart with a word in one label the other lacks, like a verb or the row\'s name.'
  const rejected = await rejectStep(agent, error, label, "setValue", "789")
  expect(JSON.stringify(rejected)).not.toMatch(/[456789]/)
  expect(changed).not.toHaveBeenCalled()
  expect(completed).not.toHaveBeenCalled()

  const result = await act(agent, "c1", "setValue", "789")
  expect(result).toMatchObject({ ok: true, values: {
    "c1 Verification code > Verification code": "[redacted]", "c2 Verification code > Verification code": "[redacted]", "c3 Verification code > Verification code": "[redacted]",
  } })
  expect(JSON.stringify(result)).not.toMatch(/[456789]/)
  expect(changed).toHaveBeenCalledExactlyOnceWith("789", expect.any(Object))
  expect(completed).not.toHaveBeenCalled()
  expect([...root.querySelectorAll<HTMLInputElement>("input:not([aria-hidden=true])")].map(slot => slot.value)).toEqual(["7", "8", "9"])
  expect(agent.snapshot()).toEqual(slots)
})

test("redacts wrapped OTP slots and keeps ordinary text public", async () => {
  const root = mount(<>
    <label htmlFor="wrapped-code">Wrapped code</label>
    <OTPField.Root id="wrapped-code" name="code" length={3} defaultValue="456"
      render={({ children, ...props }) => <section>
        <div><div {...props}>{children}</div></div>
        <input aria-label="Public beside group" data-length="3" defaultValue="visible" />
      </section>}>
      <OTPField.Input /><OTPField.Input /><OTPField.Input />
      <input aria-label="Public in group" defaultValue="visible" />
    </OTPField.Root>
    <div role="group"><input aria-label="Public outside" data-length="3" defaultValue="visible" /></div>
  </>)
  const agent = createAgent()
  const slots = [{ value: "[redacted]" }, { value: "[redacted]" }, { value: "[redacted]" }]
  const publicFields = ["Public in group", "Public beside group", "Public outside"].map(label => ({ label, value: "visible" }))
  expect([...root.querySelectorAll<HTMLInputElement>("[role=group] input")].map(slot => slot.value))
    .toEqual(["4", "5", "6", "visible", "visible"])
  expect(agent.snapshot()).toMatchObject([...slots, ...publicFields])
  expect(await agent.query({ kind: "input" })).toMatchObject([...slots, ...publicFields])
  const result = await act(agent, agent.snapshot()[0].ref, "setValue", "789")
  expect(result.ok).toBe(true)
  expect(Object.values(result.values)).toEqual([...slots, ...publicFields].map(field => field.value))
})

test("recognises a closed Popover trigger as a dialog and can open and dismiss it", async () => {
  const opened = vi.fn(), closed = vi.fn()
  const root = mount(components.popover(opened, closed))
  const agent = createAgent()
  const entry = popupEntry("dialog", "Open sharing")
  await read(agent, [entry])
  await expect(act(agent, "Open sharing", "setOpen", true)).resolves.toMatchObject({ ok: true })
  expect(opened).toHaveBeenCalledExactlyOnceWith(true, expect.any(Object))
  await waitForPopup("[role=dialog]")
  get(document, "[role=dialog] button").click()
  await waitForClose("[role=dialog]")

  opened.mockClear()
  closed.mockClear()
  get(root, "button").click()
  await waitForPopup("[role=dialog]")
  await expect(act(agent, "Sharing", "press", "Done")).resolves.toMatchObject({ ok: true })
  expect(opened.mock.calls.map(([state]) => state)).toEqual([true, false])
  expect(closed).toHaveBeenCalledTimes(1)
  await waitForClose("[role=dialog]")
  expect(agent.snapshot()).toEqual([entry])
})

test("lists a person-opened Popover's close button under its dialog, not as a separate button", async () => {
  const root = mount(components.popover(vi.fn(), vi.fn()))
  const agent = createAgent()
  agent.snapshot()
  get(root, "button").click()
  const popup = await waitForPopup("[role=dialog]")
  const snapshot = agent.snapshot()
  const queried = await agent.query({ closed: true })
  get(popup, "button").click()
  await waitForClose("[role=dialog]")
  const open = { ...popupEntry("dialog", "Sharing", true), buttons: ["Done"], text: ["Sharing", "Invite teammates", "Done"] }
  expect([snapshot, queried]).toEqual([[open], [open]])
})

test("counts a PreviewCard link and omits its hover popup", async () => {
  const opened = vi.fn()
  const root = mount(components.previewCard(opened))
  const agent = createAgent()
  await read(agent, [linkCount(1)])
  await expect(agent.query({ kind: "link" })).resolves.toMatchObject([{ component: "link", label: "Ada profile" }])
  await rejectStep(agent, "link l1 takes no setOpen now. It takes: press.", "l1", "setOpen", true)
  expect(opened).not.toHaveBeenCalled()
  const trigger = get(root, "a")
  hover(trigger)
  const card = await waitForPopup("#profile-preview")
  expect(card.textContent).toBe("Designer at Acme")
  await read(agent, [linkCount(1)])
  expect(opened.mock.calls.map(([state]) => state)).toEqual([true])
  expect(live("#profile-preview")).toBe(card)
  escape(trigger)
  await waitForClose("#profile-preview")
})

test("currently omits a standalone Radio and never clicks it", async () => {
  const clicked = vi.fn()
  const root = mount(components.radio(clicked))
  const agent = createAgent()
  await read(agent, [])
  await rejectStep(agent, miss("Weekly"), "Weekly", "setChecked", true)
  expect(clicked).not.toHaveBeenCalled()
  expect(get(root, "[role=radio]").getAttribute("aria-checked")).toBe("false")
})

test("selects a real Radio member of a RadioGroup using its label", async () => {
  const changed = vi.fn()
  const root = mount(components.radioGroup(changed))
  const agent = createAgent()
  const entry = { ref: "c1", component: "radio", label: "Delivery speed", value: "std",
    items: [item("Standard", "std"), item("Express", "exp")], actions: ["setValue"] }
  await read(agent, [entry])
  await expect(act(agent, "Delivery speed", "setValue", "Express")).resolves.toMatchObject({ ok: true })
  expect(changed).toHaveBeenCalledExactlyOnceWith("exp", expect.any(Object))
  expect(root.querySelectorAll("[role=radio]")[1]?.getAttribute("aria-checked")).toBe("true")
  expect(agent.snapshot()).toEqual([{ ...entry, value: "exp" }])
})

test("currently omits a ScrollArea while preserving its internal button", async () => {
  const clicked = vi.fn()
  mount(components.scrollArea(clicked))
  const agent = createAgent()
  await read(agent, [btn("Refresh activity")])
  await rejectStep(agent, miss("Activity log", "Refresh activity"), "Activity log", "scroll")
  expect(clicked).not.toHaveBeenCalled()
  await press(agent, 'Pressed "Refresh activity".', "Refresh activity")
  expect(clicked).toHaveBeenCalledTimes(1)
})

const countryItems = [item("United States"), item("Germany")]
const selectEntry = (label: string): AgentComponent => ({ ref: "c1", component: "select", label, value: "United States", open: false, actions: ["setValue", "setOpen"] })

test("reads a Select's options only while open and selects from either state", async () => {
  const changed = vi.fn(), opened = vi.fn()
  const root = mount(Country({ defaultValue: "us", onValueChange: changed, onOpenChange: opened }))
  const agent = createAgent()
  const entry = selectEntry("Country")
  await read(agent, [entry])
  await expect(act(agent, "Country", "setValue", "Germany")).resolves.toMatchObject({ ok: true })
  expect(changed).toHaveBeenCalledExactlyOnceWith("de", expect.any(Object))
  expect(opened.mock.calls.map(([state]) => state)).toEqual([true, false])
  await waitForClose("[role=listbox]")

  changed.mockClear()
  opened.mockClear()
  get(root, "button").click()
  await waitForPopup("[role=listbox]")
  await read(agent, [{ ...entry, value: "Germany", open: true, items: countryItems }])
  await expect(act(agent, "Country", "setValue", "United States")).resolves.toMatchObject({ ok: true })
  expect(changed).toHaveBeenCalledExactlyOnceWith("us", expect.any(Object))
  expect(opened.mock.calls.map(([state]) => state)).toEqual([true, false])
  await waitForClose("[role=listbox]")
  expect(agent.snapshot()).toEqual([entry])
})

test("refuses multiple Select changes and preserves a person-opened list", async () => {
  const changed = vi.fn(), opened = vi.fn()
  const root = mount(components.selectMultiple(changed, opened))
  const agent = createAgent()
  const entry = selectEntry("Countries")
  const error = "select c1 takes no setValue now. It takes: setOpen."
  await read(agent, [entry])
  await rejectStep(agent, error, "Countries", "setValue", "Germany")
  expect(changed).not.toHaveBeenCalled()
  expect(opened.mock.calls.map(([state]) => state)).toEqual([true, false])
  await waitForClose("[role=listbox]")

  opened.mockClear()
  get(root, "button").click()
  const list = await waitForPopup("[role=listbox]")
  await read(agent, [{ ...entry, open: true, actions: ["setOpen"], items: countryItems }])
  await rejectStep(agent, error, "Countries", "setValue", "Germany")
  expect(changed).not.toHaveBeenCalled()
  expect(opened.mock.calls.map(([state]) => state)).toEqual([true])
  expect(live("[role=listbox]")).toBe(list)
  await expect(act(agent, "Countries", "setOpen", false)).resolves.toMatchObject({ ok: true })
  await waitForClose("[role=listbox]")
  expect(agent.snapshot()).toEqual([entry])
})

test("sets a Slider through its range input", async () => {
  const changed = vi.fn(), allow = vi.fn(() => true)
  const root = mount(components.slider(changed))
  const agent = createAgent({ allow })
  await read(agent, [{ ref: "c1", component: "slider", label: "Volume", value: 20, min: 0, max: 100, step: 1, actions: ["setValue"] }])
  await expect(act(agent, "Volume", "setValue", 35)).resolves.toMatchObject({ ok: true })
  await expect(act(agent, "Volume", "setValue", 35)).resolves.toMatchObject({ ok: true })
  expect(allow).toHaveBeenCalledTimes(1)
  expect(changed).toHaveBeenCalledExactlyOnceWith(35, expect.any(Object))
  expect(root.querySelector<HTMLInputElement>('input[type="range"]')?.value).toBe("35")
})

test("accepts unmatched text only in an Autocomplete and closes the suggestions", async () => {
  const selected = vi.fn(), typed = vi.fn()
  mount(<>{components.combobox(selected, vi.fn())}{components.autocomplete(typed, vi.fn())}</>)
  const agent = createAgent()
  await expect(act(agent, "Fruit", "setValue", "Mango")).resolves.toMatchObject({ ok: false, error: { message: expect.stringContaining('No item "Mango"') } })
  expect(selected).not.toHaveBeenCalled()
  expect(agent.snapshot()[0]).toMatchObject({ value: "", open: false })
  await expect(act(agent, "Fruit search", "setValue", "Mango")).resolves.toMatchObject({ ok: true })
  expect(typed.mock.calls.at(-1)?.[0]).toBe("Mango")
  expect(agent.snapshot()[1]).toMatchObject({ value: "Mango", open: false })
})

function Chips({ changed, initial = ["Apple"], secret = false, controlled, removeKey, ...props }: {
  changed: (next: string[]) => void
  initial?: string[]
  secret?: boolean
  controlled?: "veto" | "revert"
  removeKey?: number
  disabled?: boolean
  readOnly?: boolean
}) {
  const [values, setValues] = useState(initial)
  return <div data-agent-secret={secret || undefined}>
    <Combobox.Root multiple items={["Apple", "Pear", "Plum"]} defaultValue={initial} value={controlled ? values : undefined}
      onValueChange={next => {
        changed(next)
        if (controlled === "revert") {
          setValues(next)
          requestAnimationFrame(() => setValues(values))
        }
      }} {...props}>
      <Combobox.InputGroup>
        <Combobox.Chips><Combobox.Value>{(values: string[]) => values.map(value =>
          <Combobox.Chip key={value}>{value}<Combobox.ChipRemove key={removeKey} aria-label={`Remove ${value}`}>×</Combobox.ChipRemove></Combobox.Chip>
        )}</Combobox.Value><Combobox.Input aria-label="Fruits" /></Combobox.Chips>
        <Combobox.Trigger>Show fruits</Combobox.Trigger>
      </Combobox.InputGroup>
      <Combobox.Portal><Combobox.Positioner><Combobox.Popup>
        <Combobox.List>{(name: string) => <Combobox.Item key={name} value={name}>{name}</Combobox.Item>}</Combobox.List>
      </Combobox.Popup></Combobox.Positioner></Combobox.Portal>
    </Combobox.Root>
  </div>
}

test("keeps a secret combobox chip out of every tool result in a public dialog", async () => {
  const canary = "PrivateChipCanary"
  mount(<div role="dialog" aria-label="Settings">
    <div role="row">
      <Combobox.Root multiple defaultValue={[canary]}>
        <Combobox.Chips><Combobox.Chip>{canary}<Combobox.ChipRemove aria-label={`Remove ${canary}`}>×</Combobox.ChipRemove></Combobox.Chip>
          <Combobox.Input aria-label="Fruits" data-agent-secret />
        </Combobox.Chips>
      </Combobox.Root>
      <button>Keep settings</button>
    </div>
  </div>)
  const agent = createAgent()
  const snapshot = agent.snapshot()
  expect(snapshot).toContainEqual(expect.objectContaining({ component: "combobox", value: "[redacted]" }))
  expect(snapshot).toContainEqual(expect.objectContaining({ component: "dialog", label: "Settings" }))
  const results = [
    snapshot, await agent.query({ text: "Settings" }), await agent.query({ kind: "dialog" }),
    await agent.query({ within: snapshot.find(entry => entry.component === "dialog")!.ref }),
    await agent.query({ within: "Fruits", text: canary, from: 0 }),
    await agent.query({ closed: true }), await agent.query({ kind: "link" }),
    await act(agent, "Fruits", "expect", "value", [canary]), await act(agent, "Fruits", "expect", "value", ["Wrong"]),
    await act(agent, "Keep settings", "press"), await act(agent, "Missing", "press"),
  ]
  expect(JSON.stringify(results)).not.toContain(canary)
})

test("replaces a chip selection, adds one chip idempotently and clears all chips", async () => {
  const changed = vi.fn(), allow = vi.fn(() => true)
  mount(<Chips changed={changed} />)
  const agent = createAgent({ allow })
  expect(agent.snapshot()).toMatchObject([{ component: "combobox", label: "Fruits", value: ["Apple"] }])
  await expect(act(agent, "Fruits", "setValue", ["Pear", "Plum"])).resolves.toMatchObject({ ok: true })
  expect(changed.mock.calls.map(([value]) => value)).toEqual([[], ["Pear"], ["Pear", "Plum"]])
  expect(agent.snapshot()).toMatchObject([{ value: ["Pear", "Plum"], open: false }])
  await expect(act(agent, "Fruits", "setValue", "Apple")).resolves.toMatchObject({ ok: true })
  expect(agent.snapshot()).toMatchObject([{ value: ["Pear", "Plum", "Apple"] }])
  const calls = allow.mock.calls.length
  await expect(act(agent, "Fruits", "setValue", ["Apple", "Plum", "Pear"])).resolves.toMatchObject({ ok: true })
  await expect(act(agent, "Fruits", "setValue", "Apple")).resolves.toMatchObject({ ok: true })
  expect(allow).toHaveBeenCalledTimes(calls)
  await expect(act(agent, "Fruits", "setValue", [])).resolves.toMatchObject({ ok: true })
  expect(agent.snapshot()).toMatchObject([{ value: [], open: false }])
})

test.each([
  { name: "replacement", arg: ["Pear"], values: [[], ["Pear"]] },
  { name: "string add", arg: "Pear", values: [["Apple", "Pear"]] },
  { name: "empty list", arg: [], values: [["Plum"], []], initial: ["Apple", "Plum"] },
])("asks once with the sent setValue args for a chip $name", async ({ arg, values, initial }) => {
  const changed = vi.fn(), allow = vi.fn((_step: AgentAction) => true)
  mount(<Chips changed={changed} initial={initial} />)
  await expect(act(createAgent({ allow }), "Fruits", "setValue", arg)).resolves.toMatchObject({ ok: true })
  expect(allow.mock.calls.map(([{ action, args, confirm }]) => ({ action, args, confirm })))
    .toEqual([{ action: "setValue", args: [arg], confirm: undefined }])
  expect(changed.mock.calls.map(([value]) => value)).toEqual(values)
})

test.each(["veto", "revert"] as const)("fails a chip write on controlled %s", async controlled => {
  const changed = vi.fn()
  mount(<Chips changed={changed} controlled={controlled} />)
  const agent = createAgent()
  await expect(act(agent, "Fruits", "setValue", "Pear")).resolves.toMatchObject({ ok: false, values: { "c1 Fruits": ["Apple"] } })
  expect(changed.mock.calls.map(([value]) => value)).toEqual([["Apple", "Pear"]])
  expect(agent.snapshot()[0]).toMatchObject({ open: false, value: ["Apple"] })
})

test.each([true, false])("asks separately to remove a marked chip (allowed: %s)", async allowed => {
  const changed = vi.fn()
  const root = mount(<Chips changed={changed} initial={["Apple", "Plum"]} />)
  get(root, '[aria-label="Remove Plum"]').setAttribute("data-agent-confirm", "Remove protected chip")
  const allow = vi.fn((step: AgentAction) => !step.confirm || allowed)
  const agent = createAgent({ allow })
  const result = await act(agent, "Fruits", "setValue", ["Pear"])
  expect(result).toMatchObject(allowed ? { ok: true, values: { "c1 Fruits": ["Pear"] } } :
    { ok: false, error: { message: expect.stringContaining('The person said no to "Remove protected chip"') },
      values: { "c1 Fruits": ["Plum"] } })
  expect(allow.mock.calls.map(([{ action, args, confirm }]) => ({ action, args, confirm }))).toEqual([
    { action: "setValue", args: [["Pear"]], confirm: undefined },
    { action: "setValue", args: [["Pear"]], confirm: "Remove protected chip" },
  ])
  expect(changed.mock.calls.map(([value]) => value)).toEqual(allowed ? [["Plum"], [], ["Pear"]] : [["Plum"]])
  expect(agent.snapshot()[0]).toMatchObject({ value: allowed ? ["Pear"] : ["Plum"], open: false })
})

test("asks again if the chip removal target changes during approval", async () => {
  const changed = vi.fn()
  let remountRemove!: () => void
  function Form() {
    const [key, setKey] = useState(0)
    remountRemove = () => flushSync(() => setKey(1))
    return <Chips changed={changed} removeKey={key} />
  }
  mount(<Form />)
  const allow = vi.fn((_step: AgentAction) => true).mockImplementationOnce(() => {
    remountRemove()
    return true
  })
  await expect(act(createAgent({ allow }), "Fruits", "setValue", ["Pear"])).resolves.toMatchObject({ ok: true })
  expect(allow.mock.calls.map(([{ action, args }]) => ({ action, args }))).toEqual([
    { action: "setValue", args: [["Pear"]] }, { action: "setValue", args: [["Pear"]] },
  ])
  expect(changed.mock.calls.map(([value]) => value)).toEqual([[], ["Pear"]])
})

const clippedNumber = "clip-path:inset(50%);width:1px;height:1px"
const hiddenNumber = clippedNumber + ";overflow:hidden;position:absolute"
test.each([
  ["unclipped", "", "8", 'id="seats"'],
  ["clipped", clippedNumber, "8", 'id="seats"'],
  ["matching hidden style and value", hiddenNumber, "2", ""],
  ["different form", hiddenNumber, "2", 'id="seats" name="boxes" form="seats-form"'],
  ["different name", hiddenNumber, "2", 'id="seats" name="seats" form="boxes-form"'],
])("a NumberField lookalike cannot adopt another field's numeric input (%s)", async (_, style, original, attributes) => {
  const root = html(`<form id="seats-form"><div><input aria-label="Seats" aria-roledescription="Number field" value="2" ${attributes}></div>
    <input type="number" aria-hidden="true" tabindex="-1" name="boxes" form="boxes-form" value="${original}" style="${style}"></form>
    <form id="boxes-form"></form>`)
  const agent = createAgent()
  expect(agent.snapshot()).not.toContainEqual(expect.objectContaining({ label: "Seats", component: "number-input" }))
  await expect(act(agent, "Seats", "setValue", 5)).resolves.toMatchObject({ ok: false })
  expect(new FormData(get(root, "#boxes-form") as HTMLFormElement).get("boxes")).toBe(original)
  expect((get(root, '[aria-label="Seats"]') as HTMLInputElement).value).toBe("2")
})

test("writes nested NumberFields through their own companions, including an external form", async () => {
  const root = mount(<>
    <form id="outer-form" />
    <NumberField.Root defaultValue={2} name="outer" form="outer-form">
      <NumberField.Input aria-label="Outer" />
      <NumberField.Root defaultValue={4} name="inner"><NumberField.Input aria-label="Inner" /></NumberField.Root>
    </NumberField.Root>
  </>)
  const agent = createAgent()
  expect(agent.snapshot()).toMatchObject([
    { label: "Outer", component: "number-input", value: 2 },
    { label: "Inner", component: "number-input", value: 4 },
  ])
  await expect(act(agent, "Outer", "setValue", 5)).resolves.toMatchObject({ ok: true })
  expect(new FormData(get(root, "#outer-form") as HTMLFormElement).get("outer")).toBe("5")
  expect(get(root, '[aria-label="Inner"]')).toHaveProperty("value", "4")
  await expect(act(agent, "Inner", "setValue", 7)).resolves.toMatchObject({ ok: true })
  expect(get(root, '[aria-label="Outer"]')).toHaveProperty("value", "5")
  expect(get(root, '[aria-label="Inner"]')).toHaveProperty("value", "7")
})

test("sets a NumberField whose format hides the number from its display", async () => {
  const committed = vi.fn()
  const root = mount(<NumberField.Root name="share" locale="en-US" defaultValue={0.5} format={{ style: "percent" }} onValueCommitted={committed}>
    <NumberField.Input aria-label="Share" />
  </NumberField.Root>)
  const agent = createAgent()
  expect(agent.snapshot()[0]).toMatchObject({ component: "number-input", label: "Share", value: 0.5 })
  await expect(act(agent, "Share", "setValue", 0.25)).resolves.toMatchObject({ ok: true, values: { "c1 Share": 0.25 } })
  expect(get(root, '[aria-label="Share"]')).toHaveProperty("value", "25%")
  expect(committed.mock.calls.map(([value]) => value)).toEqual([0.25])
})

test("reads the exact NumberField value when default formatting rounds the display", () => {
  const root = mount(<NumberField.Root locale="en-US" defaultValue={52.52437}>
    <NumberField.Input aria-label="Latitude" />
  </NumberField.Root>)
  expect(get(root, '[aria-label="Latitude"]')).toHaveProperty("value", "52.524")
  expect(createAgent().snapshot()).toMatchObject([{ label: "Latitude", value: 52.52437 }])
})

test("commits an exact NumberField value when default formatting rounds the display", async () => {
  const committed = vi.fn()
  const root = mount(<form><NumberField.Root name="latitude" locale="en-US" defaultValue={2} onValueCommitted={committed}>
    <NumberField.Input aria-label="Latitude" />
  </NumberField.Root></form>)
  await expect(act(createAgent(), "Latitude", "setValue", 1.2345)).resolves.toMatchObject({
    ok: true, values: { "c1 Latitude": 1.2345 },
  })
  expect(get(root, '[aria-label="Latitude"]')).toHaveProperty("value", "1.235")
  expect(new FormData(root.querySelector("form")!).get("latitude")).toBe("1.2345")
  expect(committed.mock.calls.map(([value]) => value)).toEqual([1.2345])
})

test("reads and writes a negative NumberField value when formatting omits the sign", async () => {
  const root = mount(<NumberField.Root locale="en-US" defaultValue={-5} format={{ signDisplay: "never" }}>
    <NumberField.Input aria-label="Latitude" />
  </NumberField.Root>)
  const agent = createAgent()
  expect(get(root, '[aria-label="Latitude"]')).toHaveProperty("value", "5")
  expect(agent.snapshot()).toMatchObject([{ label: "Latitude", value: -5 }])
  await expect(act(agent, "Latitude", "setValue", -7)).resolves.toMatchObject({
    ok: true, values: { "c1 Latitude": -7 },
  })
  expect(get(root, '[aria-label="Latitude"]')).toHaveProperty("value", "7")
})

test("omits a NumberField with two displays owned by one root", () => {
  mount(<NumberField.Root defaultValue={2}>
    <NumberField.Input aria-label="One" /><NumberField.Input aria-label="Two" />
  </NumberField.Root>)
  expect(createAgent().snapshot()).toEqual([])
})

test("reads and commits a bounded NumberField and reports the clamped number", async () => {
  const committed = vi.fn()
  mount(<NumberField.Root defaultValue={2} min={1} max={10} step={0.5} onValueCommitted={committed}>
    <NumberField.Input aria-label="Quantity" />
  </NumberField.Root>)
  const agent = createAgent()
  expect(agent.snapshot()[0]).toMatchObject({ component: "number-input", value: 2, min: 1, max: 10, step: 0.5 })
  await expect(act(agent, "Quantity", "setValue", 4.5)).resolves.toMatchObject({ ok: true })
  expect(committed.mock.calls.map(([value]) => value)).toEqual([4.5])
  await rejectStep(agent, "setValue on Quantity (c1) took 10, not 40. It is 10 now.", "Quantity", "setValue", 40)
  expect(committed.mock.calls.map(([value]) => value)).toEqual([4.5, 10])
  await rejectStep(agent, "setValue on Quantity (c1) took 10, not 40. It is 10 now.", "Quantity", "setValue", 40)
})

test("moves a range slider in order, committing both thumbs and rejecting crossed endpoints", async () => {
  const changed = vi.fn(), committed = vi.fn(), allow = vi.fn(() => true)
  mount(<Slider.Root min={0} max={100} step={5} defaultValue={[20, 40]} onValueChange={changed} onValueCommitted={committed}>
    <Slider.Label>Price</Slider.Label><Slider.Control style={{ minHeight: 20 }}>
      <Slider.Track><Slider.Thumb index={0} /><Slider.Thumb index={1} /></Slider.Track>
    </Slider.Control>
  </Slider.Root>)
  const agent = createAgent({ allow })
  expect(agent.snapshot()).toMatchObject([{ component: "slider", label: "Price", value: [20, 40], min: 0, max: 100, step: 5 }])
  await expect(act(agent, "Price", "setValue", [60, 80])).resolves.toMatchObject({ ok: true })
  await expect(act(agent, "Price", "setValue", [10, 30])).resolves.toMatchObject({ ok: true })
  await expect(act(agent, "Price", "setValue", [10, 30])).resolves.toMatchObject({ ok: true })
  await rejectStep(agent, "setValue on Price (c1) takes a list of 2 numbers, not [35].", "Price", "setValue", [35])
  await expect(act(agent, "Price", "setValue", [70, 50])).resolves.toMatchObject({ ok: false })
  expect(allow).toHaveBeenCalledTimes(2)
  expect(changed.mock.calls.map(([value]) => value)).toEqual([[20, 80], [60, 80], [10, 80], [10, 30]])
  expect(committed.mock.calls.map(([value]) => value)).toEqual([[20, 80], [60, 80], [10, 80], [10, 30]])
})

test("reads and sets independent native numbers and ranges in a shared fieldset", async () => {
  const root = html(`<fieldset><legend>Numbers</legend>
    <input type="number" aria-label="Count" min="0" max="10" step=".5" value="2">
    <input type="range" aria-label="Bass" min="0" max="100" step="5" value="20">
    <input type="range" aria-label="Treble" value="40">
  </fieldset>`)
  const changed = vi.fn(), allow = vi.fn(() => true)
  root.addEventListener("input", changed)
  const agent = createAgent({ allow })
  expect(agent.snapshot()).toMatchObject([
    { component: "number-input", label: "Count", value: 2, min: 0, max: 10, step: 0.5 },
    { component: "slider", label: "Bass", value: 20, min: 0, max: 100, step: 5 },
    { component: "slider", label: "Treble", value: 40 },
  ])
  await expect(act(agent, "Count", "setValue", 3.5)).resolves.toMatchObject({ ok: true })
  await expect(act(agent, "Bass", "setValue", 25)).resolves.toMatchObject({ ok: true })
  await expect(act(agent, "Bass", "setValue", 25)).resolves.toMatchObject({ ok: true })
  expect(allow).toHaveBeenCalledTimes(2)
  expect(changed).toHaveBeenCalledTimes(2)
  await rejectStep(agent, "setValue on Bass (c2) took 35, not 33. It is 35 now.", "Bass", "setValue", 33)
  expect(agent.snapshot().map(entry => entry.value)).toEqual([3.5, 35, 40])
})

function ControlledValue({ kind, late, changed }: {
  kind: "number" | "range" | "combobox" | "autocomplete"
  late: boolean
  changed: (value: unknown) => void
}) {
  const initial = kind === "combobox" || kind === "autocomplete" ? "Apple" : 20
  const [value, setValue] = useState<number | string>(initial)
  const update = (next: number | string | null) => {
    changed(next)
    if (late && next !== null) {
      setValue(next)
      requestAnimationFrame(() => setValue(initial))
    }
  }
  if (kind === "number") return <NumberField.Root value={Number(value)} onValueChange={update}><NumberField.Input aria-label="Controlled" /></NumberField.Root>
  if (kind === "range") return <Slider.Root value={Number(value)} onValueChange={update}><Slider.Label>Controlled</Slider.Label>
    <Slider.Control style={{ minHeight: 20 }}><Slider.Track><Slider.Thumb /></Slider.Track></Slider.Control>
  </Slider.Root>
  if (kind === "autocomplete") return <Autocomplete.Root items={["Apple", "Pear"]} value={String(value)} onValueChange={update}>
    <Autocomplete.Input aria-label="Controlled" /><Autocomplete.Portal><Autocomplete.Positioner><Autocomplete.Popup>
      <Autocomplete.List>{(name: string) => <Autocomplete.Item key={name} value={name}>{name}</Autocomplete.Item>}</Autocomplete.List>
    </Autocomplete.Popup></Autocomplete.Positioner></Autocomplete.Portal>
  </Autocomplete.Root>
  return <Combobox.Root items={["Apple", "Pear"]} value={String(value)} onValueChange={update}>
    <Combobox.Input aria-label="Controlled" /><Combobox.Portal><Combobox.Positioner><Combobox.Popup>
      <Combobox.List>{(name: string) => <Combobox.Item key={name} value={name}>{name}</Combobox.Item>}</Combobox.List>
    </Combobox.Popup></Combobox.Positioner></Combobox.Portal>
  </Combobox.Root>
}

test.each(["number", "range", "combobox", "autocomplete"] as const)("fails a controlled %s write that is vetoed or reverted on a frame", async kind => {
  for (const late of [false, true]) {
    const changed = vi.fn()
    const root = mount(<ControlledValue kind={kind} late={late} changed={changed} />)
    const agent = createAgent()
    const text = kind === "combobox" || kind === "autocomplete"
    const result = await act(agent, "Controlled", "setValue", text ? "Pear" : 35)
    expect(result, `late=${late}`).toMatchObject({ ok: false, error: { message: expect.stringMatching(/didn't take|took|No item/) } })
    expect(changed).toHaveBeenCalled()
    expect(agent.snapshot()[0].value).toBe(text ? "Apple" : 20)
    if (text) expect(agent.snapshot()[0].open).toBe(false)
    root.remove()
  }
})

test.each(["disabled", "readOnly"] as const)("refuses %s writes to new field kinds with zero callbacks", async guard => {
  const changed = vi.fn(), allow = vi.fn(() => true)
  mount(<>
    <NumberField.Root defaultValue={2} onValueChange={changed} {...{ [guard]: true }}><NumberField.Input aria-label="Number" /></NumberField.Root>
    <Slider.Root defaultValue={20} disabled={guard === "disabled"} aria-readonly={guard === "readOnly" || undefined} onValueChange={changed}>
      <Slider.Label>Slider</Slider.Label><Slider.Control style={{ minHeight: 20 }}><Slider.Track><Slider.Thumb /></Slider.Track></Slider.Control>
    </Slider.Root>
    <Chips changed={changed} {...{ [guard]: true }} />
  </>)
  const native = html(`<input type="number" aria-label="Native number" value="2" ${guard}>
    <input type="range" aria-label="Native range" value="20" ${guard}>`)
  native.addEventListener("input", changed)
  const agent = createAgent({ allow })
  for (const [label, value] of [["Number", 4], ["Slider", 35], ["Fruits", "Pear"], ["Native number", 4], ["Native range", 35]] as const) {
    await expect(act(agent, label, "setValue", value)).resolves.toMatchObject({ ok: false })
  }
  expect(changed).not.toHaveBeenCalled()
  expect(allow).not.toHaveBeenCalled()
})

test("redacts numeric and chip values in reads and write errors", async () => {
  const canary = "317249"
  mount(<>
    <Chips changed={vi.fn()} initial={[canary]} secret />
    <div data-agent-secret>
      <Autocomplete.Root defaultValue={canary}>
        <Autocomplete.Input aria-label="Private suggestion" />
      </Autocomplete.Root>
      <NumberField.Root defaultValue={Number(canary)}>
        <NumberField.Input aria-label="Private quantity" />
      </NumberField.Root>
      <Slider.Root defaultValue={Number(canary)} max={500000}>
        <Slider.Label>Private level</Slider.Label><Slider.Value />
        <Slider.Control style={{ minHeight: 20 }}><Slider.Track><Slider.Thumb /></Slider.Track></Slider.Control>
      </Slider.Root>
    </div>
  </>)
  html(`<input data-agent-secret type="number" aria-label="Count" value="${canary}">
    <input data-agent-secret type="range" aria-label="Level" max="500000" value="${canary}">`)
  const agent = createAgent()
  const entries = agent.snapshot()
  expect(entries.map(entry => entry.value)).toEqual(Array(6).fill("[redacted]"))
  const results: unknown[] = [entries, await agent.query({ closed: true })]
  for (const entry of entries) results.push(await act(agent, entry.ref, "setValue", `x${canary}`))
  expect(JSON.stringify(results)).not.toContain(canary)
})

test.each([
  ["de-DE", 4.5, "4,5"],
  ["en-US", 1542.5, "1,542.5"],
  ["fr-FR", 1542.5, "1 542,5"],
  ["ar-EG", 1542.5, "١٬٥٤٢٫٥"],
])("commits a localized NumberField decimal (%s)", async (locale, amount, display) => {
  const committed = vi.fn()
  const root = mount(<NumberField.Root locale={locale} step={0.1} onValueCommitted={committed}>
    <NumberField.Input aria-label="Quantity" />
  </NumberField.Root>)
  const agent = createAgent()
  await expect(act(agent, "Quantity", "setValue", amount)).resolves.toMatchObject({ ok: true, values: { "c1 Quantity": amount } })
  expect(get(root, '[aria-label="Quantity"]')).toHaveProperty("value", display)
  expect(committed.mock.calls.map(([value]) => value)).toEqual([amount])
})

test.each([false, true])("sets a single combobox whose popup-mounted input starts with a filter (opaque ID: %s)", async opaque => {
  const changed = vi.fn()
  function Fruit() {
    const [query, setQuery] = useState("Apple")
    return <Combobox.Root name="fruit" items={["Apple", "Pear"]} defaultValue="Apple" onValueChange={changed}
      filteredItems={query ? [query] : ["Apple", "Pear"]} inputValue={query} onInputValueChange={setQuery}
      itemToStringValue={item => opaque ? `${item}-id` : item}>
      <Combobox.Trigger>Fruit</Combobox.Trigger>
      <Combobox.Portal><Combobox.Positioner><Combobox.Popup aria-label="Fruit">
        <Combobox.Input aria-label="Search fruit" />
        <Combobox.List>{(name: string) => <Combobox.Item key={name} value={name}>{name}</Combobox.Item>}</Combobox.List>
      </Combobox.Popup></Combobox.Positioner></Combobox.Portal>
    </Combobox.Root>
  }
  const root = mount(<form><Fruit /></form>)
  const agent = createAgent()
  expect(agent.snapshot()[0]).toMatchObject({ component: "combobox", label: "Fruit", open: false })
  await expect(act(agent, "Fruit", "setValue", "Pear")).resolves.toMatchObject({ ok: true })
  await expect(act(agent, "Fruit", "setValue", "Pear")).resolves.toMatchObject({ ok: true })
  expect(changed.mock.calls.map(([value]) => value)).toEqual(["Pear"])
  expect(new FormData(get(root, "form") as HTMLFormElement).get("fruit")).toBe(opaque ? "Pear-id" : "Pear")
  expect(agent.snapshot()[0].open).toBe(false)
})

test("expect reports an unreadable Combobox value even when the row matches", async () => {
  const opened = vi.fn()
  mount(<table><tbody><tr><td>Apple</td><td>
    <Combobox.Root name="fruit" items={["Apple", "Pear"]} defaultValue="Pear" onOpenChange={opened}>
      <Combobox.Trigger aria-label="Fruit"><Combobox.Value /></Combobox.Trigger>
      <Combobox.Portal><Combobox.Positioner><Combobox.Popup aria-label="Fruit">
        <Combobox.Input aria-label="Search fruit" />
        <Combobox.List>{(name: string) => <Combobox.Item key={name} value={name}>{name}</Combobox.Item>}</Combobox.List>
      </Combobox.Popup></Combobox.Positioner></Combobox.Portal>
    </Combobox.Root>
  </td></tr></tbody></table>)
  const agent = createAgent()
  await expect(act(agent, "Fruit", "expect", "Apple")).resolves.toMatchObject({
    ok: false, error: { message: "Fruit (c1) has a value that can't be read now. Open it first." },
  })
  expect(opened).not.toHaveBeenCalled()
  await expect(act(agent, "Fruit", "setOpen", true)).resolves.toMatchObject({ ok: true })
  await expect(act(agent, "Fruit", "expect", "Pear")).resolves.toMatchObject({ ok: true })
})

test("expect can check a selected label in a filtered multiple Combobox", async () => {
  mount(<Combobox.Root multiple name="fruit" defaultOpen defaultInputValue="Pe" defaultValue={["Pear", "Plum"]}
    items={["Pear", "Plum"]}>
    <Combobox.Trigger aria-label="Fruit">Fruit</Combobox.Trigger>
    <Combobox.Portal><Combobox.Positioner><Combobox.Popup aria-label="Fruit">
      <Combobox.Input aria-label="Search fruit" />
      <Combobox.List>{(name: string) => <Combobox.Item key={name} value={name}>{name}</Combobox.Item>}</Combobox.List>
    </Combobox.Popup></Combobox.Positioner></Combobox.Portal>
  </Combobox.Root>)
  const option = await waitForPopup('[role=option][aria-selected=true]')
  expect(option.textContent).toBe("Pear")
  expect(get(document, '[aria-label="Search fruit"]')).toHaveProperty("value", "Pe")
  const agent = createAgent()
  expect(agent.snapshot()[0].value).toBeUndefined()
  await expect(act(agent, "Fruit", "expect", "Pear")).resolves.toMatchObject({ ok: true })
  await expect(act(agent, "Fruit", "expect", ["Pear"])).resolves.toMatchObject({
    ok: false, error: { message: "Fruit (c1) has a value that can't be read now." },
  })
})

test("reports a refused close after verifying a popup combobox's opaque value", async () => {
  let closes = 0
  mount(<Combobox.Root items={["Pear"]} itemToStringValue={item => `${item}-id`}
    onOpenChange={(open, details) => { if (!open && ++closes > 1) details.cancel() }}>
    <Combobox.Trigger>Fruit</Combobox.Trigger>
    <Combobox.Portal><Combobox.Positioner><Combobox.Popup aria-label="Fruit">
      <Combobox.Input aria-label="Search fruit" />
      <Combobox.List>{(name: string) => <Combobox.Item key={name} value={name}>{name}</Combobox.Item>}</Combobox.List>
    </Combobox.Popup></Combobox.Positioner></Combobox.Portal>
  </Combobox.Root>)
  const agent = createAgent()
  await expect(act(agent, "Fruit", "setValue", "Pear")).resolves.toMatchObject({
    ok: false, error: { message: expect.stringContaining("The popup is still open.") },
  })
  expect(agent.snapshot()[0].open).toBe(true)
})

test("cleans up a failed search in a popup-mounted combobox", async () => {
  mount(<Combobox.Root items={["Pear"]}>
    <Combobox.Trigger>Fruit</Combobox.Trigger>
    <Combobox.Portal><Combobox.Positioner><Combobox.Popup aria-label="Fruit">
      <Combobox.Input aria-label="Search fruit" />
      <Combobox.Empty>No matches</Combobox.Empty>
      <Combobox.List>{(name: string) => <Combobox.Item key={name} value={name}>{name}</Combobox.Item>}</Combobox.List>
    </Combobox.Popup></Combobox.Positioner></Combobox.Portal>
  </Combobox.Root>)
  const agent = createAgent()
  const result = await act(agent, "Fruit", "setValue", "Mango")
  expect(result).toMatchObject({ ok: false, error: { message: expect.stringContaining('No item "Mango"') } })
  expect(result.error?.message).not.toContain("Search text now")
  expect(agent.snapshot()[0].open).toBe(false)
})

test("selects and clears an option in a combobox with a dialog-mounted input", async () => {
  const changed = vi.fn(), allow = vi.fn((_step: AgentAction) => true)
  mount(<Combobox.Root multiple items={["Apple", "Pear"]} onValueChange={changed}>
    <Combobox.Trigger>Filters</Combobox.Trigger>
    <Combobox.Portal><Combobox.Positioner><Combobox.Popup aria-label="Filters">
      <Combobox.Input aria-label="Search filters" />
      <Combobox.List>{(name: string) => <Combobox.Item key={name} value={name}>{name}</Combobox.Item>}</Combobox.List>
    </Combobox.Popup></Combobox.Positioner></Combobox.Portal>
  </Combobox.Root>)
  const agent = createAgent({ allow })
  expect(agent.snapshot()).toMatchObject([{ component: "combobox", label: "Filters", open: false }])
  await expect(act(agent, "Filters", "setValue", "Pear")).resolves.toMatchObject({ ok: true })
  expect(allow).toHaveBeenCalledTimes(1)
  expect(agent.snapshot()).toMatchObject([{ component: "combobox", label: "Filters", open: true, value: ["Pear"], items: [item("Apple"), item("Pear")] }])
  await expect(act(agent, "Filters", "setValue", [])).resolves.toMatchObject({ ok: true })
  expect(allow.mock.calls.map(([{ action, args }]) => ({ action, args }))).toEqual([
    { action: "setValue", args: ["Pear"] }, { action: "setValue", args: [[]] },
  ])
  await expect(act(agent, "Filters", "setOpen", false)).resolves.toMatchObject({ ok: true })
  expect(agent.snapshot()).toMatchObject([{ open: false, value: [] }])
  expect(changed.mock.calls.map(([value]) => value)).toEqual([["Pear"], []])
})

test("fails before Save when adding to a chipless multiple picker drops an existing choice", async () => {
  const saved = vi.fn()
  function LastOnly() {
    const [value, setValue] = useState(["Apple"])
    return <><Combobox.Root multiple items={["Apple", "Pear"]} value={value}
      onValueChange={next => setValue(next.slice(-1))}>
      <Combobox.Trigger>Fruits</Combobox.Trigger>
      <Combobox.Portal><Combobox.Positioner><Combobox.Popup aria-label="Fruits">
        <Combobox.Input aria-label="Filter fruits" />
        <Combobox.List>{(name: string) => <Combobox.Item key={name} value={name}>{name}</Combobox.Item>}</Combobox.List>
      </Combobox.Popup></Combobox.Positioner></Combobox.Portal>
    </Combobox.Root><button onClick={saved}>Save</button></>
  }
  mount(<LastOnly />)
  const agent = createAgent()
  await expect(act(agent, "Fruits", "setOpen", true)).resolves.toMatchObject({ ok: true })
  expect(agent.snapshot()[0].value).toEqual(["Apple"])
  const result = await agent.act({ steps: [
    { ref: "Fruits", action: "setValue", args: ["Pear"] }, { ref: "Save", action: "press" },
  ] })
  expect(agent.snapshot()[0].value).toEqual(["Pear"])
  expect(result).toMatchObject({ ok: false, error: { step: 0 } })
  expect(saved).not.toHaveBeenCalled()
})

test("refuses a chipless addition if the chosen option loses its selected state during approval", async () => {
  const changed = vi.fn()
  mount(<Combobox.Root multiple defaultOpen defaultValue={["Apple"]} items={["Apple", "Pear"]} onValueChange={changed}>
    <Combobox.Input aria-label="Fruits" />
    <Combobox.Portal><Combobox.Positioner><Combobox.Popup>
      <Combobox.List>{(name: string) => <Combobox.Item key={name} value={name}>{name}</Combobox.Item>}</Combobox.List>
    </Combobox.Popup></Combobox.Positioner></Combobox.Portal>
  </Combobox.Root>)
  await waitForPopup('[role="option"][aria-selected="false"]')
  const allow = vi.fn(() => {
    get(document, '[role="option"][aria-selected="false"]').removeAttribute("aria-selected")
    return true
  })
  const agent = createAgent({ allow })
  await expect(act(agent, "Fruits", "setValue", "Pear")).resolves.toMatchObject({ ok: false })
  expect(allow).toHaveBeenCalledTimes(1)
  expect(changed).not.toHaveBeenCalled()
  expect(agent.snapshot()[0].value).toEqual(["Apple"])
})

test("fails a chipless addition that rolls back after the first verification", async () => {
  function Fruit() {
    const [value, setValue] = useState(["Apple"])
    return <Combobox.Root multiple defaultOpen value={value} items={["Apple", "Pear"]} onValueChange={next => {
      setValue(next)
      requestAnimationFrame(() => requestAnimationFrame(() => flushSync(() => setValue(["Apple"]))))
    }}>
      <Combobox.Input aria-label="Fruits" />
      <Combobox.Portal><Combobox.Positioner><Combobox.Popup>
        <Combobox.List>{(name: string) => <Combobox.Item key={name} value={name}>{name}</Combobox.Item>}</Combobox.List>
      </Combobox.Popup></Combobox.Positioner></Combobox.Portal>
    </Combobox.Root>
  }
  mount(<Fruit />)
  await waitForPopup('[role="option"]')
  const agent = createAgent()
  await expect(act(agent, "Fruits", "setValue", "Pear")).resolves.toMatchObject({ ok: false, error: {
    message: expect.stringContaining("didn't take"),
  } })
  expect(agent.snapshot()[0].value).toEqual(["Apple"])
})

test("adds a visible option only once in a chipless multiple Combobox with an outside input", async () => {
  const changed = vi.fn(), allow = vi.fn((_step: AgentAction) => true)
  mount(<Combobox.Root multiple items={["Apple", "Pear", "Plum"]} defaultValue={["Apple"]} onValueChange={changed}>
    <Combobox.Input aria-label="Fruits" />
    <Combobox.Portal><Combobox.Positioner><Combobox.Popup>
      <Combobox.List>{(name: string) => <Combobox.Item key={name} value={name}>{name}</Combobox.Item>}</Combobox.List>
    </Combobox.Popup></Combobox.Positioner></Combobox.Portal>
  </Combobox.Root>)
  const agent = createAgent({ allow })
  const attempts = []
  for (let i = 0; i < 3; i++) {
    const result = await act(agent, "Fruits", "setValue", "Pear")
    attempts.push({ ok: result.ok, error: result.error, changes: changed.mock.calls.length, approvals: allow.mock.calls.length })
  }
  expect(attempts).toEqual([1, 1, 1].map(approvals => ({ ok: true, error: undefined, changes: 1, approvals })))
  expect(changed.mock.calls.map(([value]) => value)).toEqual([["Apple", "Pear"]])
  expect(allow.mock.calls.map(([{ action, args }]) => ({ action, args }))).toEqual([{ action: "setValue", args: ["Pear"] }])
  expect(agent.snapshot()[0]).toMatchObject({ value: ["Apple", "Pear"], open: true })
  expect(agent.snapshot()[0].actions).toEqual(["setValue", "setOpen"])
  await expect(act(agent, "Fruits", "setValue", [])).resolves.toMatchObject({ ok: false })
  await expect(act(agent, "Fruits", "clear")).resolves.toMatchObject({ ok: false })
  expect(changed.mock.calls.map(([value]) => value)).toEqual([["Apple", "Pear"]])
})

test("opening a combobox in a shared ARIA group leaves its sibling closed", async () => {
  const first = vi.fn(), second = vi.fn()
  const root = mount(<div role="group" aria-label="Filters">
    {([["First", first], ["Second", second]] as const).map(([label, opened]) =>
      <div key={label}><Combobox.Root items={["Apple", "Pear"]} onOpenChange={opened}>
        <div><Combobox.Input aria-label={label} /><Combobox.Trigger>Open {label}</Combobox.Trigger></div>
        <Combobox.Portal><Combobox.Positioner><Combobox.Popup>
          <Combobox.List>{(name: string) => <Combobox.Item key={name} value={name}>{name}</Combobox.Item>}</Combobox.List>
        </Combobox.Popup></Combobox.Positioner></Combobox.Portal>
      </Combobox.Root></div>)}
  </div>)
  const agent = createAgent()
  await expect(act(agent, "Second", "setOpen", true)).resolves.toMatchObject({ ok: true })
  expect(first).not.toHaveBeenCalled()
  expect(second.mock.calls.map(([open]) => open)).toEqual([true])
  expect(get(root, 'input[aria-label="First"]').getAttribute("aria-expanded")).toBe("false")
  expect(agent.snapshot()).toContainEqual(expect.objectContaining({ label: "Second", open: true }))
})

test("a single-value combobox inside a toolbar reads and clears its selection", async () => {
  const changed = vi.fn()
  const root = mount(<form><div role="toolbar">
    <Combobox.Root name="fruit" items={["Apple", "Pear"]} defaultValue="Apple" onValueChange={changed}>
      <Combobox.Input aria-label="Fruit" />
      <Combobox.Portal><Combobox.Positioner><Combobox.Popup>
        <Combobox.List>{(name: string) => <Combobox.Item key={name} value={name}>{name}</Combobox.Item>}</Combobox.List>
      </Combobox.Popup></Combobox.Positioner></Combobox.Portal>
    </Combobox.Root>
  </div></form>)
  const agent = createAgent()
  expect(agent.snapshot()[0].value).toBe("Apple")
  await expect(act(agent, "Fruit", "clear")).resolves.toMatchObject({ ok: true })
  expect(new FormData(get(root, "form") as HTMLFormElement).get("fruit")).toBe("")
  expect(changed.mock.calls.map(([value]) => value)).toEqual([null])
})

test("discovers an initially empty chip combobox on the first write", async () => {
  const changed = vi.fn()
  mount(<Chips changed={changed} initial={[]} />)
  const agent = createAgent()
  await expect(act(agent, "Fruits", "setValue", "Pear")).resolves.toMatchObject({ ok: true })
  expect(changed.mock.calls.map(([value]) => value)).toEqual([["Pear"]])
  expect(agent.snapshot()[0]).toMatchObject({ value: ["Pear"] })
})

test("checks serialized combobox selection as well as display text before pressing Save", async () => {
  const save = vi.fn(), changed = vi.fn()
  const root = mount(<>
    <Combobox.Root items={[{ id: "apple-id", label: "Apple" }, { id: "pear-id", label: "Pear" }]}
      itemToStringValue={item => item.id} itemToStringLabel={item => item.label} onValueChange={changed}>
      <Combobox.Input aria-label="Fruit" />
      <Combobox.Portal><Combobox.Positioner><Combobox.Popup>
        <Combobox.List>{(fruit: { id: string; label: string }) =>
          <Combobox.Item key={fruit.id} value={fruit}>{fruit.label}</Combobox.Item>
        }</Combobox.List>
      </Combobox.Popup></Combobox.Positioner></Combobox.Portal>
    </Combobox.Root>
    <button onClick={save}>Save</button>
  </>)
  const form = get(root, 'input[aria-hidden=true]') as HTMLInputElement
  const allow = vi.fn((step: { action: string }) => {
    if (step.action === "press") form.value = "apple-id"
    return true
  })
  const agent = createAgent({ allow })
  await expect(act(agent, "Fruit", "setValue", "pear")).resolves.toMatchObject({ ok: true })
  expect(form.value).toBe("pear-id")
  await expect(act(agent, "Fruit", "setValue", "pear")).resolves.toMatchObject({ ok: true })
  expect(allow).toHaveBeenCalledTimes(1)
  expect(changed).toHaveBeenCalledTimes(1)
  const result = await agent.act({ steps: [
    { ref: "Fruit", action: "setValue", args: ["pear"] },
    { ref: "Save", action: "press" },
  ] })
  expect(result).toMatchObject({ ok: false, error: { step: 0, message: expect.stringContaining("didn't last") } })
  expect(save).not.toHaveBeenCalled()
})

test("does not mistake a closed combobox query for a committed option", async () => {
  const changed = vi.fn()
  mount(<Combobox.Root open={false} defaultValue="Apple" items={["Apple", "Pear"]} onValueChange={changed}>
    <Combobox.Input aria-label="Fruit" />
    <Combobox.Portal><Combobox.Positioner><Combobox.Popup>
      <Combobox.List>{(name: string) => <Combobox.Item key={name} value={name}>{name}</Combobox.Item>}</Combobox.List>
    </Combobox.Popup></Combobox.Positioner></Combobox.Portal>
  </Combobox.Root>)
  const agent = createAgent()
  await expect(act(agent, "Fruit", "setValue", "Pear")).resolves.toMatchObject({ ok: false })
  await expect(act(agent, "Fruit", "setValue", "Pear")).resolves.toMatchObject({ ok: false })
  expect(changed).not.toHaveBeenCalled()
})

test("commits an option already present as a closed combobox query", async () => {
  const changed = vi.fn()
  mount(<Combobox.Root defaultValue="Apple" defaultInputValue="Pear" items={["Apple", "Pear"]} onValueChange={changed}>
    <Combobox.Input aria-label="Fruit" />
    <Combobox.Portal><Combobox.Positioner><Combobox.Popup>
      <Combobox.List>{(name: string) => <Combobox.Item key={name} value={name}>{name}</Combobox.Item>}</Combobox.List>
    </Combobox.Popup></Combobox.Positioner></Combobox.Portal>
  </Combobox.Root>)
  const agent = createAgent()
  expect(agent.snapshot()[0]).toMatchObject({ open: false, value: "Pear" })
  await expect(act(agent, "Fruit", "setValue", "Pear")).resolves.toMatchObject({ ok: true })
  expect(changed.mock.calls.map(([value]) => value)).toEqual(["Pear"])
})

test.each(["refused", "removed", "approved"] as const)("asks before filtering away a marked single combobox selection (%s)", async approval => {
  const changed = vi.fn(), typed = vi.fn()
  mount(<Combobox.Root defaultOpen defaultValue="Apple" items={["Apple", "Pear"]}
    onValueChange={changed} onInputValueChange={typed}>
    <Combobox.Input aria-label="Fruit" />
    <Combobox.Portal><Combobox.Positioner><Combobox.Popup>
      <Combobox.List>{(name: string) => <Combobox.Item key={name} value={name}
        data-agent-confirm={name === "Apple" ? "Replace Apple" : undefined}>{name}</Combobox.Item>}</Combobox.List>
    </Combobox.Popup></Combobox.Positioner></Combobox.Portal>
  </Combobox.Root>)
  const selected = await waitForPopup('[role=option][aria-selected="true"]')
  const allow = vi.fn((action: AgentAction) => {
    if (action.confirm && approval === "removed") selected.removeAttribute("data-agent-confirm")
    return approval !== "refused" || !action.confirm
  })
  const agent = createAgent({ allow })
  if (approval === "approved") {
    await expect(act(agent, "Fruit", "setValue", "Pear")).resolves.toMatchObject({ ok: true })
    expect(changed.mock.calls.map(([value]) => value)).toEqual(["Pear"])
  } else {
    const message = approval === "removed" ? 'Needs a person: "Replace Apple". Ask them to make this change themselves.'
      : 'The person said no to "Replace Apple".'
    await rejectStep(agent, message, "Fruit", "setValue", "Pear")
    expect(typed).not.toHaveBeenCalled()
    expect(changed).not.toHaveBeenCalled()
    expect(agent.snapshot()[0]).toMatchObject({ open: true, value: "Apple" })
  }
  expect(allow).toHaveBeenCalledWith(expect.objectContaining({ action: "setValue", args: ["Pear"], confirm: "Replace Apple" }), expect.anything())
})

test.each([false, true])("refuses a popup combobox write if its input is removed during approval (marked: %s)", async marked => {
  const changed = vi.fn()
  let close!: () => void
  function Fruit() {
    const [open, setOpen] = useState(true)
    close = () => flushSync(() => setOpen(false))
    return <Combobox.Root open={open} defaultValue="Apple" items={["Apple", "Pear"]} filteredItems={["Apple"]} onValueChange={changed}>
      <Combobox.Trigger>Fruit</Combobox.Trigger>
      <Combobox.Portal><Combobox.Positioner><Combobox.Popup aria-label="Fruit">
        <Combobox.Input aria-label="Search fruit" />
        <Combobox.List>{(name: string) => <Combobox.Item key={name} value={name}
          data-agent-confirm={marked ? "Replace Apple" : undefined}>{name}</Combobox.Item>}</Combobox.List>
      </Combobox.Popup></Combobox.Positioner></Combobox.Portal>
    </Combobox.Root>
  }
  mount(<Fruit />)
  await waitForPopup('[role="option"]')
  const allow = vi.fn(() => {
    close()
    return true
  })
  const agent = createAgent({ allow })
  await expect(act(agent, "Fruit", "setValue", "Pear")).resolves.toMatchObject({ ok: false,
    error: { message: expect.stringContaining(marked ? 'Needs a person: "Replace Apple"' : "isn't available") } })
  expect(allow).toHaveBeenCalledTimes(1)
  expect(changed).not.toHaveBeenCalled()
  expect(agent.snapshot()[0].open).toBe(false)
})

test("asks again before a typed option with its own confirmation", async () => {
  const changed = vi.fn(), allow = vi.fn().mockReturnValueOnce(true).mockReturnValueOnce(false)
  mount(<Combobox.Root items={["Apple", "Pear"]} onValueChange={changed}>
    <Combobox.Input aria-label="Fruit" />
    <Combobox.Portal><Combobox.Positioner><Combobox.Popup>
      <Combobox.List>{(name: string) => <Combobox.Item key={name} value={name} data-agent-confirm="Choose fruit">{name}</Combobox.Item>}</Combobox.List>
    </Combobox.Popup></Combobox.Positioner></Combobox.Portal>
  </Combobox.Root>)
  const agent = createAgent({ allow })
  await rejectStep(agent, 'The person said no to "Choose fruit".', "Fruit", "setValue", "Pear")
  expect(allow.mock.calls.map(([step]) => step)).toEqual([
    expect.objectContaining({ action: "setValue", args: ["Pear"] }),
    expect.objectContaining({ action: "setValue", args: ["Pear"], confirm: "Choose fruit" }),
  ])
  expect(changed).not.toHaveBeenCalled()
  expect(agent.snapshot()[0]).toMatchObject({ value: "", open: false })
})

test.each(["number", "range"] as const)("rechecks a native %s before the next press", async type => {
  const root = html(`<input type="${type}" aria-label="Amount" value="20"><button>Save</button>`)
  const input = get(root, 'input[aria-label="Amount"]') as HTMLInputElement
  const save = vi.fn()
  get(root, "button").addEventListener("click", save)
  const agent = createAgent({ allow: step => {
    if (step.action === "press") input.value = "20"
    return true
  } })
  const result = await agent.act({ steps: [
    { ref: "Amount", action: "setValue", args: [35] },
    { ref: "Save", action: "press" },
  ] })
  expect(result).toMatchObject({ ok: false, error: { step: 0, message: expect.stringContaining("didn't last") } })
  expect(save).not.toHaveBeenCalled()
})

test("commits two consecutive NumberField steps before a press", async () => {
  const committed = vi.fn(), saved = vi.fn()
  mount(<>
    <NumberField.Root defaultValue={2} onValueCommitted={committed}><NumberField.Input aria-label="Quantity" /></NumberField.Root>
    <button onClick={saved}>Save</button>
  </>)
  const agent = createAgent()
  await expect(agent.act({ steps: [
    { ref: "Quantity", action: "setValue", args: [3] },
    { ref: "Quantity", action: "setValue", args: [4] },
    { ref: "Save", action: "press" },
  ] })).resolves.toMatchObject({ ok: true, values: { "c1 Quantity": 4 } })
  expect(committed.mock.calls.map(([value]) => value)).toEqual([3, 4])
  expect(saved).toHaveBeenCalledTimes(1)
})

test("validates combobox arguments and opens with ArrowDown when there is no separate trigger", async () => {
  const changed = vi.fn()
  mount(<Combobox.Root items={["Apple", "Pear"]} onValueChange={changed}>
    <Combobox.Input aria-label="Fruit" />
    <Combobox.Portal><Combobox.Positioner><Combobox.Popup>
      <Combobox.List>{(name: string) => <Combobox.Item key={name} value={name}>{name}</Combobox.Item>}</Combobox.List>
    </Combobox.Popup></Combobox.Positioner></Combobox.Portal>
  </Combobox.Root>)
  const agent = createAgent()
  await rejectStep(agent, 'setOpen on Fruit (c1) takes true or false, not "true".', "Fruit", "setOpen", "true")
  await rejectStep(agent, 'setValue on Fruit (c1) takes text, not [1].', "Fruit", "setValue", [1])
  await rejectStep(agent, "setValue on Fruit (c1) takes one item, not a list.", "Fruit", "setValue", ["Pear"])
  await expect(act(agent, "Fruit", "setOpen", true)).resolves.toMatchObject({ ok: true })
  expect(agent.snapshot()[0]).toMatchObject({ open: true, items: [item("Apple"), item("Pear")] })
  await expect(act(agent, "Fruit", "setOpen", false)).resolves.toMatchObject({ ok: true })
  expect(changed).not.toHaveBeenCalled()
})

test("fails when a controlled combobox refuses to open", async () => {
  const opened = vi.fn()
  mount(<Combobox.Root open={false} items={["Pear"]} onOpenChange={opened}>
    <Combobox.Input aria-label="Fruit" />
    <Combobox.Portal><Combobox.Positioner><Combobox.Popup>
      <Combobox.List>{(name: string) => <Combobox.Item key={name} value={name}>{name}</Combobox.Item>}</Combobox.List>
    </Combobox.Popup></Combobox.Positioner></Combobox.Portal>
  </Combobox.Root>)
  const agent = createAgent()
  await expect(act(agent, "Fruit", "setOpen", true)).resolves.toMatchObject({ ok: false })
  expect(opened).toHaveBeenCalledTimes(1)
  expect(agent.snapshot()[0].open).toBe(false)
})

test("restores the search text after a miss in a person-opened combobox", async () => {
  const changed = vi.fn()
  mount(components.combobox(changed, vi.fn()))
  const agent = createAgent()
  await expect(act(agent, "Fruit", "setOpen", true)).resolves.toMatchObject({ ok: true })
  expect(agent.snapshot()[0]).toMatchObject({ open: true, value: "" })
  await expect(act(agent, "Fruit", "setValue", "Mango")).resolves.toMatchObject({ ok: false })
  expect(agent.snapshot()[0]).toMatchObject({ open: true, value: "", items: [item("Apple"), item("Pear")] })
  expect(changed.mock.calls.map(([value]) => value)).toEqual([null])
})

test("reports a combobox search that the app refuses to restore", async () => {
  const canary = "could-not-restore"
  mount(<Combobox.Root defaultOpen items={["Pear"]} onInputValueChange={(value, details) => {
    if (!value) details.cancel()
  }}>
    <Combobox.Input aria-label="Fruit" />
    <Combobox.Portal><Combobox.Positioner><Combobox.Popup>
      <Combobox.Empty>No matches</Combobox.Empty>
      <Combobox.List>{(name: string) => <Combobox.Item key={name} value={name}>{name}</Combobox.Item>}</Combobox.List>
    </Combobox.Popup></Combobox.Positioner></Combobox.Portal>
  </Combobox.Root>)
  await waitForPopup('[role="option"]')
  const agent = createAgent()
  await expect(act(agent, "Fruit", "setValue", canary)).resolves.toMatchObject({ ok: false,
    error: { message: expect.stringContaining(`Search text now: "${canary}".`) } })
  expect(agent.snapshot()[0]).toMatchObject({ open: true, value: canary })
})

test("keeps a committed option when restoring a blank combobox search would clear it", async () => {
  const changed = vi.fn()
  const root = mount(<form><Combobox.Root defaultOpen defaultValue="Apple" defaultInputValue="" name="fruit"
    items={["Apple", "Pear"]} onValueChange={changed}>
    <Combobox.Input aria-label="Fruit" />
    <Combobox.Portal><Combobox.Positioner><Combobox.Popup>
      <Combobox.Empty>No matches</Combobox.Empty>
      <Combobox.List>{(name: string) => <Combobox.Item key={name} value={name}>{name}</Combobox.Item>}</Combobox.List>
    </Combobox.Popup></Combobox.Positioner></Combobox.Portal>
  </Combobox.Root></form>)
  await waitForPopup('[role="option"]')
  const agent = createAgent()
  expect(agent.snapshot()[0].value).toBe("")
  await expect(act(agent, "Fruit", "setValue", "Mango")).resolves.toMatchObject({
    ok: false, error: { message: expect.stringContaining('Search text now: "Mango".') },
  })
  expect(new FormData(get(root, "form") as HTMLFormElement).get("fruit")).toBe("Apple")
  expect(changed).not.toHaveBeenCalled()
})

test("reports the original combobox error if the app also refuses to close the popup", async () => {
  const changed = vi.fn()
  mount(<Combobox.Root items={["Pear"]} onValueChange={changed} onOpenChange={(open, details) => { if (!open) details.cancel() }}>
    <Combobox.Input aria-label="Fruit" />
    <Combobox.Portal><Combobox.Positioner><Combobox.Popup>
      <Combobox.Empty>No matches</Combobox.Empty>
      <Combobox.List>{(name: string) => <Combobox.Item key={name} value={name}>{name}</Combobox.Item>}</Combobox.List>
    </Combobox.Popup></Combobox.Positioner></Combobox.Portal>
  </Combobox.Root>)
  const agent = createAgent()
  await expect(act(agent, "Fruit", "setValue", "Mango")).resolves.toMatchObject({ ok: false,
    error: { message: expect.stringMatching(/No item "Mango".*popup is still open/) } })
  expect(changed.mock.calls.map(([value]) => value)).toEqual([null])
})

test("refuses ambiguous or disabled combobox options and closes what it opened", async () => {
  const changed = vi.fn()
  mount(<Combobox.Root items={["Pear", "pear", "Plum"]} onValueChange={changed}>
    <Combobox.Input aria-label="Fruit" />
    <Combobox.Portal><Combobox.Positioner><Combobox.Popup>
      <Combobox.List>{(name: string) => <Combobox.Item key={name} value={name} disabled={name === "Plum"}>{name}</Combobox.Item>}</Combobox.List>
    </Combobox.Popup></Combobox.Positioner></Combobox.Portal>
  </Combobox.Root>)
  const agent = createAgent()
  await expect(act(agent, "Fruit", "setValue", "pear")).resolves.toMatchObject({ ok: false, error: { message: expect.stringContaining("names 2 items") } })
  await expect(act(agent, "Fruit", "setValue", "Plum")).resolves.toMatchObject({ ok: false, error: { message: expect.stringContaining("disabled") } })
  expect(agent.snapshot()[0]).toMatchObject({ open: false, value: "" })
  expect(changed).not.toHaveBeenCalled()
})

test.each(["number", "range"] as const)("rejects a native %s change reverted on a frame", async type => {
  const root = html(`<input type="${type}" aria-label="Amount" value="20">`)
  const input = get(root, "input") as HTMLInputElement
  const changed = vi.fn(() => requestAnimationFrame(() => { input.value = "20" }))
  input.addEventListener("input", changed)
  const agent = createAgent()
  await expect(act(agent, "Amount", "setValue", 35)).resolves.toMatchObject({ ok: false, values: { "c1 Amount": 20 } })
  expect(changed).toHaveBeenCalledTimes(1)
})

test("reports a slider change made while its bridge write waits for approval", async () => {
  const root = html('<input type="range" aria-label="Level" value="20">')
  const input = get(root, "input") as HTMLInputElement
  const changed = vi.fn()
  input.addEventListener("input", changed)
  const agent = createAgent({ allow: () => { input.value = "30"; return true } })
  await rejectStep(agent, "setValue on Level (c1) took 30, not 35. It is 30 now.", "Level", "setValue", 35)
  expect(changed).not.toHaveBeenCalled()
})

test("treats a clipped, group-linked native range as a slider", async () => {
  const root = html(`<div data-rac data-orientation="horizontal" role="group" id="range" aria-label="Hue">
    <input type="range" aria-labelledby="range" min="0" max="360" step="any" value="220"
      style="clip-path:inset(50%);pointer-events:none">
  </div>`)
  const changed = vi.fn()
  root.addEventListener("input", changed)
  const agent = createAgent()
  expect(agent.snapshot()[0]).toMatchObject({ component: "slider", label: "Hue", value: 220, step: "any" })
  await expect(act(agent, "Hue", "setValue", 240)).resolves.toMatchObject({ ok: true })
  expect(changed).toHaveBeenCalledTimes(1)
})

test("omits a submenu linked from its trigger by aria-controls alone", () => {
  html(`<div role="menu" aria-label="Main"><div role="menuitem" aria-haspopup="menu" aria-controls="sub">More</div></div>
    <div role="menu" id="sub"><div role="menuitem">Nested</div></div>`)
  expect(createAgent().snapshot().filter(entry => entry.component === "menu")).toMatchObject([{ label: "Main" }])
})

test("leaves a submenu and incomplete number or combobox companion markup out of new drivers", async () => {
  html(`<div role="menu"><div role="menuitem" id="more" aria-haspopup="menu">More</div></div>
    <div role="menu" aria-labelledby="more"><div role="menuitem">Nested</div></div>
    <input aria-roledescription="Number field" aria-label="No companion">
    <button role="combobox" aria-haspopup="dialog">Other chooser</button>`)
  const agent = createAgent()
  expect(agent.snapshot().map(entry => entry.component)).toEqual(["menu", "dialog"])
})

test.each(["inside", "on"] as const)("opens with the input beside a link trigger and refuses chip removal %s a link", async placement => {
  const opened = vi.fn(), changed = vi.fn(), followed = vi.fn((event: React.MouseEvent) => event.preventDefault())
  mount(<Combobox.Root multiple items={["Pear"]} defaultValue={["Pear"]} onOpenChange={opened} onValueChange={changed}>
    <Combobox.InputGroup>
      <Combobox.Chips><Combobox.Chip>Pear
        <Combobox.ChipRemove nativeButton={false} render={<a href="#remove" onClick={followed} />} />
      </Combobox.Chip><Combobox.Input aria-label="Fruit" /></Combobox.Chips>
      {placement === "inside"
        ? <a href="#open" onClick={followed}><Combobox.Trigger>Show fruits</Combobox.Trigger></a>
        : <Combobox.Trigger nativeButton={false} render={<a href="#open" onClick={followed} />}>Show fruits</Combobox.Trigger>}
    </Combobox.InputGroup>
    <Combobox.Portal><Combobox.Positioner><Combobox.Popup>
      <Combobox.List>{(name: string) => <Combobox.Item key={name} value={name}>{name}</Combobox.Item>}</Combobox.List>
    </Combobox.Popup></Combobox.Positioner></Combobox.Portal>
  </Combobox.Root>)
  const agent = createAgent()
  await expect(act(agent, "Fruit", "clear")).resolves.toMatchObject({ ok: false })
  // An outside trigger is never clicked: nothing ties a closed one to this combobox (§5).
  await expect(act(agent, "Fruit", "setOpen", true)).resolves.toMatchObject({ ok: true })
  expect(opened.mock.calls.map(([open]) => open)).toEqual([true])
  expect(changed).not.toHaveBeenCalled()
  expect(followed).not.toHaveBeenCalled()
  expect(agent.snapshot()[0]).toMatchObject({ component: "combobox", value: ["Pear"], open: true })
})

test("refuses a link used as a combobox trigger with a popup-mounted input", async () => {
  const followed = vi.fn((event: React.MouseEvent) => event.preventDefault())
  const opened = vi.fn()
  mount(<Combobox.Root items={["Pear"]} onOpenChange={opened}>
    <Combobox.Trigger nativeButton={false} render={<a href="#open" onClick={followed} />}>Fruit</Combobox.Trigger>
    <Combobox.Portal><Combobox.Positioner><Combobox.Popup aria-label="Fruit">
      <Combobox.Input aria-label="Search fruit" />
      <Combobox.List>{(name: string) => <Combobox.Item key={name} value={name}>{name}</Combobox.Item>}</Combobox.List>
    </Combobox.Popup></Combobox.Positioner></Combobox.Portal>
  </Combobox.Root>)
  const agent = createAgent()
  await expect(act(agent, "Fruit", "setOpen", true)).resolves.toMatchObject({ ok: false })
  expect(followed).not.toHaveBeenCalled()
  expect(opened).not.toHaveBeenCalled()
})

test("refuses a navigation link used as a combobox option", async () => {
  const changed = vi.fn(), followed = vi.fn()
  mount(<Combobox.Root items={["Pear"]} onValueChange={changed}>
    <Combobox.Input aria-label="Fruit" />
    <Combobox.Portal><Combobox.Positioner><Combobox.Popup>
      <Combobox.List>{(name: string) => <Combobox.Item key={name} value={name} render={<a href="#pear" onClick={followed} />}>{name}</Combobox.Item>}</Combobox.List>
    </Combobox.Popup></Combobox.Positioner></Combobox.Portal>
  </Combobox.Root>)
  const agent = createAgent()
  await expect(act(agent, "Fruit", "setValue", "Pear")).resolves.toMatchObject({ ok: false })
  expect(followed).not.toHaveBeenCalled()
  expect(changed).not.toHaveBeenCalled()
  expect(agent.snapshot()[0].open).toBe(false)
})

test.each([false, true])("lists link-backed combobox options only as items (secret: %s)", async secret => {
  mount(<Combobox.Root defaultOpen items={["Private pear"]}>
    <Combobox.Input aria-label="Fruit" data-agent-secret={secret ? "" : undefined} />
    <Combobox.Portal><Combobox.Positioner><Combobox.Popup>
      <Combobox.List>{(name: string) => <Combobox.Item key={name} value={name}
        render={<a href="#pear" />}>{name}</Combobox.Item>}</Combobox.List>
    </Combobox.Popup></Combobox.Positioner></Combobox.Portal>
  </Combobox.Root>)
  await waitForPopup("[role=listbox]")
  const agent = createAgent()
  expect(await agent.query({ kind: "link" })).toEqual([])
  const snapshot = agent.snapshot()
  expect(snapshot).toHaveLength(1)
  expect(snapshot[0].items).toEqual(secret ? undefined : [item("Private pear")])
  const byText = await agent.query({ text: "Private pear" })
  if (secret) expect(byText).toEqual([])
  else expect(byText).toMatchObject([{ component: "combobox", items: [item("Private pear")] }])
})

test.each([false, true])("lists a public combobox popup footer link on its own (secret: %s)", async secret => {
  const followed = vi.fn((event: { preventDefault(): void }) => event.preventDefault())
  mount(<Combobox.Root defaultOpen items={["Pear"]}>
    <Combobox.Trigger data-agent-secret={secret ? "" : undefined}>Fruit</Combobox.Trigger>
    <Combobox.Portal><Combobox.Positioner><Combobox.Popup aria-label="Fruit">
      <Combobox.Input aria-label="Search fruit" />
      <Combobox.List>{(name: string) => <Combobox.Item key={name} value={name}>{name}</Combobox.Item>}</Combobox.List>
      <a href="#manage" onClick={followed}>Manage fruits</a>
    </Combobox.Popup></Combobox.Positioner></Combobox.Portal>
  </Combobox.Root>)
  await waitForPopup('[role="listbox"]')
  const agent = createAgent()
  const link = { component: "link", label: "Manage fruits", actions: ["press"] }
  const snapshot = agent.snapshot()
  expect(snapshot.some(entry => entry.component === "links" && entry.more === 1)).toBe(!secret)
  expect(await agent.query({ kind: "link" })).toMatchObject(secret ? [] : [link])
  expect(await agent.query({ text: "Manage fruits" })).toMatchObject(secret ? [] : [link])
  await expect(act(agent, "Manage fruits", "press")).resolves.toMatchObject({ ok: !secret })
  expect(followed).toHaveBeenCalledTimes(secret ? 0 : 1)
})

test("keeps a secret combobox link out of its surrounding dialog's listing", async () => {
  html(`<div role="dialog" aria-label="Filters">
    <input role="combobox" aria-haspopup="listbox" aria-expanded="true" aria-controls="secret-fruit"
      aria-label="Fruit" data-agent-secret>
    <input type="text" aria-hidden="true" tabindex="-1">
    <div role="listbox" id="secret-fruit"><a role="option" href="#pear">Private pear</a></div>
  </div>`)
  const snapshot = createAgent().snapshot()
  expect(snapshot.map(entry => entry.component)).toEqual(["dialog", "combobox"])
  expect(JSON.stringify(snapshot)).not.toContain("Private pear")
})

test("refuses chip removal when the chip has no remove control", async () => {
  const changed = vi.fn()
  mount(<Combobox.Root multiple defaultValue={["Pear"]} onValueChange={changed}>
    <Combobox.Chips><Combobox.Chip>Pear</Combobox.Chip><Combobox.Input aria-label="Fruit" /></Combobox.Chips>
  </Combobox.Root>)
  const agent = createAgent()
  await expect(act(agent, "Fruit", "clear")).resolves.toMatchObject({ ok: false, values: { "c1 Fruit": ["Pear"] } })
  expect(changed).not.toHaveBeenCalled()
})

test("refuses to clear a combobox with a private selected option", async () => {
  const changed = vi.fn()
  mount(<Combobox.Root multiple defaultValue={["Private option"]} items={["Private option", "Pear"]} onValueChange={changed}>
    <Combobox.Trigger>Filters</Combobox.Trigger>
    <Combobox.Portal><Combobox.Positioner><Combobox.Popup aria-label="Filters">
      <Combobox.Input aria-label="Search filters" />
      <Combobox.List>{(name: string) => <Combobox.Item key={name} value={name} data-agent-secret={name === "Private option" || undefined}>{name}</Combobox.Item>}</Combobox.List>
    </Combobox.Popup></Combobox.Positioner></Combobox.Portal>
  </Combobox.Root>)
  const agent = createAgent()
  await expect(act(agent, "Filters", "setValue", ["Pear"])).resolves.toMatchObject({ ok: false, error: { message: expect.stringContaining("takes one item") } })
  await expect(act(agent, "Filters", "setOpen", true)).resolves.toMatchObject({ ok: true })
  const before = agent.snapshot()
  const result = await act(agent, "Filters", "clear")
  expect(result.ok).toBe(false)
  expect(JSON.stringify([before, result])).not.toContain("Private option")
  expect(changed).not.toHaveBeenCalled()
})

test("reports an unreadable selection when a popup omits the selected option", async () => {
  const changed = vi.fn()
  mount(<Combobox.Root multiple defaultValue={["Pear"]} items={["Apple"]} onValueChange={changed}>
    <Combobox.Trigger>Filters</Combobox.Trigger>
    <Combobox.Portal><Combobox.Positioner><Combobox.Popup aria-label="Filters">
      <Combobox.Input aria-label="Search filters" />
      <Combobox.List>{(name: string) => <Combobox.Item key={name} value={name}>{name}</Combobox.Item>}</Combobox.List>
    </Combobox.Popup></Combobox.Positioner></Combobox.Portal>
  </Combobox.Root>)
  const agent = createAgent()
  // clear is listed once an open list has shown the picker is multiple.
  await expect(agent.act({ steps: [{ ref: "Filters", action: "setOpen", args: [true] }, { ref: "Filters", action: "setOpen", args: [false] }] }))
    .resolves.toMatchObject({ ok: true })
  await expect(act(agent, "Filters", "clear")).resolves.toMatchObject({ ok: false,
    error: { message: expect.stringContaining("The selection could not be read.") } })
  expect(agent.snapshot()[0].open).toBe(false)
  expect(changed).not.toHaveBeenCalled()
})

test("reports a changed chip selection when a later choice is unavailable", async () => {
  const changed = vi.fn()
  mount(<Chips changed={changed} />)
  const agent = createAgent()
  const result = await act(agent, "Fruits", "setValue", ["Pear", "Mango"])
  expect(result).toMatchObject({ ok: false, error: { message: expect.stringContaining('Selection now: ["Pear"].') },
    values: { "c1 Fruits": ["Pear"] } })
  expect(changed.mock.calls.map(([value]) => value)).toEqual([[], ["Pear"]])
  expect(agent.snapshot()[0]).toMatchObject({ value: ["Pear"], open: false })
})

const fruitList = <Combobox.List>{(name: string) => <Combobox.Item key={name} value={name}>{name}</Combobox.Item>}</Combobox.List>
const outsideList = <Combobox.Portal><Combobox.Positioner><Combobox.Popup>{fruitList}</Combobox.Popup></Combobox.Positioner></Combobox.Portal>
const popupList = (label = "Fruit") => <Combobox.Portal><Combobox.Positioner><Combobox.Popup aria-label={label}>
  <Combobox.Input aria-label={`Search ${label.toLowerCase()}`} />{fruitList}
</Combobox.Popup></Combobox.Positioner></Combobox.Portal>
const formOf = (root: HTMLElement) => new FormData(get(root, "form") as HTMLFormElement)

test("fails a vetoed popup-mounted choice when the kept value serializes to the requested label", async () => {
  const changed = vi.fn(), saved = vi.fn()
  const root = mount(<form><Combobox.Root name="fruit" items={["Apple", "Pear"]} value="Apple" onValueChange={changed}
    itemToStringValue={item => item === "Apple" ? "Pear" : "pear-id"}>
    <Combobox.Trigger>Fruit</Combobox.Trigger>{popupList()}</Combobox.Root><button type="button" onClick={saved}>Save</button></form>)
  const result = await createAgent().act({ steps: [{ ref: "Fruit", action: "setValue", args: ["Pear"] }, { ref: "Save", action: "press" }] })
  expect(result).toMatchObject({ ok: false, error: { step: 0, message: expect.stringContaining("didn't take") } })
  expect([changed.mock.calls.map(([value]) => value), saved.mock.calls.length, formOf(root).get("fruit")]).toEqual([["Pear"], 0, "Pear"])
})

test("does not offer clear on a single combobox whose input is in its popup", async () => {
  const changed = vi.fn()
  const root = mount(<form><Combobox.Root name="fruit" items={["Apple", "Pear"]} defaultValue="Apple" onValueChange={changed}>
    <Combobox.Trigger>Fruit</Combobox.Trigger>{popupList()}</Combobox.Root></form>)
  const agent = createAgent()
  expect(agent.snapshot()[0].actions).toEqual(["setValue", "setOpen"])
  await rejectStep(agent, "combobox c1 takes no clear now. It takes: setValue, setOpen.", "Fruit", "clear")
  await rejectStep(agent, "combobox c1 takes no setValue now. It takes: setValue, setOpen.", "Fruit", "setValue", "")
  expect([changed.mock.calls.length, formOf(root).get("fruit")]).toEqual([0, "Apple"])
})

test("clears a closed multiple picker whose selection only its hidden inputs show, before Save", async () => {
  const saved = vi.fn()
  const root = mount(<form><Combobox.Root multiple name="fruit" items={["Apple", "Pear"]} defaultValue={["Apple"]}>
    <Combobox.Input aria-label="Fruit" />{outsideList}</Combobox.Root><button type="button" onClick={saved}>Save</button></form>)
  const agent = createAgent()
  expect(agent.snapshot()[0].actions).toEqual(["setValue", "setOpen", "clear"])
  const result = await agent.act({ steps: [{ ref: "Fruit", action: "clear" }, { ref: "Save", action: "press" }] })
  expect([result.ok, result.error, saved.mock.calls.length, formOf(root).getAll("fruit")]).toEqual([true, undefined, 1, []])
})

test.each([true, false])("replaces the selection of an empty chips container (data-slot: %s)", async slot => {
  const changed = vi.fn()
  mount(<Combobox.Root multiple name="fruit" items={["Apple", "Pear"]} defaultValue={[]} onValueChange={changed}>
    <Combobox.Chips data-slot={slot ? "combobox-chips" : undefined}>
      <Combobox.Value>{(values: string[]) => values.map(value =>
        <Combobox.Chip key={value}>{value}<Combobox.ChipRemove aria-label={`Remove ${value}`} /></Combobox.Chip>)}</Combobox.Value>
      <Combobox.Input aria-label="Fruits" />
    </Combobox.Chips>{outsideList}
  </Combobox.Root>)
  const agent = createAgent()
  const result = await act(agent, "Fruits", "setValue", ["Apple", "Pear"])
  if (slot) {
    expect(result).toMatchObject({ ok: true })
    expect(changed.mock.calls.map(([value]) => value)).toEqual([["Apple"], ["Apple", "Pear"]])
    expect(agent.snapshot()[0]).toMatchObject({ value: ["Apple", "Pear"], open: false, actions: ["setValue", "setOpen", "clear"] })
  } else {
    // An empty Combobox.Chips renders a plain div, so nothing shows it is one until a chip arrives.
    expect(result).toMatchObject({ ok: false, error: { message: "setValue on Fruits (c1) takes one item, not a list." } })
    expect(changed).not.toHaveBeenCalled()
    expect(agent.snapshot()[0]).toMatchObject({ open: false })
  }
})

test("does not read a toolbar's own controls as the chips of a combobox inside it", async () => {
  const changed = vi.fn()
  const root = mount(<form><div role="toolbar"><div role="separator" tabIndex={-1}>Style</div>
    <Combobox.Root name="fruit" items={["Apple", "Pear"]} defaultValue="Apple" onValueChange={changed}>
      <Combobox.Input aria-label="Fruit" />{outsideList}</Combobox.Root></div></form>)
  const agent = createAgent()
  expect(agent.snapshot().find(entry => entry.component === "combobox")).toMatchObject({ value: "Apple" })
  await expect(act(agent, "Fruit", "setValue", "Style")).resolves.toMatchObject({ ok: false, error: { message: expect.stringContaining('No item "Style"') } })
  expect([changed.mock.calls.length, formOf(root).get("fruit")]).toEqual([0, "Apple"])
})

test("reports a committed selection that restoring the search text changed", async () => {
  const inputs: string[] = []
  function Fruit() {
    const [selected, setSelected] = useState<string | null>("Apple")
    return <Combobox.Root name="fruit" items={["Apple", "Pear"]} value={selected} onValueChange={setSelected}
      defaultOpen defaultInputValue="A" onInputValueChange={text => { inputs.push(text); if (text === "A") setSelected(null) }}>
      <Combobox.Input aria-label="Fruit" />
      <Combobox.Portal><Combobox.Positioner><Combobox.Popup><Combobox.Empty>No results</Combobox.Empty>{fruitList}</Combobox.Popup></Combobox.Positioner></Combobox.Portal>
    </Combobox.Root>
  }
  const root = mount(<form><Fruit /></form>)
  await waitForPopup("[role=option]")
  const result = await createAgent().act({ steps: [{ ref: "Fruit", action: "setValue", args: ["Mango"] }] })
  expect([result.ok, inputs, formOf(root).get("fruit")]).toEqual([false, ["Mango", "A"], ""])
  expect(result.error?.message).toContain('Selection now: "".')
})

test("reports the search text left in a remounted popup input", async () => {
  function Fruit() {
    const [query, setQuery] = useState("")
    return <Combobox.Root items={["Apple", "Pear"]} name="fruit" defaultOpen inputValue={query} onInputValueChange={setQuery}>
      <Combobox.Trigger>Fruit</Combobox.Trigger>
      <Combobox.Portal><Combobox.Positioner><Combobox.Popup aria-label="Fruit"><Combobox.Input key={query} aria-label="Search fruit" />
        <Combobox.Empty>No results</Combobox.Empty>{fruitList}
      </Combobox.Popup></Combobox.Positioner></Combobox.Portal></Combobox.Root>
  }
  mount(<Fruit />)
  await waitForPopup("[role=option]")
  const result = await createAgent().act({ steps: [{ ref: "Fruit", action: "setValue", args: ["Mango"] }] })
  expect(result).toMatchObject({ ok: false, error: { message: expect.stringContaining('Search text now: "Mango".') } })
})

test("counts two selected values with the same label twice when verifying an addition", async () => {
  function Fruit() {
    const [value, setValue] = useState(["a1", "a2"])
    const label = (id: string) => id.startsWith("a") ? "Apple" : id
    return <Combobox.Root multiple name="fruit" defaultOpen items={["a1", "a2", "Pear", "Plum"]}
      value={value} itemToStringLabel={label} onValueChange={() => setValue(["a1", "Plum", "Pear"])}>
      <Combobox.Input aria-label="Fruit" /><Combobox.Portal><Combobox.Positioner><Combobox.Popup>
        <Combobox.List>{(id: string) => <Combobox.Item key={id} value={id}>{label(id)}</Combobox.Item>}</Combobox.List>
      </Combobox.Popup></Combobox.Positioner></Combobox.Portal></Combobox.Root>
  }
  mount(<form><Fruit /></form>)
  await waitForPopup("[role=option]")
  const agent = createAgent()
  expect(agent.snapshot()[0].value).toEqual(["Apple", "Apple"])
  await expect(act(agent, "Fruit", "setValue", "Pear")).resolves.toMatchObject({ ok: false,
    error: { message: expect.stringContaining('took ["Apple","Pear","Plum"], not ["Apple","Apple","Pear"]') } })
})

test("opens a combobox with its input rather than an unrelated listbox button in the same group", async () => {
  const sort = vi.fn(), open = vi.fn()
  mount(<div role="group" aria-label="Filters"><div><Combobox.Root items={["Pear"]} onOpenChange={open}>
    <Combobox.Input aria-label="Fruit" />{outsideList}</Combobox.Root></div>
    <button aria-haspopup="listbox" aria-expanded={false} tabIndex={-1} onClick={sort}>Sort order</button></div>)
  const agent = createAgent()
  expect(agent.snapshot().map(entry => entry.label)).toEqual(["Fruit", "Sort order"])
  await expect(act(agent, "Fruit", "setOpen", true)).resolves.toMatchObject({ ok: true })
  expect([sort.mock.calls.length, open.mock.calls.map(([state]) => state)]).toEqual([0, [true]])
})

test("reports that a person-opened popup closed when a choice was vetoed", async () => {
  mount(<Combobox.Root name="fruit" items={["Apple", "Pear"]} value="Apple" defaultOpen>
    <Combobox.Trigger>Fruit</Combobox.Trigger>{popupList()}</Combobox.Root>)
  await waitForPopup("[role=option]")
  const agent = createAgent()
  const result = await act(agent, "Fruit", "setValue", "Pear")
  expect(result).toMatchObject({ ok: false, error: { message: expect.stringContaining("The popup is now closed.") } })
  expect(agent.snapshot()[0].open).toBe(false)
})

test("rechecks a chipless addition before a later Save", async () => {
  let reset = () => {}
  const saved: string[][] = []
  function Fruit() {
    const [value, setValue] = useState(["Apple"])
    reset = () => flushSync(() => setValue(["Apple"]))
    return <form><Combobox.Root multiple name="fruit" items={["Apple", "Pear"]} value={value} onValueChange={setValue}>
      <Combobox.Input aria-label="Fruit" />{outsideList}</Combobox.Root>
      <button type="button" onClick={() => saved.push([...value])}>Save</button></form>
  }
  mount(<Fruit />)
  const agent = createAgent({ allow: step => { if (step.action === "press") reset(); return true } })
  const result = await agent.act({ steps: [{ ref: "Fruit", action: "setValue", args: ["Pear"] }, { ref: "Save", action: "press" }] })
  expect(result).toMatchObject({ ok: false, error: { step: 0, message: expect.stringContaining("didn't last") } })
  expect(saved).toEqual([])
})

test("needs a person when a displaced option's own mark goes during approval though an outer mark stays", async () => {
  const changed = vi.fn(), typed = vi.fn()
  mount(<div data-agent-confirm="Fruit form"><Combobox.Root defaultOpen defaultValue="Apple" items={["Apple", "Pear"]}
    onValueChange={changed} onInputValueChange={typed}>
    <Combobox.Input aria-label="Fruit" />
    <Combobox.Portal><Combobox.Positioner><Combobox.Popup>
      <Combobox.List>{(name: string) => <Combobox.Item key={name} value={name}
        data-agent-confirm={name === "Apple" ? "Replace Apple" : undefined}>{name}</Combobox.Item>}</Combobox.List>
    </Combobox.Popup></Combobox.Positioner></Combobox.Portal>
  </Combobox.Root></div>)
  const selected = await waitForPopup('[role=option][aria-selected="true"]')
  const allow = vi.fn((step: AgentAction) => {
    if (step.confirm?.includes("Replace Apple")) selected.removeAttribute("data-agent-confirm")
    return true
  })
  await rejectStep(createAgent({ allow }), 'Needs a person: "Replace Apple". Ask them to make this change themselves.', "Fruit", "setValue", "Pear")
  expect([typed.mock.calls.length, changed.mock.calls.length]).toEqual([0, 0])
})

test("refuses a combobox Dismiss control inside a link", async () => {
  const followed = vi.fn((event: Event) => event.preventDefault())
  const root = html(`<input role="combobox" aria-haspopup="listbox" aria-expanded="true" aria-controls="dismiss-list" aria-label="Fruit">
    <input type="text" aria-hidden="true" tabindex="-1">
    <div><a href="#dismiss"><span role="button" aria-label="Dismiss" style="clip-path:inset(50%);width:1px;height:1px;position:absolute;overflow:hidden"></span></a>
      <div role="listbox" id="dismiss-list"><div role="option" aria-selected="false">Pear</div></div></div>`)
  root.querySelector("a")!.addEventListener("click", followed)
  await expect(act(createAgent(), "Fruit", "setOpen", false)).resolves.toMatchObject({ ok: false })
  expect(followed).not.toHaveBeenCalled()
})

test("closes the popup it opened when a chipless addition is already selected", async () => {
  const changed = vi.fn(), opened = vi.fn()
  mount(<Combobox.Root multiple items={["Apple", "Pear"]} defaultValue={["Pear"]} onValueChange={changed} onOpenChange={opened}>
    <Combobox.Trigger>Fruits</Combobox.Trigger>{popupList("Fruits")}</Combobox.Root>)
  const agent = createAgent()
  await expect(act(agent, "Fruits", "setValue", "Pear")).resolves.toMatchObject({ ok: true })
  expect([changed.mock.calls.length, opened.mock.calls.map(([open]) => open), agent.snapshot()[0].open]).toEqual([0, [true, false], false])
})

test.each(["chips in a layout wrapper", "an inline list"] as const)("keeps a secret combobox's %s out of a public dialog", async layout => {
  const canary = "WrappedChipCanary"
  function Picker() {
    return <div role="dialog" aria-label="Settings">
      {layout === "chips in a layout wrapper"
        ? <Combobox.Root multiple items={[canary, "Pear"]} defaultValue={[canary]}>
          <Combobox.Chips><label htmlFor="secret-tags">Tags</label><div><Combobox.Value>{(values: string[]) => values.map(value =>
            <Combobox.Chip key={value}>{value}<Combobox.ChipRemove aria-label={`Remove ${value}`}>×</Combobox.ChipRemove></Combobox.Chip>)}</Combobox.Value></div>
          <Combobox.Input id="secret-tags" data-agent-secret /></Combobox.Chips></Combobox.Root>
        : <Combobox.Root items={[canary, "Pear"]} inline open>
          <label htmlFor="secret-tags">Tags</label><Combobox.Input id="secret-tags" data-agent-secret />{fruitList}
        </Combobox.Root>}
      <button>Keep settings</button>
    </div>
  }
  mount(<Picker />)
  if (layout === "an inline list") await waitForPopup("[role=option]")
  expect(document.body.textContent).toContain(canary)
  const agent = createAgent()
  const snapshot = agent.snapshot()
  expect(snapshot).toContainEqual(expect.objectContaining({ component: "combobox", label: "Tags" }))
  const results = [snapshot, await agent.query({ text: "Settings" }), await agent.query({ within: "Settings" }),
    await agent.query({ text: canary }), await agent.query({ closed: true }), await act(agent, "Keep settings", "press")]
  expect(JSON.stringify(results)).not.toContain(canary)
})

type Layout = "single outside" | "single in popup" | "chips" | "chipless in popup" | "Autocomplete"
type PickerValue = string | string[] | null
function Picker({ layout, initial, controlled, changed, opened, secret, handle }: {
  layout: Layout
  initial: PickerValue
  controlled?: "veto" | "revert" | "close"
  changed: (value: unknown) => void
  opened: (open: boolean) => void
  secret?: boolean
  handle: { set?: (value: PickerValue) => void }
}) {
  const [value, setValue] = useState<PickerValue>(initial)
  handle.set = next => flushSync(() => setValue(next))
  const openChange = (open: boolean) => {
    opened(open)
    if (!open && controlled === "close") setValue(initial)
  }
  const update = (next: PickerValue) => {
    changed(next)
    if (controlled === "veto") return
    setValue(next)
    if (controlled === "revert") requestAnimationFrame(() => setValue(initial))
  }
  const items = ["Apple", "Pear", "Plum", ...typeof initial === "string" || !initial ? [initial ?? ""] : initial]
    .filter((item, index, all) => item && all.indexOf(item) === index)
  const mark = secret ? "" : undefined
  const trigger = <Combobox.Trigger aria-label="Fruit" data-agent-secret={mark}>
    <Combobox.Value>{(selected: string | string[] | null) => [selected].flat().join(", ") || "Choose"}</Combobox.Value>
  </Combobox.Trigger>
  if (layout === "Autocomplete") return <Autocomplete.Root name="fruit" items={items} value={value as string} onValueChange={update} onOpenChange={openChange}>
    <Autocomplete.InputGroup><Autocomplete.Input aria-label="Fruit" data-agent-secret={mark} /></Autocomplete.InputGroup>
    <Autocomplete.Portal><Autocomplete.Positioner><Autocomplete.Popup>
      <Autocomplete.List>{(name: string) => <Autocomplete.Item key={name} value={name}>{name}</Autocomplete.Item>}</Autocomplete.List>
    </Autocomplete.Popup></Autocomplete.Positioner></Autocomplete.Portal>
  </Autocomplete.Root>
  const list = layout === "single in popup" || layout === "chipless in popup" ? popupList() : outsideList
  if (layout === "single outside" || layout === "single in popup") {
    return <Combobox.Root name="fruit" items={items} value={value as string | null} onValueChange={update} onOpenChange={openChange}>
      {layout === "single outside" ? <Combobox.InputGroup><Combobox.Input aria-label="Fruit" data-agent-secret={mark} /></Combobox.InputGroup> : trigger}
      {list}
    </Combobox.Root>
  }
  return <Combobox.Root multiple name="fruit" items={items} value={value as string[]} onValueChange={update} onOpenChange={openChange}>
    {layout === "chipless in popup" ? trigger : <Combobox.InputGroup><Combobox.Chips>
      <Combobox.Value>{(values: string[]) => values.map(name =>
        <Combobox.Chip key={name}>{name}<Combobox.ChipRemove aria-label={`Remove ${name}`}>×</Combobox.ChipRemove></Combobox.Chip>)}</Combobox.Value>
      <Combobox.Input aria-label="Fruit" data-agent-secret={mark} />
    </Combobox.Chips></Combobox.InputGroup>}
    {list}
  </Combobox.Root>
}

const matrix = [
  { layout: "single outside", initial: "Apple", read: "Apple", form: ["Pear"], cleared: [""] },
  { layout: "single in popup", initial: "Apple", read: undefined, form: ["Pear"], cleared: undefined },
  { layout: "chips", initial: ["Apple"], read: ["Apple"], form: ["Apple", "Pear"], cleared: [] },
  { layout: "chipless in popup", initial: ["Apple"], read: undefined, form: ["Apple", "Pear"], cleared: [] },
  { layout: "Autocomplete", initial: "Apple", read: "Apple", form: ["Pear"], cleared: [""] },
] as const satisfies readonly { layout: Layout; initial: PickerValue; read: unknown; form: string[]; cleared?: string[] }[]

function setupPicker(layout: Layout, initial: PickerValue,
  options: { controlled?: "veto" | "revert" | "close"; secret?: boolean; allow?: (step: AgentAction) => boolean } = {}) {
  const changed = vi.fn(), opened = vi.fn(), saved = vi.fn(), handle: { set?: (value: PickerValue) => void } = {}
  const allow = vi.fn(options.allow ?? (() => true))
  const root = mount(<form><Picker layout={layout} initial={initial} changed={changed} opened={opened} handle={handle}
    controlled={options.controlled} secret={options.secret} /><button type="button" onClick={saved}>Save</button></form>)
  return { root, changed, opened, saved, handle, allow, agent: createAgent({ allow }) }
}

test.each(matrix)("$layout: reads, sets with one approval of the step, then is satisfied without a change", async ({ layout, initial, read: before, form }) => {
  const { root, changed, opened, allow, agent } = setupPicker(layout, initial)
  expect(agent.snapshot()[0]).toMatchObject({ component: "combobox", label: "Fruit", value: before, open: false })
  await expect(act(agent, "Fruit", "setValue", "Pear")).resolves.toMatchObject({ ok: true })
  expect(formOf(root).getAll("fruit")).toEqual(form)
  expect(allow.mock.calls.map(([{ action, args, confirm }]) => ({ action, args, confirm }))).toEqual([{ action: "setValue", args: ["Pear"], confirm: undefined }])
  expect(agent.snapshot()[0].open).toBe(false)
  const [changes, opens] = [changed.mock.calls.length, opened.mock.calls.length]
  await expect(act(agent, "Fruit", "setValue", "Pear")).resolves.toMatchObject({ ok: true })
  // A popup display does not show which option is selected, so the list is opened again and read.
  const reopens = layout === "single in popup" || layout === "chipless in popup"
  expect([changed.mock.calls.length, opened.mock.calls.length, allow.mock.calls.length, agent.snapshot()[0].open])
    .toEqual([changes, opens + (reopens ? 2 : 0), reopens ? 2 : 1, false])
})

test.each(matrix.flatMap(row => (["veto", "revert", "close"] as const).map(controlled => ({ ...row, controlled }))))(
  "$layout: fails a $controlled and leaves its popup closed", async ({ layout, initial, controlled }) => {
    const { root, changed, agent } = setupPicker(layout, initial, { controlled })
    const result = await act(agent, "Fruit", "setValue", "Pear")
    // A vetoed Autocomplete keeps its text, so the typed request never shows its option.
    expect(result).toMatchObject({ ok: false, error: { message: expect.stringMatching(/didn't take|took|didn't last|No item/) } })
    expect(changed).toHaveBeenCalled()
    expect(formOf(root).getAll("fruit")).toEqual([initial].flat())
    expect(agent.snapshot()[0].open).toBe(false)
  })

test.each(matrix)("$layout: fails before a later Save when the app reverts the choice during its approval", async ({ layout, initial }) => {
  const { saved, handle, agent } = setupPicker(layout, initial, { allow: step => {
    if (step.action === "press") handle.set!(initial)
    return true
  } })
  const result = await agent.act({ steps: [{ ref: "Fruit", action: "setValue", args: ["Pear"] }, { ref: "Save", action: "press" }] })
  expect(result).toMatchObject({ ok: false, error: { step: 0, message: expect.stringContaining("didn't last") } })
  expect(saved).not.toHaveBeenCalled()
})

test.each(matrix)("$layout: clears where it lists clear, then is satisfied without opening", async ({ layout, initial, cleared }) => {
  const { root, opened, agent } = setupPicker(layout, initial)
  if (!cleared) {
    expect(agent.snapshot()[0].actions).toEqual(["setValue", "setOpen"])
    return
  }
  expect(agent.snapshot()[0].actions).toEqual(["setValue", "setOpen", "clear"])
  await expect(act(agent, "Fruit", "clear")).resolves.toMatchObject({ ok: true })
  expect(formOf(root).getAll("fruit")).toEqual(cleared)
  expect(agent.snapshot()[0].open).toBe(false)
  const opens = opened.mock.calls.length
  await expect(act(agent, "Fruit", "clear")).resolves.toMatchObject({ ok: true })
  expect(opened.mock.calls.length).toBe(opens)
})

test.each(matrix)("$layout: keeps a secret selection out of every tool result", async ({ layout, initial }) => {
  const canary = "SecretFruitCanary"
  const { root, agent } = setupPicker(layout, Array.isArray(initial) ? [canary] : canary, { secret: true })
  expect(root.textContent + formOf(root).getAll("fruit").join()).toContain(canary)
  const results: unknown[] = [agent.snapshot(), await agent.query({ text: "Fruit" }), await agent.query({ closed: true })]
  results.push(await act(agent, "Fruit", "setOpen", true), agent.snapshot(), await agent.query({ text: canary }))
  results.push(await act(agent, "Fruit", "setValue", `x${canary}`), await act(agent, "Fruit", "setValue", "Pear"), agent.snapshot())
  expect(results[1]).toMatchObject([{ component: "combobox", label: "Fruit" }])
  expect(JSON.stringify(results)).not.toContain(canary)
})

test("fails a popup-mounted choice the app reverts when its verification popup closes", async () => {
  let closes = 0
  function Fruit() {
    const [value, setValue] = useState<string | null>("Apple")
    return <Combobox.Root name="fruit" items={["Apple", "Pear"]} value={value} onValueChange={setValue}
      onOpenChange={open => { if (!open && ++closes === 2) setValue("Apple") }}>
      <Combobox.Trigger>Fruit</Combobox.Trigger>{popupList()}</Combobox.Root>
  }
  const root = mount(<form><Fruit /></form>)
  await expect(act(createAgent(), "Fruit", "setValue", "Pear")).resolves.toMatchObject({ ok: false, error: { message: expect.stringContaining("didn't take") } })
  expect([closes, formOf(root).get("fruit")]).toEqual([2, "Apple"])
})

test("lists no clear on an empty unnamed popup-mounted single combobox, before or after its mode is known", async () => {
  const opened = vi.fn()
  mount(<Combobox.Root items={["Apple", "Pear"]} onOpenChange={opened}><Combobox.Trigger>Fruit</Combobox.Trigger>{popupList()}</Combobox.Root>)
  const agent = createAgent()
  // An unnamed, empty companion does not show single or multiple, and a popup single can never be cleared.
  expect(agent.snapshot()[0].actions).toEqual(["setValue", "setOpen"])
  await rejectStep(agent, "combobox c1 takes no clear now. It takes: setValue, setOpen.", "Fruit", "clear")
  await expect(agent.act({ steps: [{ ref: "Fruit", action: "setOpen", args: [true] }, { ref: "Fruit", action: "setOpen", args: [false] }] }))
    .resolves.toMatchObject({ ok: true })
  expect([opened.mock.calls.map(([open]) => open), agent.snapshot()[0]]).toMatchObject([[true, false], { open: false, actions: ["setValue", "setOpen"] }])
})

test("does not remove a chip after the selection changed during approval", async () => {
  const { changed, handle, agent } = setupPicker("chips", ["Apple"], { allow: () => {
    handle.set!(["Apple", "Plum"])
    return true
  } })
  await expect(act(agent, "Fruit", "setValue", ["Pear"])).resolves.toMatchObject({ ok: false,
    error: { message: expect.stringContaining('took ["Apple","Plum"], not ["Apple"]') } })
  expect(changed).not.toHaveBeenCalled()
})

test("does not take the companion of a combobox that follows a lookalike input", () => {
  html(`<div><input role="combobox" aria-haspopup="listbox" aria-label="Lookalike">
    <input role="combobox" aria-haspopup="listbox" aria-label="Real"><input type="text" aria-hidden="true" tabindex="-1"></div>`)
  expect(createAgent().snapshot().map(entry => entry.label)).toEqual(["Real"])
})

const chipsOf = (values: string[]) => values.map(value =>
  <Combobox.Chip key={value}>{value}<Combobox.ChipRemove aria-label={`Remove ${value}`} /></Combobox.Chip>)

test.each(["before the input", "in a label that wraps the input"] as const)("keeps a secret combobox's chips private when they come %s", layout => {
  const canary = "ChipOrderCanary"
  mount(<div role="dialog" aria-label="Preferences"><Combobox.Root multiple items={[canary, "Pear"]} defaultValue={[canary]}>
    {layout === "before the input"
      ? <><Combobox.Chips><Combobox.Value>{chipsOf}</Combobox.Value></Combobox.Chips>
        <Combobox.Input aria-label="Recipients" data-agent-secret />{outsideList}</>
      // A remove button would be the label's first labelable element, so these chips have none.
      : <label><span>Recipients</span><Combobox.Chips><Combobox.Value>{(values: string[]) => values.map(value =>
        <Combobox.Chip key={value}>{value}</Combobox.Chip>)}</Combobox.Value><Combobox.Input data-agent-secret /></Combobox.Chips></label>}
  </Combobox.Root><button>Keep</button></div>)
  expect(document.body.textContent).toContain(canary)
  const snapshot = createAgent().snapshot()
  expect(snapshot).toContainEqual(expect.objectContaining({ component: "combobox", label: "Recipients" }))
  expect(JSON.stringify(snapshot)).not.toContain(canary)
})

test("keeps a named single combobox single when the form's own hidden input follows it", async () => {
  const root = mount(<form><Combobox.Root name="fruit" defaultValue="Apple" items={["Apple", "Pear"]}>
    <Combobox.Input aria-label="Fruit" />{outsideList}</Combobox.Root><input type="hidden" name="version" value="v1" /></form>)
  const agent = createAgent()
  expect(agent.snapshot()[0]).toMatchObject({ value: "Apple", actions: ["setValue", "setOpen", "clear"] })
  await expect(act(agent, "Fruit", "setValue", "Pear")).resolves.toMatchObject({ ok: true })
  expect([formOf(root).get("fruit"), formOf(root).get("version")]).toEqual(["Pear", "v1"])
})

test("chooses an option named through aria-labelledby", async () => {
  const root = mount(<form><span id="pear-name">Pear</span><Combobox.Root name="fruit" items={["Pear"]}><Combobox.Input aria-label="Fruit" />
    <Combobox.Portal><Combobox.Positioner><Combobox.Popup><Combobox.List>{(name: string) =>
      <Combobox.Item key={name} value={name} aria-labelledby="pear-name"><span aria-hidden="true">●</span></Combobox.Item>}</Combobox.List>
    </Combobox.Popup></Combobox.Positioner></Combobox.Portal></Combobox.Root></form>)
  await expect(act(createAgent(), "Fruit", "setValue", "Pear")).resolves.toMatchObject({ ok: true })
  expect(formOf(root).get("fruit")).toBe("Pear")
})

test("leaves an Autocomplete alone when it already holds the requested free text", async () => {
  const opened = vi.fn(), typed = vi.fn()
  mount(<Autocomplete.Root defaultValue="Mango" items={["Apple", "Pear"]} onOpenChange={opened} onValueChange={typed}>
    <Autocomplete.Input aria-label="Fruit" /><Autocomplete.Portal><Autocomplete.Positioner><Autocomplete.Popup>
      <Autocomplete.List>{(name: string) => <Autocomplete.Item key={name} value={name}>{name}</Autocomplete.Item>}</Autocomplete.List>
    </Autocomplete.Popup></Autocomplete.Positioner></Autocomplete.Portal></Autocomplete.Root>)
  const agent = createAgent()
  await expect(act(agent, "Fruit", "setValue", "Mango")).resolves.toMatchObject({ ok: true })
  expect([opened.mock.calls.length, typed.mock.calls.length, agent.snapshot()[0]]).toMatchObject([0, 0, { value: "Mango", open: false }])
})

test("lists clear on an empty outside single before its mode is known, but not on a popup single", async () => {
  mount(<><Combobox.Root items={["Apple", "Pear"]}><Combobox.Trigger aria-label="Inside">Inside</Combobox.Trigger>{popupList()}</Combobox.Root>
    <Combobox.Root items={["Apple", "Pear"]}><Combobox.Input aria-label="Outside" />{outsideList}</Combobox.Root></>)
  const agent = createAgent()
  expect(agent.snapshot().map(entry => [entry.label, entry.actions])).toEqual([
    ["Inside", ["setValue", "setOpen"]], ["Outside", ["setValue", "setOpen", "clear"]]])
  await expect(act(agent, "Outside", "clear")).resolves.toMatchObject({ ok: true })
  expect(agent.snapshot()[1]).toMatchObject({ label: "Outside", open: false })
})

test("keeps a trigger a combobox when its popup is portalled between it and its companion", async () => {
  const container = createRef<HTMLDivElement>()
  const root = mount(<form><Combobox.Root name="fruit" items={["Apple", "Pear"]}><Combobox.Trigger aria-label="Fruit">Fruit</Combobox.Trigger>
    <div ref={container} /><Combobox.Portal container={container}><Combobox.Positioner><Combobox.Popup aria-label="Fruit">
      <Combobox.Input aria-label="Search" />{fruitList}</Combobox.Popup></Combobox.Positioner></Combobox.Portal></Combobox.Root></form>)
  const agent = createAgent()
  await expect(act(agent, "Fruit", "setOpen", true)).resolves.toMatchObject({ ok: true })
  expect(agent.snapshot()[0]).toMatchObject({ component: "combobox", label: "Fruit", open: true })
  await expect(act(agent, "Fruit", "setValue", "Pear")).resolves.toMatchObject({ ok: true })
  expect(formOf(root).get("fruit")).toBe("Pear")
})

test("fails closed when chips with their own role read empty while the form holds a value", async () => {
  const changed = vi.fn()
  const root = mount(<form><Combobox.Root multiple name="fruit" defaultValue={["Apple"]} items={["Apple", "Pear"]} onValueChange={changed}>
    <Combobox.Chips><Combobox.Value>{(values: string[]) => values.map(value =>
      <Combobox.Chip role="listitem" key={value}>{value}<Combobox.ChipRemove aria-label={`Remove ${value}`} /></Combobox.Chip>)}</Combobox.Value>
    <Combobox.Input aria-label="Fruit" /></Combobox.Chips>{outsideList}</Combobox.Root></form>)
  const agent = createAgent()
  expect(agent.snapshot()[0].value).toBeUndefined()
  await rejectStep(agent, "clear on Fruit (c2) didn't take. The selection could not be read.", "Fruit", "clear")
  expect([changed.mock.calls.length, formOf(root).getAll("fruit")]).toEqual([0, ["Apple"]])
})

test("reports a multiple selection the app changed while a lookup failed", async () => {
  function Fruit() {
    const [value, setValue] = useState(["Apple"])
    return <form><Combobox.Root multiple name="fruit" items={["Apple", "Pear"]} value={value} onOpenChange={open => { if (open) setValue(["Pear"]) }}>
      <Combobox.Trigger>Fruit</Combobox.Trigger>{popupList()}</Combobox.Root></form>
  }
  const root = mount(<Fruit />)
  const result = await act(createAgent(), "Fruit", "setValue", "Mango")
  expect(result).toMatchObject({ ok: false, error: { message: expect.stringContaining('Selection now: ["Pear"].') } })
  expect(formOf(root).getAll("fruit")).toEqual(["Pear"])
})

test("reports the search text left in an outside input that remounted", async () => {
  function Fruit() {
    const [query, setQuery] = useState("")
    return <form><Combobox.Root name="fruit" defaultOpen inputValue={query} onInputValueChange={setQuery} items={["Apple", "Pear"]}>
      <Combobox.Input key={query} aria-label="Fruit" />{outsideList}</Combobox.Root></form>
  }
  const root = mount(<Fruit />)
  await waitForPopup("[role=option]")
  const result = await act(createAgent(), "Fruit", "setValue", "Mango")
  expect(result).toMatchObject({ ok: false, error: { message: expect.stringContaining('Search text now: "Mango".') } })
  expect((get(root, "[role=combobox]") as HTMLInputElement).value).toBe("Mango")
})

test("rechecks an already-selected chipless addition before a later Save", async () => {
  let reset = () => {}
  const saved: string[][] = []
  function Fruit() {
    const [value, setValue] = useState(["Apple"])
    reset = () => flushSync(() => setValue([]))
    return <form><Combobox.Root multiple name="fruit" items={["Apple", "Pear"]} value={value} onValueChange={setValue}>
      <Combobox.Trigger>Fruit</Combobox.Trigger>{popupList()}</Combobox.Root>
      <button type="button" onClick={() => saved.push([...value])}>Save</button></form>
  }
  mount(<Fruit />)
  const agent = createAgent({ allow: step => { if (step.action === "press") reset(); return true } })
  const result = await agent.act({ steps: [{ ref: "Fruit", action: "setValue", args: ["Apple"] }, { ref: "Save", action: "press" }] })
  expect(result).toMatchObject({ ok: false, error: { step: 0, message: expect.stringContaining("didn't last") } })
  expect(saved).toEqual([])
})

test("refuses a chipless addition while a limit hides a selected value", async () => {
  const saved = vi.fn()
  function Fruit() {
    const [value, setValue] = useState(["Apple"])
    return <form><Combobox.Root multiple name="fruit" items={["Pear", "Apple"]} limit={1} value={value} onValueChange={() => setValue(["Pear"])}>
      <Combobox.Trigger>Fruit</Combobox.Trigger>{popupList()}</Combobox.Root><button type="button" onClick={saved}>Save</button></form>
  }
  const root = mount(<Fruit />)
  const result = await createAgent().act({ steps: [{ ref: "Fruit", action: "setValue", args: ["Pear"] }, { ref: "Save", action: "press" }] })
  expect(result).toMatchObject({ ok: false, error: { step: 0, message: expect.stringContaining("needs every selected option readable") } })
  expect([saved.mock.calls.length, formOf(root).getAll("fruit")]).toEqual([0, ["Apple"]])
})

test("fails an already-selected popup choice that the app changes as the popup closes", async () => {
  const saved = vi.fn()
  function Fruit() {
    const [value, setValue] = useState<string | null>("Apple")
    return <form><Combobox.Root name="fruit" items={["Apple", "Pear"]} value={value} onValueChange={setValue}
      onOpenChange={open => { if (!open) setValue("Pear") }}>
      <Combobox.Trigger>Fruit</Combobox.Trigger>{popupList()}</Combobox.Root><button type="button" onClick={saved}>Save</button></form>
  }
  mount(<Fruit />)
  const result = await createAgent().act({ steps: [{ ref: "Fruit", action: "setValue", args: ["Apple"] }, { ref: "Save", action: "press" }] })
  expect(result).toMatchObject({ ok: false, error: { step: 0, message: expect.stringContaining("changed again") } })
  expect(saved).not.toHaveBeenCalled()
})

test("chooses by the current labels after the app swaps the labels of two options", async () => {
  let relabel = () => {}
  function Fruit() {
    const [swapped, swap] = useState(false)
    relabel = () => flushSync(() => swap(true))
    const label = (id: string) => (id === "a") === swapped ? "Pear" : "Apple"
    return <form><Combobox.Root name="fruit" defaultValue="a" items={["a", "b"]} itemToStringLabel={label}>
      <Combobox.Trigger aria-label="Fruit"><Combobox.Value>{(id: string) => label(id)}</Combobox.Value></Combobox.Trigger>
      <Combobox.Portal><Combobox.Positioner><Combobox.Popup aria-label="Fruit"><Combobox.Input aria-label="Search" />
        <Combobox.List>{(id: string) => <Combobox.Item key={id} value={id}>{label(id)}</Combobox.Item>}</Combobox.List>
      </Combobox.Popup></Combobox.Positioner></Combobox.Portal></Combobox.Root></form>
  }
  const root = mount(<Fruit />)
  const agent = createAgent()
  await expect(act(agent, "Fruit", "setValue", "Pear")).resolves.toMatchObject({ ok: true })
  relabel()
  await expect(act(agent, "Fruit", "setValue", "Pear")).resolves.toMatchObject({ ok: true })
  expect([formOf(root).get("fruit"), get(root, "button").textContent]).toEqual(["a", "Pear"])
})

test("clears a popup multiple picker after the app removes its name", async () => {
  let unname = () => {}
  function Fruit() {
    const [name, setName] = useState<string | undefined>("fruit")
    unname = () => flushSync(() => setName(undefined))
    return <Combobox.Root multiple name={name} defaultValue={["Apple"]} items={["Apple", "Pear"]}>
      <Combobox.Trigger aria-label="Fruit"><Combobox.Value>{(values: string[]) => values.join(", ")}</Combobox.Value></Combobox.Trigger>
      {popupList()}</Combobox.Root>
  }
  const root = mount(<Fruit />)
  const agent = createAgent()
  agent.snapshot()
  unname()
  await expect(act(agent, "Fruit", "clear")).resolves.toMatchObject({ ok: true })
  expect(get(root, "[role=combobox]").textContent).toBe("")
})

test("selects a Base UI tab and lists the other tab as closed", async () => {
  const changed = vi.fn()
  const root = mount(components.tabs(changed))
  const agent = createAgent()
  const entry = { ref: "c1", component: "tabs", label: "Settings", value: "Account", items: [item("Account"), item("Billing")], actions: ["setValue"] }
  await read(agent, [entry], [outline("Billing")])
  changed.mockClear()
  await expect(act(agent, "Settings", "setValue", "Billing")).resolves.toMatchObject({ ok: true })
  expect(changed).toHaveBeenCalledExactlyOnceWith("billing", expect.any(Object))
  expect(get(root, "[role=tabpanel]:not([hidden])").textContent).toBe("Billing information")
  await read(agent, [{ ...entry, value: "Billing" }], [outline("Account")])
  get(root, "[role=tab]").click()
  expect(await until(() => get(root, "[role=tab]").getAttribute("aria-selected") === "true")).toBe(true)
})

const notice = '[aria-modal=false][role=dialog], [aria-modal=false][role=alertdialog]'
const noticeButton = '[aria-label="Dismiss notice"]:not([aria-hidden=true])'
const showNotice = btn("Show notice")

async function focusNotice(root: HTMLElement) {
  get(root, "button").click()
  await waitForPopup(notice)
  window.dispatchEvent(new KeyboardEvent("keydown", { key: "F6", bubbles: true, cancelable: true }))
  return waitForPopup(noticeButton)
}

test("excludes a non-modal Toast and lets the agent press its exposed close button", async () => {
  const closed = vi.fn()
  const root = mount(<Notifications priority="low" closed={closed} />)
  const agent = createAgent()
  await read(agent, [showNotice])
  await rejectStep(agent, miss("Dismiss notice", "Show notice"), "Dismiss notice", "press")
  expect(closed).not.toHaveBeenCalled()

  await focusNotice(root)
  await read(agent, [showNotice, btn("Dismiss notice", "c2")])
  await press(agent, 'Pressed "×".', "Dismiss notice")
  expect(closed).toHaveBeenCalledTimes(1)
  await waitForClose(notice)
  expect(agent.snapshot()).toEqual([showNotice])
})

test("excludes a high-priority Toast from dialogs after a person focuses it", async () => {
  const closed = vi.fn()
  const root = mount(<Notifications priority="high" closed={closed} />)
  const agent = createAgent()
  await read(agent, [showNotice])
  await rejectStep(agent, miss("Dismiss notice", "Show notice"), "Dismiss notice", "press")
  expect(closed).not.toHaveBeenCalled()

  const button = await focusNotice(root)
  const snapshot = agent.snapshot()
  const empty = await agent.query({})
  const queried = await agent.query({ closed: true })
  const result = await act(agent, "Dismiss notice", "press")
  if (live(notice)) button.click()
  await waitForClose(notice)
  expect(closed).toHaveBeenCalledTimes(1)
  expect(empty).toEqual(emptyQuery)
  const expected = [showNotice, btn("Dismiss notice", "c2")]
  expect([snapshot, queried]).toEqual([expected, expected])
  expect(result).toMatchObject({ ok: true, steps: [{ result: 'Pressed "×".' }] })
})

test("presses a Base UI Toggle as a button and changes its pressed state", async () => {
  const changed = vi.fn()
  const root = mount(components.toggle(changed))
  const agent = createAgent()
  await read(agent, [btn("Mute")])
  await press(agent, 'Pressed "Mute".', "Mute")
  expect(changed).toHaveBeenCalledExactlyOnceWith(true, expect.any(Object))
  expect(get(root, "button").getAttribute("aria-pressed")).toBe("true")
  expect(agent.snapshot()).toEqual([btn("Mute")])
})

test("lists ToggleGroup members as buttons and lets the group select one", async () => {
  const changed = vi.fn(), pressed = vi.fn()
  const root = mount(components.toggleGroup(changed, pressed))
  const agent = createAgent()
  const entries = [btn("Align left"), btn("Align right", "c2")]
  await read(agent, entries)
  await rejectStep(agent, miss("Text alignment", "Align left, Align right"), "Text alignment", "setValue", ["right"])
  expect(changed).not.toHaveBeenCalled()
  expect(pressed).not.toHaveBeenCalled()
  await press(agent, 'Pressed "Align right".', "Align right")
  expect(changed).toHaveBeenCalledExactlyOnceWith(["right"], expect.any(Object))
  expect(pressed).toHaveBeenCalledExactlyOnceWith(true, expect.any(Object))
  expect([...root.querySelectorAll("button")].map(button => button.getAttribute("aria-pressed"))).toEqual(["false", "true"])
  expect(agent.snapshot()).toEqual(entries)
})

test("lists Toolbar buttons independently and presses one without exposing the toolbar", async () => {
  const clicked = vi.fn()
  mount(components.toolbar(clicked))
  const agent = createAgent()
  await read(agent, [btn("Copy"), btn("Paste", "c2")])
  await rejectStep(agent, miss("Editing tools", "Copy, Paste"), "Editing tools", "press", "Copy")
  expect(clicked).not.toHaveBeenCalled()
  await press(agent, 'Pressed "Copy".', "Copy")
  expect(clicked).toHaveBeenCalledTimes(1)
})

test("lists a Tooltip trigger as a button and keeps the hover content out of the tools", async () => {
  const opened = vi.fn(), clicked = vi.fn()
  const root = mount(components.tooltip(opened, clicked))
  const agent = createAgent()
  const entry = btn("Copy link")
  const error = "button c1 takes no setOpen now. It takes: press."
  await read(agent, [entry])
  await rejectStep(agent, error, "Copy link", "setOpen", true)
  expect(opened).not.toHaveBeenCalled()
  expect(clicked).not.toHaveBeenCalled()

  hover(get(root, "button"))
  await waitForPopup("#copy-tooltip")
  await read(agent, [entry])
  await rejectStep(agent, error, "Copy link", "setOpen", false)
  expect(opened.mock.calls.map(([state]) => state)).toEqual([true])
  expect(clicked).not.toHaveBeenCalled()
  await press(agent, 'Pressed "Copy link".', "Copy link")
  expect(clicked).toHaveBeenCalledTimes(1)
  expect(opened.mock.calls.map(([state]) => state)).toEqual([true, false])
  await waitForClose("#copy-tooltip")
})
