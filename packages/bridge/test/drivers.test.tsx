import { Accordion } from "@base-ui/react/accordion"
import { AlertDialog } from "@base-ui/react/alert-dialog"
import { Checkbox } from "@base-ui/react/checkbox"
import { Collapsible } from "@base-ui/react/collapsible"
import { Menu } from "@base-ui/react/menu"
import { Radio } from "@base-ui/react/radio"
import { RadioGroup } from "@base-ui/react/radio-group"
import { Select } from "@base-ui/react/select"
import { Switch } from "@base-ui/react/switch"
import { Tabs } from "@base-ui/react/tabs"
import { useState } from "react"
import { expect, test, vi } from "vitest"
import { createAgent, currentAgentStep } from "../src"
import { escape, until, visible } from "../src/dom"
import { get, html, mount } from "./fixtures/dom"
import { Country, CountryOptions, Modal } from "./fixtures/popups"

const act = (ref: string, action: string, ...args: unknown[]) => createAgent().act({ steps: [{ ref, action, args }] })
const sized = { display: "inline-block", width: 18, height: 18, border: "1px solid" }
const capture = () => expect(currentAgentStep()).toBeDefined()

test("reads and changes native text, textarea, select, checkbox, radio and button", async () => {
  const calls = vi.fn(capture)
  const root = mount(<>
    <label>Name <input defaultValue="Old" onChange={calls} /></label>
    <label>Notes <textarea defaultValue="Note" onChange={calls} /></label>
    <label>Theme <select defaultValue="light" onChange={calls}><option value="light">Light</option><option value="dark">Dark</option></select></label>
    <label>Active <input type="checkbox" onChange={calls} /></label>
    <fieldset><legend>Speed</legend>
      <label>Fast <input name="speed" type="radio" value="fast" defaultChecked onChange={calls} /></label>
      <label>Slow <input name="speed" type="radio" value="slow" onChange={calls} /></label>
    </fieldset>
    <button onClick={calls}>Save</button>
  </>)
  const agent = createAgent()
  expect(agent.snapshot()).toMatchObject([
    { component: "input", label: "Name", value: "Old" }, { component: "textarea", value: "Note" },
    { component: "select", value: "Light" }, { component: "checkbox", checked: false },
    { component: "radio", label: "Speed", value: "fast" }, { component: "button", label: "Save" },
  ])
  const result = await agent.act({ steps: [
    { ref: "Name", action: "setValue", args: [42] }, { ref: "Notes", action: "clear" },
    { ref: "Theme", action: "setValue", args: ["dark"] }, { ref: "Active", action: "setChecked", args: [true] },
    { ref: "Speed", action: "setValue", args: ["Slow"] }, { ref: "Save", action: "click" },
  ] })
  expect(result.error).toBeUndefined()
  expect(calls).toHaveBeenCalledTimes(6)
  expect((get(root, '[value=slow]') as HTMLInputElement).checked).toBe(true)
  expect(result.values).toMatchObject({ "c1 Name": "42", "c2 Notes": "", "c3 Theme": "Dark", "c4 Active": true, "c5 Speed": "slow" })
})

test.each(["press", "setValue"])("does not click a plain button on a mismatched %s", async action => {
  const save = vi.fn()
  mount(<button onClick={save}>Save</button>)
  const result = await act("Save", action, "Save changes")
  expect(result.error?.message).toContain('No button "Save changes"')
  expect(save).not.toHaveBeenCalled()
})

test.each([true, false])("prefers a plain button on a press tie (collapsible first: %s)", async collapsibleFirst => {
  const pressed = vi.fn(), toggled = vi.fn()
  const collapsible = <Collapsible.Root onOpenChange={toggled}><Collapsible.Trigger>Details</Collapsible.Trigger></Collapsible.Root>
  const button = <button onClick={pressed}>Details</button>
  mount(<>{collapsibleFirst ? collapsible : button}{collapsibleFirst ? button : collapsible}</>)
  await expect(act("Details", "press")).resolves.toMatchObject({ ok: true })
  expect(pressed).toHaveBeenCalledTimes(1)
  expect(toggled).not.toHaveBeenCalled()
})

test("pressing a collapsible with its own label toggles it", async () => {
  const toggled = vi.fn()
  mount(<Collapsible.Root onOpenChange={toggled}>
    <Collapsible.Trigger>Comments &amp; Docs 2</Collapsible.Trigger>
    <Collapsible.Panel>Notes</Collapsible.Panel>
  </Collapsible.Root>)
  const agent = createAgent()
  const ref = agent.snapshot()[0].ref
  const press = (label: string, target = ref) => agent.act({ steps: [{ ref: target, action: "press", args: [label] }] })
  await expect(press("Comments & Docs 2")).resolves.toMatchObject({ ok: true })
  expect(agent.snapshot()[0].open).toBe(true)
  await expect(press("Comments & Docs", "Comments & Docs")).resolves.toMatchObject({ ok: true })
  expect(agent.snapshot()[0].open).toBe(false)
  await expect(press("Different section")).resolves.toMatchObject({ ok: false })
  expect(toggled.mock.calls.map(([open]) => open)).toEqual([true, false])
})

