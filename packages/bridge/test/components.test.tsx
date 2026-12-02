import { OTPField } from "@base-ui/react/otp-field"
import { expect, test, vi } from "vitest"
import { createAgent } from "../src"
import { escape, until, visible } from "../src/dom"
import { components, Notifications, Warning } from "./fixtures/components"
import { get, mount } from "./fixtures/dom"
import { Country, Modal } from "./fixtures/popups"
import type { AgentComponent } from "../src"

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
  await expect(act(agent, "More info", "setOpen", true)).resolves.toMatchObject({ ok: true })
  expect(changed).toHaveBeenCalledExactlyOnceWith(true, expect.any(Object))
  await read(agent, [{ ...entry, open: true }])
  await expect(act(agent, "More info", "setOpen", false)).resolves.toMatchObject({ ok: true })
  expect(changed.mock.calls.map(([state]) => state)).toEqual([true, false])
  expect(get(root, "button").getAttribute("aria-expanded")).toBe("false")
})

test.each([
  { name: "Autocomplete", fixture: components.autocomplete, label: "Fruit search", trigger: "Suggestions", closedError: miss("Fruit search", "Suggestions") },
  { name: "Combobox", fixture: components.combobox, label: "Fruit", trigger: "Show fruits", closedError: miss("Fruit", "Show fruits") },
])("excludes the $name input and refuses the option without selecting anything", async ({ fixture, label, trigger, closedError }) => {
  const changed = vi.fn(), opened = vi.fn()
  const root = mount(fixture(changed, opened))
  const agent = createAgent()
  const triggerButton = get(root, "button")
  await read(agent, [btn(trigger)])
  await rejectStep(agent, closedError, label, "setValue", "Pear")
  expect(changed).not.toHaveBeenCalled()
  expect(opened).not.toHaveBeenCalled()
  expect(live("[role=listbox]")).toBeUndefined()

  triggerButton.click()
  const list = await waitForPopup("[role=listbox]")
  await read(agent, [btn("Dismiss", "c2"), btn("Dismiss", "c3")])
  await rejectStep(agent, miss(label, "Dismiss"), label, "setValue", "Pear")
  expect(changed).not.toHaveBeenCalled()
  expect(opened.mock.calls.map(([state]) => state)).toEqual([true])
  expect(live("[role=listbox]")).toBe(list)
  escape(get(root, "input[role=combobox]"))
  await waitForClose("[role=listbox]")
})

test.each([
  { name: "Autocomplete", fixture: components.autocomplete },
  { name: "Combobox", fixture: components.combobox },
])("currently offers two indistinguishable Dismiss buttons in an open $name", async ({ fixture }) => {
  const changed = vi.fn(), opened = vi.fn()
  const root = mount(fixture(changed, opened))
  const agent = createAgent()
  agent.snapshot()
  get(root, "button").click()
  await waitForPopup("[role=listbox]")
  await rejectStep(agent, '"Dismiss" names 2 components: c2 Dismiss, c3 Dismiss. Use a ref. A page tells them apart with a word in one label the other lacks, like a verb or the row\'s name.', "Dismiss", "press")
  expect(changed).not.toHaveBeenCalled()
  expect(opened.mock.calls.map(([state]) => state)).toEqual([true])
  expect(live("[role=listbox]")).toBeDefined()
  escape(get(root, "input[role=combobox]"))
  await waitForClose("[role=listbox]")
})

test("currently omits a ContextMenu and refuses its visible item after a right click", async () => {
  const clicked = vi.fn(), opened = vi.fn()
  const root = mount(components.contextMenu(clicked, opened))
  const agent = createAgent()
  await read(agent, [])
  await rejectStep(agent, miss("Photo actions"), "Photo actions", "press", "Copy photo")
  expect(opened).not.toHaveBeenCalled()
  expect(clicked).not.toHaveBeenCalled()

  const trigger = get(root, "#photo-actions")
  const { left, top } = trigger.getBoundingClientRect()
  trigger.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX: left + 5, clientY: top + 5 }))
  const menu = await waitForPopup("[role=menu]")
  expect(menu.textContent).toBe("Copy photo")
  await read(agent, [])
  await rejectStep(agent, miss("Copy photo"), "Copy photo", "press")
  await rejectStep(agent, miss("Photo actions"), "Photo actions", "setOpen", false)
  expect(clicked).not.toHaveBeenCalled()
  expect(opened.mock.calls.map(([state]) => state)).toEqual([true])
  expect(live("[role=menu]")).toBe(menu)
  escape(menu)
  await waitForClose("[role=menu]")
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