test("refuses partial press text on an open collapsible", async () => {
  const toggled = vi.fn(), pressed = vi.fn()
  mount(<Collapsible.Root defaultOpen onOpenChange={toggled}>
    <Collapsible.Trigger>Advanced settings</Collapsible.Trigger>
    <Collapsible.Panel><button onClick={pressed}>Settings</button></Collapsible.Panel>
  </Collapsible.Root>)
  const result = await act("Advanced settings", "press", "Settings")
  expect(result.error?.message).toContain('No button "Settings"')
  expect(toggled).not.toHaveBeenCalled()
  expect(pressed).not.toHaveBeenCalled()
})

test("reads and changes Base UI checkbox, switch, radio, tabs, accordion and collapsible", async () => {
  const calls = vi.fn(capture)
  mount(<>
    <Checkbox.Root aria-label="Flag" style={sized} onCheckedChange={calls} />
    <Switch.Root aria-label="Live" style={sized} onCheckedChange={calls} />
    <RadioGroup aria-label="Mode" defaultValue="private" onValueChange={calls}>
      <Radio.Root aria-label="Private" value="private" style={sized} /><Radio.Root aria-label="Shared" value="shared" style={sized} />
    </RadioGroup>
    <Tabs.Root defaultValue="one" onValueChange={calls}>
      <Tabs.List aria-label="Tabs"><Tabs.Tab value="one">One</Tabs.Tab><Tabs.Tab value="two">Two</Tabs.Tab></Tabs.List>
      <Tabs.Panel value="one">First</Tabs.Panel><Tabs.Panel value="two">Second</Tabs.Panel>
    </Tabs.Root>
    <Accordion.Root onValueChange={calls}><Accordion.Item value="notes">
      <Accordion.Header><Accordion.Trigger>Notes</Accordion.Trigger></Accordion.Header>
      <Accordion.Panel>Some notes</Accordion.Panel>
    </Accordion.Item></Accordion.Root>
    <Collapsible.Root onOpenChange={calls}><Collapsible.Trigger>More info</Collapsible.Trigger><Collapsible.Panel>Extra</Collapsible.Panel></Collapsible.Root>
  </>)
  const agent = createAgent()
  expect(agent.snapshot().slice(0, 6)).toMatchObject([
    { component: "checkbox", checked: false }, { component: "switch", checked: false },
    { component: "radio", value: "private" }, { component: "tabs", value: "One" },
    { component: "accordion", value: [] }, { component: "collapsible", open: false },
  ])
  const result = await agent.act({ steps: [
    { ref: "Flag", action: "setChecked", args: [true] },
    { ref: "Live", action: "setChecked", args: [true] },
    { ref: "Mode", action: "setValue", args: ["Shared"] },
    { ref: "Two", action: "press" },
    { ref: "Notes", action: "open" },
    { ref: "Notes", action: "open" },
    { ref: "Notes", action: "toggle" },
    { ref: "Notes", action: "close" },
    { ref: "More info", action: "setOpen", args: [false] },
    { ref: "More info", action: "setOpen", args: [true] },
    { ref: "More info", action: "setOpen", args: [false] },
  ] })
  expect(result.error).toBeUndefined()
  expect(calls).toHaveBeenCalledTimes(8)
  for (const index of [5, 7, 8]) expect(result.steps[index].changes).toBeUndefined()
})

test.each(["switch", "checkbox"])("reads native checkbox state with role %s", async role => {
  const root = html(`<label>Flag <input type="checkbox" role="${role}" checked></label>`)
  const box = get(root, "input") as HTMLInputElement
  const clicks = vi.fn()
  box.addEventListener("click", clicks)
  const agent = createAgent()
  expect(agent.snapshot()).toMatchObject([{ component: role, checked: true }])
  expect((await agent.act({ steps: [{ ref: "Flag", action: "setChecked", args: [false] }] })).ok).toBe(true)
  expect(box.checked).toBe(false)
  expect(clicks).toHaveBeenCalledTimes(1)
  box.indeterminate = true
  expect(agent.snapshot()).toMatchObject([{ component: role, checked: "mixed" }])
})

test.each([false, true])("only drives the reachable state of a mixed checkbox (%s)", async checked => {
  const root = html('<label>Mixed <input type="checkbox"></label>')
  const box = get(root, "input") as HTMLInputElement
  const clicks = vi.fn()
  box.addEventListener("click", clicks)
  box.indeterminate = true
  box.checked = checked
  expect((await act("Mixed", "setChecked", checked)).error?.message).toContain('didn\'t take: it is still "mixed"')
  expect(clicks).not.toHaveBeenCalled()
  expect((await act("Mixed", "setChecked", !checked)).ok).toBe(true)
  expect(clicks).toHaveBeenCalledTimes(1)
  expect(box.indeterminate).toBe(false)
  expect(box.checked).toBe(!checked)
})

test("waits for a controlled field to take before the next step", async () => {
  const save = vi.fn()
  function Form() {
    const [value, setValue] = useState("Before")
    return <><input aria-label="Name" value={value} onChange={event => {
      const next = event.target.value
      setTimeout(() => setValue(next), 150)
    }} /><button onClick={() => save(value)}>Save</button></>
  }
  mount(<Form />)
  const result = await createAgent().act({ steps: [{ ref: "Name", action: "setValue", args: ["After"] }, { ref: "Save", action: "press" }] })
  expect(result.ok).toBe(true)
  expect(save).toHaveBeenCalledExactlyOnceWith("After")
})

test("reports a vetoed Select change and returns with the Select closed", async () => {
  const opened = vi.fn((_: boolean) => capture())
  const changed = vi.fn(capture)
  const root = mount(Country({ defaultValue: "us", onOpenChange: opened, onValueChange: (_, details) => {
    changed()
    details.cancel()
  } }))
  expect((await act("Country", "setValue", "Germany")).error?.message).toContain('didn\'t take: it is still "United States"')
  expect(changed).toHaveBeenCalledTimes(1)
  expect(opened.mock.calls.map(call => call[0])).toEqual([true, false])
  expect(get(root, "button").getAttribute("aria-expanded")).toBe("false")
})

test.each(["Pick country", "Unknown"])("cleans up after an unknown Select item %s and stops before Save", async label => {
  const save = vi.fn()
  const opened = vi.fn()
  mount(<>{Country({ onOpenChange: opened })}<button onClick={save}>Save</button></>)
  const result = await createAgent().act({ steps: [
    { ref: "Country", action: "setValue", args: [label] }, { ref: "Save", action: "press" },
  ] })
  expect(result.error?.message).toContain(`No item "${label}"`)
  expect(opened.mock.calls.map(call => call[0])).toEqual([true, false])
  expect(save).not.toHaveBeenCalled()
  expect([...document.querySelectorAll<HTMLElement>("[role=listbox]")].some(visible)).toBe(false)
})

test("a satisfied option dispatches no click and preserves a person-opened list", async () => {
  const root = mount(Country({ defaultValue: "us" }))
  const listener = vi.fn()
  document.addEventListener("click", listener)
  try {
    expect((await act("Country", "setValue", "United States")).ok).toBe(true)
    expect(listener).toHaveBeenCalledTimes(1)
    expect([...document.querySelectorAll<HTMLElement>("[role=listbox]")].some(visible)).toBe(false)
    get(root, "button").click()
    expect(await until(() => !![...document.querySelectorAll<HTMLElement>("[role=listbox]")].some(visible))).toBe(true)
    listener.mockClear()
    expect((await act("Country", "setValue", "United States")).ok).toBe(true)
    expect(listener).not.toHaveBeenCalled()
    expect(document.querySelector("[role=listbox]")).not.toBeNull()
    escape(get(document, "[role=listbox]"))
    expect(await until(() => ![...document.querySelectorAll<HTMLElement>("[role=listbox]")].some(visible))).toBe(true)
  } finally {
    document.removeEventListener("click", listener)
  }
})

test("reopens a custom-display Select to verify the selected option", async () => {
  const changed = vi.fn()
  const opened = vi.fn()
  const root = mount(Country({ defaultValue: "us", onValueChange: changed, onOpenChange: opened }, { display: true }))
  expect((await act("Country", "setValue", "Germany")).error).toBeUndefined()
  expect(changed).toHaveBeenCalledExactlyOnceWith("de", expect.any(Object))
  expect(opened.mock.calls.map(call => call[0])).toEqual([true, false, true, false])
  expect(get(root, "button").textContent).toBe("de")
})

test("refuses a multiple Select without selecting anything", async () => {
  const changed = vi.fn()
  const opened = vi.fn()
  const root = mount(<Select.Root multiple defaultValue={["us"]} onValueChange={changed} onOpenChange={opened}>
    <Select.Trigger aria-label="Countries"><Select.Value /></Select.Trigger><CountryOptions />
  </Select.Root>)
  expect((await act("Countries", "setValue", "Germany")).error?.message).toContain("takes no setValue now. It takes: setOpen.")
  expect(get(root, "button").textContent).toBe("us")
  expect(changed).not.toHaveBeenCalled()
  expect(opened.mock.calls.map(call => call[0])).toEqual([true, false])
  expect([...document.querySelectorAll<HTMLElement>("[role=listbox]")].some(visible)).toBe(false)
})