test("currently loses the default Fieldset.Legend name on a native radio group", async () => {
  const changed = vi.fn()
  const root = mount(components.fieldset(changed))
  const agent = createAgent()
  await read(agent, [shipping])
  const fieldset = get(root, "fieldset")
  expect(document.getElementById(fieldset.getAttribute("aria-labelledby") ?? "")?.textContent).toBe("Shipping speed")
  await rejectStep(agent, miss("Shipping speed"), "Shipping speed", "setValue", "Express")
  expect(changed).not.toHaveBeenCalled()
  expect(root.querySelector<HTMLInputElement>('[value="standard"]')?.checked).toBe(true)
  await expect(act(agent, "c1", "setValue", "Express")).resolves.toMatchObject({ ok: true })
  expect(changed).toHaveBeenCalledTimes(1)
  expect(agent.snapshot()).toEqual([{ ...shipping, value: "express" }])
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

test("currently lists Menubar triggers as buttons and cannot press an open command", async () => {
  const clicked = vi.fn(), opened = vi.fn()
  const root = mount(components.menubar(clicked, opened))
  const agent = createAgent()
  const triggers = [btn("File"), btn("Edit", "c2")]
  await read(agent, triggers)
  await rejectStep(agent, 'No button "Rename" in c1. Buttons: File.', "File", "press", "Rename")
  expect(clicked).not.toHaveBeenCalled()
  expect(opened).not.toHaveBeenCalled()

  get(root, "button").click()
  const menu = await waitForPopup("[role=menu]")
  await read(agent, triggers.map(entry => ({ ...entry, disabled: true, actions: [] })))
  expect(menu.textContent).toBe("Rename")
  await rejectStep(agent, miss("Rename", "File, Edit"), "Rename", "press")
  expect(clicked).not.toHaveBeenCalled()
  expect(opened.mock.calls.map(([state]) => state)).toEqual([true])
  expect(live("[role=menu]")).toBe(menu)
  escape(menu)
  await waitForClose("[role=menu]")
})

test("currently opens a NavigationMenu as a collapsible and omits the visible link", async () => {
  const changed = vi.fn()
  const root = mount(components.navigationMenu(changed))
  const agent = createAgent()
  const entry = { ref: "c1", component: "collapsible", label: "Documentation", open: false, actions: ["setOpen"] }
  await read(agent, [entry])
  await expect(act(agent, "Documentation", "setOpen", true)).resolves.toMatchObject({ ok: true })
  expect(changed).toHaveBeenCalledExactlyOnceWith("docs", expect.any(Object))
  await waitForPopup("#nav-content")
  await expect(act(agent, "Documentation", "setOpen", false)).resolves.toMatchObject({ ok: true })
  await waitForClose("#nav-content")

  changed.mockClear()
  get(root, "button").click()
  const content = await waitForPopup("#nav-content")
  const clicked = vi.fn()
  get(content, "a").addEventListener("click", clicked)
  await read(agent, [{ ...entry, open: true }])
  await rejectStep(agent, miss("API reference", "Documentation"), "API reference", "press")
  expect(clicked).not.toHaveBeenCalled()
  expect(changed.mock.calls.map(([value]) => value)).toEqual(["docs"])
  expect(live("#nav-content")).toBe(content)
  await expect(act(agent, "Documentation", "setOpen", false)).resolves.toMatchObject({ ok: true })
  expect(changed.mock.calls.map(([value]) => value)).toEqual(["docs", null])
  await waitForClose("#nav-content")
})

test("excludes a NumberField input and drives its increment as a button", async () => {
  const changed = vi.fn()
  const root = mount(components.numberField(changed))
  const agent = createAgent()
  const entries = [btn("Decrease quantity"), btn("Increase quantity", "c2")]
  const number = get(root, "input[aria-roledescription]") as HTMLInputElement
  await read(agent, entries)
  await rejectStep(agent, '"Quantity" names 2 components: c1 Decrease quantity, c2 Increase quantity. Use a ref. A page tells them apart with a word in one label the other lacks, like a verb or the row\'s name.', "Quantity", "setValue", 4)
  expect(changed).not.toHaveBeenCalled()
  expect(number.value).toBe("2")
  await press(agent, 'Pressed "+".', "Increase quantity")
  expect(changed).toHaveBeenCalledExactlyOnceWith(3, expect.any(Object))
  expect(number.value).toBe("3")
  expect(agent.snapshot()).toEqual(entries)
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

test("currently omits a PreviewCard link and its hover popup", async () => {
  const opened = vi.fn()
  const root = mount(components.previewCard(opened))
  const agent = createAgent()
  await read(agent, [])
  await rejectStep(agent, miss("Ada profile"), "Ada profile", "setOpen", true)
  expect(opened).not.toHaveBeenCalled()
  const trigger = get(root, "a")
  hover(trigger)
  const card = await waitForPopup("#profile-preview")
  expect(card.textContent).toBe("Designer at Acme")
  await read(agent, [])
  await rejectStep(agent, miss("Ada profile"), "Ada profile", "setOpen", false)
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

test("excludes a Slider's range input and never changes its value", async () => {
  const changed = vi.fn()
  const root = mount(components.slider(changed))
  const agent = createAgent()
  await read(agent, [])
  await rejectStep(agent, miss("Volume"), "Volume", "setValue", 35)
  expect(changed).not.toHaveBeenCalled()
  expect(root.querySelector<HTMLInputElement>('input[type="range"]')?.value).toBe("20")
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