test("presses a person-opened menu without clicking its trigger and checks radio vetoes", async () => {
  const clicked = vi.fn(capture)
  const changed = vi.fn(capture)
  const root = mount(<Menu.Root>
    <Menu.Trigger>Actions</Menu.Trigger>
    <Menu.Portal><Menu.Positioner><Menu.Popup style={{ minWidth: 120 }}>
      <Menu.Item style={{ padding: 5 }} onClick={clicked}>Run</Menu.Item>
      <Menu.RadioGroup value="one" onValueChange={(_, details) => { changed(); details.cancel() }}>
        <Menu.RadioItem value="one">One</Menu.RadioItem><Menu.RadioItem value="two">Two</Menu.RadioItem>
      </Menu.RadioGroup>
      <Menu.CheckboxItem>Flag</Menu.CheckboxItem>
    </Menu.Popup></Menu.Positioner></Menu.Portal>
  </Menu.Root>)
  const agent = createAgent()
  const trigger = get(root, "button")
  const opened = vi.fn()
  trigger.addEventListener("click", opened)
  trigger.click()
  expect(await until(() => !!document.querySelector("[role=menuitem]"))).toBe(true)
  expect((await agent.act({ steps: [{ ref: "Actions", action: "press", args: ["One"] }] })).ok).toBe(true)
  expect(changed).not.toHaveBeenCalled()
  expect((await agent.act({ steps: [{ ref: "Actions", action: "press", args: ["Two"] }] })).error?.message).toContain("didn't take")
  expect(changed).toHaveBeenCalledTimes(1)
  expect((await agent.act({ steps: [{ ref: "Actions", action: "press", args: ["Flag"] }] })).ok).toBe(true)
  expect(get(document, "[role=menuitemcheckbox]").getAttribute("aria-checked")).toBe("true")
  expect((await agent.act({ steps: [{ ref: "Actions", action: "press", args: ["Run"] }] })).ok).toBe(true)
  expect(clicked).toHaveBeenCalledTimes(1)
  expect(opened).toHaveBeenCalledTimes(1)
  expect(document.querySelector("[role=menu]")).toBeNull()
})

test("opens and closes dialogs and alert dialogs with attributed callbacks", async () => {
  const close = vi.fn(capture)
  mount(<Modal onClose={close} />)
  const agent = createAgent()
  expect((await agent.act({ steps: [
    { ref: "Open Details", action: "setOpen", args: [true] },
    { ref: "Details", action: "press", args: ["Close"] },
  ] })).ok).toBe(true)
  expect(close).toHaveBeenCalledTimes(1)
  const changed = vi.fn(capture)
  mount(<AlertDialog.Root defaultOpen onOpenChange={changed}>
    <AlertDialog.Portal><AlertDialog.Popup style={{ position: "fixed", left: 150, top: 100, padding: 20 }}>
      <AlertDialog.Title>Warning</AlertDialog.Title><AlertDialog.Close>Dismiss</AlertDialog.Close>
    </AlertDialog.Popup></AlertDialog.Portal>
  </AlertDialog.Root>)
  expect((await act("Warning", "setOpen", false)).error).toBeUndefined()
  expect(changed).toHaveBeenCalledTimes(1)
})

test("a controlled secret text field can refuse a write without revealing it", async () => {
  const changed = vi.fn()
  const root = mount(<input aria-label="Password" type="password" value="private" onChange={changed} />)
  const result = await act("Password", "setValue", "guess")
  expect(result.ok).toBe(true)
  expect(changed).toHaveBeenCalledTimes(1)
  expect((get(root, "input") as HTMLInputElement).value).toBe("private")
  expect(JSON.stringify(result)).not.toContain("private")
})

test("stops before Save when an unchanged Select display is indistinguishable from a veto", async () => {
  const changed = vi.fn()
  const opened = vi.fn()
  const save = vi.fn()
  const root = mount(<><Select.Root defaultValue="us" onValueChange={changed} onOpenChange={opened}>
    <Select.Trigger aria-label="Country"><Select.Value>{() => "United States"}</Select.Value></Select.Trigger>
    <CountryOptions />
  </Select.Root><button onClick={save}>Save</button></>)
  const result = await createAgent().act({ steps: [
    { ref: "Country", action: "setValue", args: ["Germany"] },
    { ref: "Save", action: "press" },
  ] })
  expect(result.error?.message).toContain("didn't take")
  expect(changed).toHaveBeenCalledExactlyOnceWith("de", expect.any(Object))
  expect(opened.mock.calls.map(call => call[0])).toEqual([true, false])
  expect(save).not.toHaveBeenCalled()
  expect(get(root, "button").textContent).toBe("United States")
})
