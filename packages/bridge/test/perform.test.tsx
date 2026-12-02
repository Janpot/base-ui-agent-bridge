import { Accordion } from "@base-ui/react/accordion"
import { AlertDialog } from "@base-ui/react/alert-dialog"
import { Checkbox } from "@base-ui/react/checkbox"
import { Collapsible } from "@base-ui/react/collapsible"
import { Dialog } from "@base-ui/react/dialog"
import { Input } from "@base-ui/react/input"
import { Menu } from "@base-ui/react/menu"
import { Radio } from "@base-ui/react/radio"
import { RadioGroup } from "@base-ui/react/radio-group"
import { Select } from "@base-ui/react/select"
import { Switch } from "@base-ui/react/switch"
import { Tabs } from "@base-ui/react/tabs"
import { useRef, useState } from "react"
import { flushSync } from "react-dom"
import { expect, test, vi } from "vitest"
import { createAgent } from "../src"
import { escape, until, visible } from "../src/dom"
import { get, html, mount } from "./fixtures/dom"
import { countries, Country, CountryOptions } from "./fixtures/popups"

type Agent = ReturnType<typeof createAgent>
const set = (agent: Agent, ref: string, action: string, ...args: unknown[]) =>
  agent.act({ steps: [{ ref, action, args }] })
const sized = { display: "inline-block", width: 20, height: 20 }
const popupStyle = { position: "fixed", left: 140, top: 90, padding: 20 } as const

function afterFramePairs(pairs: number, run: () => void) {
  let remaining = pairs * 2
  let frame = requestAnimationFrame(tick)
  function tick() {
    if (--remaining === 0) run()
    else frame = requestAnimationFrame(tick)
  }
  return () => cancelAnimationFrame(frame)
}

test.each(["before Save", "after Preview"] as const)("checks for a delayed checkbox reset %s", async when => {
  const save = vi.fn()
  const preview = vi.fn()
  const duringApproval = when === "before Save"
  let reset!: () => void
  let release!: () => void
  const resetDone = new Promise<void>(resolve => { reset = resolve })
  const resetReady = new Promise<void>(resolve => { release = resolve })
  function Filters() {
    const [image, setImage] = useState(false)
    return <>
      <input aria-label="Search" onChange={() => {
        void resetReady.then(() => afterFramePairs(duringApproval ? 2 : 5, () => {
          flushSync(() => setImage(false))
          reset()
        }))
      }} />
      <Checkbox.Root aria-label="Image" style={sized} checked={image} onCheckedChange={setImage} />
      <button onClick={() => { preview(); release() }}>Preview</button>
      <button onClick={save}>Save</button>
    </>
  }
  mount(<Filters />)
  const agent = createAgent({ async allow(step) {
    if (duringApproval && step.label === "Save") {
      release()
      await resetDone
    }
    return true
  } })
  const result = await agent.act({ steps: [
    { ref: "Search", action: "setValue", args: ["vision"] },
    { ref: "Image", action: "setChecked", args: [true] },
    { ref: duringApproval ? "Save" : "Preview", action: "press" },
  ] })
  expect(result).toMatchObject({ ok: !duringApproval, values: { "c2 Image": false } })
  expect(result.steps.map(step => step.step)).toEqual(duringApproval ? [0, 1] : [0, 1, 2])
  if (duringApproval) expect(result.error).toEqual({
    step: 1, message: expect.stringMatching(/Image .*didn't last: it is false now\. 1 step didn't run\./),
  })
  expect(save).not.toHaveBeenCalled()
  expect(preview).toHaveBeenCalledTimes(duringApproval ? 0 : 1)
  if (!duringApproval) expect(result.steps[2].changes).toBeUndefined()
})

test.each([
  { button: "Add", entries: ["Buy milk"], final: "" },
  { button: "Add", entries: ["Buy milk", "Walk dog"], final: "" },
  { button: "Send", entries: ["Hello"], final: "" },
  { button: "Submit", entries: ["feedback"], final: "" },
  { button: "+", entries: ["4"], final: "5" },
])("accepts $button consuming a field ($entries)", async ({ button, entries, final }) => {
  const pressed = vi.fn()
  function Form() {
    const [value, setValue] = useState("")
    const commit = () => {
      pressed(value)
      setValue(button === "+" ? String(Number(value) + 1) : "")
    }
    return <form onSubmit={event => { event.preventDefault(); commit() }}>
      <Input aria-label="Entry" value={value} onValueChange={setValue} />
      {button === "Submit" ? <button type="submit">{button}</button> :
        <button type="button" onClick={commit}>{button}</button>}
    </form>
  }
  const root = mount(<Form />)
  const result = await createAgent().act({ steps: entries.flatMap(value => [
    { ref: "Entry", action: "setValue", args: [value] },
    { ref: button, action: "press" },
  ]) })
  expect(pressed.mock.calls).toEqual(entries.map(value => [value]))
  expect(root.querySelector("input")?.value).toBe(final)
  expect(result).toMatchObject({ ok: true, steps: Array.from({ length: entries.length * 2 }, (_, step) => ({ step })) })
})

test.each(["menu", "dialog"] as const)("retires prior writes after pressing a %s item", async kind => {
  const pressed = vi.fn()
  function Example() {
    const [value, setValue] = useState("")
    const commit = () => { pressed(value); setValue("") }
    return <>
      <Input aria-label="Entry" value={value} onValueChange={setValue} />
      {kind === "menu" ? <Menu.Root modal={false}><Menu.Trigger>Options</Menu.Trigger>
        <Menu.Portal><Menu.Positioner><Menu.Popup><Menu.Item onClick={commit}>Apply</Menu.Item></Menu.Popup></Menu.Positioner></Menu.Portal>
      </Menu.Root> : <Dialog.Root><Dialog.Trigger>Options</Dialog.Trigger>
        <Dialog.Portal><Dialog.Popup style={popupStyle}><Dialog.Title>Options</Dialog.Title>
          <Dialog.Close onClick={commit}>Apply</Dialog.Close>
        </Dialog.Popup></Dialog.Portal>
      </Dialog.Root>}
    </>
  }
  mount(<Example />)
  const result = await createAgent().act({ steps: [
    { ref: "Entry", action: "setValue", args: ["Draft"] },
    { ref: "Options", action: "press", args: ["Apply"] },
  ] })
  expect(pressed).toHaveBeenCalledExactlyOnceWith("Draft")
  expect(result).toMatchObject({ ok: true, steps: [{ step: 0 }, { step: 1 }], values: { "c1 Entry": "" } })
})

test("reports Select all as lost when unchecking its dependent item", async () => {
  function Selection() {
    const [all, setAll] = useState(false)
    const [one, setOne] = useState(false)
    return <>
      <Checkbox.Root aria-label="Select all" style={sized} checked={all} onCheckedChange={checked => {
        setAll(checked)
        setOne(checked)
      }} />
      <Checkbox.Root aria-label="One" style={sized} checked={one} onCheckedChange={checked => {
        setOne(checked)
        if (!checked) setAll(false)
      }} />
    </>
  }
  mount(<Selection />)
  const ask = vi.fn(() => true)
  const result = await createAgent({ allow: ask }).act({ steps: [
    { ref: "Select all", action: "setChecked", args: [true] },
    { ref: "One", action: "setChecked", args: [false] },
    { ref: "One", action: "setChecked", args: [true] },
    { ref: "One", action: "expect", args: [true] },
  ] })
  expect(result).toMatchObject({
    ok: false,
    error: { step: 0, message: "The change to Select all (c1) didn't last: it is false now. " +
      "Step 2 already ran and was left in place. 2 steps didn't run." },
    steps: [{ step: 0 }, { step: 1 }],
    values: { "c1 Select all": false, "c2 One": false },
  })
  expect(ask).toHaveBeenCalledTimes(2)
})

test.each([false, true])("rechecks Select after a non-press only if the display matches the option label (custom: %s)", async custom => {
  const opened = vi.fn()
  function Settings() {
    const [country, setCountry] = useState<string | null>("us")
    return <>
      {Country({ value: country, onValueChange: setCountry, onOpenChange: opened }, { display: custom })}
      <Collapsible.Root onOpenChange={open => { if (open) setCountry("us") }}>
        <Collapsible.Trigger>Reset</Collapsible.Trigger><Collapsible.Panel>Reset options</Collapsible.Panel>
      </Collapsible.Root>
    </>
  }
  mount(<Settings />)
  const result = await createAgent().act({ steps: [
    { ref: "Country", action: "setValue", args: ["Germany"] },
    { ref: "Reset", action: "setOpen", args: [true] },
  ] })
  expect(result.ok).toBe(custom)
  expect(result.steps.map(step => step.step)).toEqual([0, 1])
  if (!custom) expect(result.error).toEqual({ step: 0, message: expect.stringContaining('it is "United States" now') })
  expect(opened.mock.calls.map(([open]) => open)).toEqual(custom ? [true, false, true, false] : [true, false])
})

test.each([
  ["input", '<input aria-label="Target" value="Before">', "clear", undefined],
  ["textarea", '<textarea aria-label="Target">Before</textarea>', "setValue", "After"],
  ["native checkbox", '<input aria-label="Target" type="checkbox">', "setChecked", true],
  ["native switch", '<input aria-label="Target" type="checkbox" role="switch">', "setChecked", true],
  ["native radio", '<fieldset><legend>Target</legend><input type="radio" name="choice" value="before" checked>' +
    '<input type="radio" name="choice" value="after"></fieldset>', "setValue", "after"],
  ["native Select", '<select aria-label="Target"><option value="before">Same</option>' +
    '<option value="after">Same</option></select>', "setValue", "after"],
] as const)("accepts a Reset press restoring the default on %s", async (_kind, markup, action, arg) => {
  const root = html(`<form>${markup}<button type="reset">Reset</button></form>`)
  const agent = createAgent()
  const before = agent.snapshot()
  const reset = vi.fn(() => {
    const field = root.querySelector<HTMLInputElement>("input[type=radio]:checked") ?? root.querySelector("input,textarea,select")!
    return field instanceof HTMLInputElement && field.type === "checkbox" ? field.checked : field.value
  })
  root.querySelector("form")!.onreset = reset
  const result = await agent.act({ steps: [
    { ref: "Target", action, args: arg === undefined ? [] : [arg] },
    { ref: "Reset", action: "press" },
  ] })
  expect(reset).toHaveBeenCalledTimes(1)
  expect(reset).toHaveReturnedWith(arg ?? "")
  expect(agent.snapshot()).toEqual(before)
  expect(result).toMatchObject({ ok: true, steps: [{ step: 0 }, { step: 1 }] })
})

test.each(["", "private"])("handles a native Select with no readable selection (%s)", async value => {
  const root = html('<select aria-label="Target"><option value="before">Before</option>' +
    '<option value="after">After</option><option value="private" data-agent-secret>Private choice</option>' +
    '</select><input aria-label="Reset">')
  root.querySelector("input")!.oninput = () => { root.querySelector("select")!.value = value }
  const result = await createAgent().act({ steps: [
    { ref: "Target", action: "setValue", args: ["after"] },
    { ref: "Reset", action: "setValue", args: ["yes"] },
  ] })
  expect(result.steps.map(step => step.step)).toEqual([0, 1])
  if (value) {
    expect(result.ok).toBe(true)
    expect(JSON.stringify(result)).not.toContain("Private choice")
  } else {
    expect(result).toMatchObject({
      ok: false, error: { step: 0, message: expect.stringContaining("it is null now") },
      values: { "c1 Target": null },
    })
  }
})

test.each(["switch", "radio"] as const)("rechecks Base UI %s state written after a press", async kind => {
  function Settings() {
    const [enabled, setEnabled] = useState(false)
    return <>
      {kind === "switch"
        ? <Switch.Root aria-label="Target" style={sized} checked={enabled} onCheckedChange={setEnabled} />
        : <RadioGroup aria-label="Target" value={enabled ? "on" : "off"} onValueChange={value => setEnabled(value === "on")}>
          <Radio.Root aria-label="Off" value="off" style={sized} /><Radio.Root aria-label="On" value="on" style={sized} />
        </RadioGroup>}
      <button>Start</button>
      <input aria-label="Reset" onChange={() => setEnabled(false)} />
    </>
  }
  mount(<Settings />)
  const result = await createAgent().act({ steps: [
    { ref: "Start", action: "press" },
    { ref: "Target", action: kind === "switch" ? "setChecked" : "setValue", args: [kind === "switch" ? true : "on"] },
    { ref: "Reset", action: "setValue", args: ["yes"] },
  ] })
  expect(result).toMatchObject({
    ok: false, error: { step: 1, message: expect.stringContaining(kind === "switch" ? "it is false now" : 'it is "off" now') },
    steps: [{ step: 0 }, { step: 1 }, { step: 2 }],
  })
})

test("reports the earliest lost value and identifies the completed later steps", async () => {
  const root = html('<form><input aria-label="First"><input aria-label="Second"></form><input aria-label="Reset">')
  root.querySelector<HTMLInputElement>('[aria-label="Reset"]')!.oninput = () => root.querySelector("form")!.reset()
  const result = await createAgent().act({ steps: [
    { ref: "Second", action: "setValue", args: ["Written first"] },
    { ref: "First", action: "setValue", args: ["Written second"] },
    { ref: "Reset", action: "setValue", args: ["yes"] },
  ] })
  expect(result).toMatchObject({
    ok: false,
    error: { step: 0, message: 'The change to Second (c2) didn\'t last: it is "" now. ' +
      "Steps 2–3 already ran and were left in place." },
    steps: [{ step: 0 }, { step: 1 }, { step: 2 }],
  })
})

test.each(["data-agent-hidden", "data-agent-secret"])("omits a lost value the app later marks %s", async mark => {
  const root = html('<button>Start</button><input aria-label="Target" value="Public"><button>Save</button>')
  const field = root.querySelector("input")!
  const [, save] = root.querySelectorAll("button")
  const clicked = vi.fn()
  save.onclick = clicked
  const result = await createAgent({ allow(step) {
    if (step.label === "Save") {
      field.value = "private value"
      afterFramePairs(4, () => field.setAttribute(mark, ""))
    }
    return true
  } }).act({ steps: [
    { ref: "Start", action: "press" },
    { ref: "Target", action: "setValue", args: ["Public"] },
    { ref: "Save", action: "press" },
  ] })
  expect(result.error).toEqual({ step: 1, message: "The change at step 2 didn't last. 1 step didn't run." })
  expect(JSON.stringify(result)).not.toContain("private value")
  expect(clicked).not.toHaveBeenCalled()
})

test("checks only the latest set on a control even when addressed by a different ref", async () => {
  mount(<Checkbox.Root aria-label="Image" style={sized} />)
  const agent = createAgent()
  const checkbox = agent.snapshot()[0]
  const result = await agent.act({ steps: [
    { ref: "Image", action: "setChecked", args: [true] },
    { ref: checkbox.ref, action: "setChecked", args: [false] },
  ] })
  expect(result).toMatchObject({ ok: true, steps: [{ step: 0 }, { step: 1 }], values: { "c1 Image": false } })
})

test("skips a field whose tab was left and does not recheck tab selection", async () => {
  mount(<Tabs.Root defaultValue="general">
    <Tabs.List aria-label="Settings">
      <Tabs.Tab value="general">General</Tabs.Tab><Tabs.Tab value="filters">Filters</Tabs.Tab>
      <Tabs.Tab value="actions">Actions</Tabs.Tab>
    </Tabs.List>
    <Tabs.Panel value="general">General settings</Tabs.Panel>
    <Tabs.Panel value="filters"><input aria-label="Search" /></Tabs.Panel>
    <Tabs.Panel value="actions"><button>Review</button></Tabs.Panel>
  </Tabs.Root>)
  const result = await createAgent().act({ steps: [
    { ref: "Settings", action: "setValue", args: ["Filters"] },
    { ref: "Search", action: "setValue", args: ["vision"] },
    { ref: "Actions > Review", action: "press" },
  ] })
  expect(result).toMatchObject({
    ok: true, steps: [{ step: 0 }, { step: 1 }, { step: 2 }],
    values: { "c1 Settings": "Actions", "c2 Search": "vision" },
  })
})

test("stops a read-only step when looking behind a tab revealed a lost value", async () => {
  const root = mount(<>
    <input aria-label="Search" />
    <Tabs.Root defaultValue="general" onValueChange={() => {
      root.querySelector<HTMLInputElement>('input[aria-label="Search"]')!.value = ""
    }}>
      <Tabs.List aria-label="Settings">
        <Tabs.Tab value="general">General</Tabs.Tab><Tabs.Tab value="details">Details</Tabs.Tab>
      </Tabs.List>
      <Tabs.Panel value="general">General settings</Tabs.Panel>
      <Tabs.Panel value="details"><input aria-label="Name" defaultValue="Atlas" /></Tabs.Panel>
    </Tabs.Root>
  </>)
  const result = await createAgent().act({ steps: [
    { ref: "Search", action: "setValue", args: ["vision"] },
    { ref: "Details > Name", action: "expect", args: ["Atlas"] },
  ] })
  expect(result).toMatchObject({
    ok: false, error: { step: 0, message: expect.stringContaining("1 step didn't run.") },
    steps: [{ step: 0 }], values: { "c2 Settings": "General" },
  })
})

test("allows a later step to close an accordion and collapsible opened by earlier steps", async () => {
  mount(<Accordion.Root aria-label="Settings">
    <Accordion.Item value="filters">
      <Accordion.Header><Accordion.Trigger>Filters</Accordion.Trigger></Accordion.Header>
      <Accordion.Panel>
        <Collapsible.Root><Collapsible.Trigger>More</Collapsible.Trigger>
          <Collapsible.Panel>More filters</Collapsible.Panel>
        </Collapsible.Root>
      </Accordion.Panel>
    </Accordion.Item>
  </Accordion.Root>)
  const result = await createAgent().act({ steps: [
    { ref: "Settings", action: "open", args: ["Filters"] },
    { ref: "More", action: "setOpen", args: [true] },
    { ref: "More", action: "setOpen", args: [false] },
    { ref: "Settings", action: "close", args: ["Filters"] },
  ] })
  expect(result).toMatchObject({ ok: true, steps: [{ step: 0 }, { step: 1 }, { step: 2 }, { step: 3 }] })
  expect(result.open).toBeUndefined()
})

test("does not recheck a closed menu checkbox or a secret field the app cleared", async () => {
  const checked = vi.fn()
  function Settings() {
    const [password, setPassword] = useState("")
    const [flag, setFlag] = useState(false)
    return <>
      <input aria-label="Password" type="password" value={password} onChange={event => setPassword(event.target.value)} />
      <Menu.Root modal={false}><Menu.Trigger>Options</Menu.Trigger><Menu.Portal><Menu.Positioner>
        <Menu.Popup><Menu.CheckboxItem checked={flag} closeOnClick onCheckedChange={value => {
          setFlag(value)
          checked(value)
        }}>Flag</Menu.CheckboxItem></Menu.Popup>
      </Menu.Positioner></Menu.Portal></Menu.Root>
      <button onClick={() => { setFlag(false); setPassword("") }}>Reset</button>
    </>
  }
  const root = mount(<Settings />)
  const result = await createAgent().act({ steps: [
    { ref: "Password", action: "setValue", args: ["secret"] },
    { ref: "Options", action: "press", args: ["Flag"] },
    { ref: "Reset", action: "press" },
  ] })
  expect(result).toMatchObject({ ok: true, steps: [{ step: 0 }, { step: 1 }, { step: 2 }] })
  expect(checked.mock.calls).toEqual([[true]])
  expect(get(root, "button[aria-haspopup=menu]").getAttribute("aria-expanded")).toBe("false")
  expect((get(root, "input") as HTMLInputElement).value).toBe("")
})

test.each([20, 45])("verifies a controlled field that takes after %s frame pairs", async pairs => {
  const changed = vi.fn()
  let cancel: (() => void) | undefined
  function Field() {
    const [value, setValue] = useState("Before")
    return <input aria-label="Name" value={value} onChange={event => {
      changed()
      const next = event.target.value
      cancel = afterFramePairs(pairs, () => setValue(next))
    }} />
  }
  const root = mount(<Field />)
  const field = get(root, "input") as HTMLInputElement
  try {
    const result = await set(createAgent(), "Name", "setValue", "After")
    expect(changed).toHaveBeenCalledTimes(1)
    if (pairs === 20) {
      expect(result.ok).toBe(true)
      expect(field.value).toBe("After")
    } else {
      expect(result.error?.message).toBe('setValue on Name (c1) didn\'t take: it is still "Before".')
      expect(field.value).toBe("Before")
      expect(await until(() => field.value === "After")).toBe(true)
    }
  } finally {
    cancel?.()
  }
})

// Controls with their own pre-verification wait need a later frame to reach the step's settle.
const rollbacks = [
  ["input", "setValue", "After", "Before", 2],
  ["textarea", "setValue", "After", "Before", 2],
  ["native checkbox", "setChecked", true, false, 2],
  ["checkbox", "setChecked", true, false, 2],
  ["switch", "setChecked", true, false, 2],
  ["native select", "setValue", "After", "Before", 2],
  ["native radio", "setValue", "After", "before", 2],
  ["radio", "setValue", "After", "before", 2],
  ["tabs", "setValue", "After", "Before", 8],
  ["accordion", "open", "After", [], 6],
  ["collapsible", "setOpen", true, false, 8],
  ["select", "setValue", "Germany", "United States", 8],
  ["menu checkbox", "press", "Flag", false, 8],
  ["menu radio", "press", "After", false, 8],
] as const

test.each(rollbacks.flatMap(([kind, action, arg, before, frame]) =>
  [1, frame, "2 frames", "3 frames", "40 ms"].map(when => ({ kind, action, arg, before, when }))))(
  "stops before Save when $kind rolls back after $when",
  async ({ kind, action, arg, before, when }) => {
    const changed = vi.fn()
    const save = vi.fn()
    const initial = kind === "select" ? "us" : kind === "input" || kind === "textarea" ? "Before" : "before"
    function Example() {
      const [accepted, setAccepted] = useState(false)
      const take = () => {
        changed()
        setAccepted(true)
        if (when === "40 ms") {
          setTimeout(() => setAccepted(false), 40)
          return
        }
        let remaining = typeof when === "number" ? when : parseInt(when, 10)
        const revert = () => {
          if (--remaining) requestAnimationFrame(revert)
          else if (typeof when === "number") flushSync(() => setAccepted(false))
          else setAccepted(false)
        }
        requestAnimationFrame(revert)
      }
      const value = accepted ? "after" : initial
      return ({
        input: <input aria-label="Target" value={accepted ? "After" : initial} onChange={take} />,
        textarea: <textarea aria-label="Target" value={accepted ? "After" : initial} onChange={take} />,
        "native checkbox": <input aria-label="Target" type="checkbox" checked={accepted} onChange={take} />,
        checkbox: <Checkbox.Root aria-label="Target" style={sized} checked={accepted} onCheckedChange={take} />,
        switch: <Switch.Root aria-label="Target" style={sized} checked={accepted} onCheckedChange={take} />,
        "native select": <select aria-label="Target" value={value} onChange={take}>
          <option value="before">Before</option><option value="after">After</option>
        </select>,
        "native radio": <fieldset><legend>Target</legend>
          <label>Before<input name="rollback" type="radio" value="before" checked={!accepted} onChange={take} /></label>
          <label>After<input name="rollback" type="radio" value="after" checked={accepted} onChange={take} /></label>
        </fieldset>,
        radio: <RadioGroup aria-label="Target" value={value} onValueChange={take}>
          <Radio.Root aria-label="Before" value="before" style={sized} /><Radio.Root aria-label="After" value="after" style={sized} />
        </RadioGroup>,
        tabs: <Tabs.Root value={value} onValueChange={take}><Tabs.List aria-label="Target">
          <Tabs.Tab value="before">Before</Tabs.Tab><Tabs.Tab value="after">After</Tabs.Tab>
        </Tabs.List><Tabs.Panel value="before">Before panel</Tabs.Panel><Tabs.Panel value="after">After panel</Tabs.Panel></Tabs.Root>,
        accordion: <Accordion.Root value={accepted ? ["after"] : []} onValueChange={take}>
          <Accordion.Item value="after"><Accordion.Header><Accordion.Trigger>After</Accordion.Trigger></Accordion.Header>
            <Accordion.Panel>Panel</Accordion.Panel>
          </Accordion.Item>
        </Accordion.Root>,
        collapsible: <Collapsible.Root open={accepted} onOpenChange={take}>
          <Collapsible.Trigger>Target</Collapsible.Trigger><Collapsible.Panel>Panel</Collapsible.Panel>
        </Collapsible.Root>,
        select: Country({ value: accepted ? "de" : initial, onValueChange: take }, { label: "Target" }),
        "menu checkbox": <Menu.Root modal={false}><Menu.Trigger>Target</Menu.Trigger><Menu.Portal><Menu.Positioner>
          <Menu.Popup><Menu.CheckboxItem checked={accepted} onCheckedChange={take}>Flag</Menu.CheckboxItem></Menu.Popup>
        </Menu.Positioner></Menu.Portal></Menu.Root>,
        "menu radio": <Menu.Root modal={false}><Menu.Trigger>Target</Menu.Trigger><Menu.Portal><Menu.Positioner>
          <Menu.Popup><Menu.RadioGroup value={value} onValueChange={take}>
            <Menu.RadioItem value="before">Before</Menu.RadioItem><Menu.RadioItem value="after">After</Menu.RadioItem>
          </Menu.RadioGroup></Menu.Popup>
        </Menu.Positioner></Menu.Portal></Menu.Root>,
      })[kind]
    }
    mount(<><Example /><button onClick={save}>Save</button></>)
    const agent = createAgent()
    const target = agent.snapshot()[0]
    const result = await agent.act({ steps: [
      { ref: target.ref, action, args: [arg] }, { ref: "Save", action: "press" },
    ] })
    const name = `${target.label ?? target.component} (${target.ref})`
    const failure = kind === "menu checkbox" ? "changed nothing" : "didn't take"
    expect(result).toMatchObject({
      ok: false, steps: [], error: { step: 0, message: `${action} on ${name} ${failure}: it is still ${JSON.stringify(before)}. Send it again with the step after it, 2 steps in one call.` },
    })
    expect(changed).toHaveBeenCalledTimes(1)
    expect(save).not.toHaveBeenCalled()
    if (target.value !== undefined || target.checked !== undefined) {
      expect(result.values[`${target.ref} ${target.label ?? target.component}`]).toEqual(target.checked ?? target.value)
    }
  },
)

test.each(["dialog", "menu", "Select", "native dialog", "native dialog marked during rollback"] as const)(
  "stops before Save when an explicitly opened %s rolls back",
  async kind => {
    const save = vi.fn()
    if (kind === "native dialog" || kind === "native dialog marked during rollback") {
      const root = html('<button aria-haspopup="dialog" aria-controls="details">Target</button>' +
        '<dialog id="details">Details</dialog><button>Save</button>')
      const dialog = root.querySelector("dialog")!
      const trigger = get(root, "button")
      trigger.onclick = () => {
        dialog.show()
        requestAnimationFrame(() => {
          if (kind === "native dialog marked during rollback") trigger.setAttribute("data-agent-secret", "")
          dialog.close()
        })
      }
      get(root, "button:last-child").onclick = save
    } else {
      function Example() {
        const [open, setOpen] = useState(false)
        const onOpenChange = (next: boolean) => {
          setOpen(next)
          if (next) requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => setOpen(false))))
        }
        const popup = kind === "dialog" ?
          <Dialog.Root open={open} onOpenChange={onOpenChange}><Dialog.Trigger>Target</Dialog.Trigger>
            <Dialog.Portal><Dialog.Popup style={popupStyle}><Dialog.Title>Details</Dialog.Title></Dialog.Popup></Dialog.Portal>
          </Dialog.Root> : kind === "menu" ?
            <Menu.Root open={open} onOpenChange={onOpenChange}><Menu.Trigger>Target</Menu.Trigger>
              <Menu.Portal><Menu.Positioner><Menu.Popup><Menu.Item>Run</Menu.Item></Menu.Popup></Menu.Positioner></Menu.Portal>
            </Menu.Root> : Country({ open, onOpenChange }, { label: "Target" })
        return <>{popup}<button onClick={save}>Save</button></>
      }
      mount(<Example />)
    }
    const result = await createAgent().act({ steps: [
      { ref: "Target", action: "setOpen", args: [true] }, { ref: "Save", action: "press" },
    ] })
    expect(result).toMatchObject({ ok: false, steps: [], error: { step: 0, message: expect.stringContaining("didn't take") } })
    expect(save).not.toHaveBeenCalled()
    if (kind === "native dialog marked during rollback") {
      expect(result.error?.message).toContain("[redacted]")
      expect(result.error?.message).not.toContain("Target")
    }
  },
)

test("fails an explicit popup open when its trigger disconnects during dispatch", async () => {
  const root = html('<button aria-haspopup="dialog" aria-controls="details">Target</button>' +
    '<dialog id="details">Details</dialog>')
  const trigger = get(root, "button")
  trigger.onclick = () => trigger.remove()
  const result = await set(createAgent(), "Target", "setOpen", true)
  expect(result.error?.message).toContain("didn't take")
})

test.each(["checkbox", "switch", "collapsible", "Select"] as const)(
  "verifies a secret %s that refuses a change",
  async kind => {
    const change = vi.fn()
    const save = vi.fn()
    mount(<><div data-agent-secret>{{
      checkbox: <Checkbox.Root aria-label="Target" style={sized} checked={false} onCheckedChange={change} />,
      switch: <Switch.Root aria-label="Target" style={sized} checked={false} onCheckedChange={change} />,
      collapsible: <Collapsible.Root open={false} onOpenChange={change}>
        <Collapsible.Trigger>Target</Collapsible.Trigger><Collapsible.Panel>Private panel</Collapsible.Panel>
      </Collapsible.Root>,
      Select: Country({ value: "us", onValueChange: change }, { label: "Target" }),
    }[kind]}</div><button onClick={save}>Save</button></>)
    const action = kind === "Select" ? "setValue" : kind === "collapsible" ? "setOpen" : "setChecked"
    const result = await createAgent().act({ steps: [
      { ref: "Target", action, args: [kind === "Select" ? "Germany" : true] }, { ref: "Save", action: "press" },
    ] })
    expect(result).toMatchObject({ ok: false, steps: [], error: { step: 0, message: expect.stringContaining("[redacted]") } })
    expect(result.error?.message).not.toMatch(/Germany|United States|Private panel/)
    expect(change).toHaveBeenCalledTimes(1)
    expect(save).not.toHaveBeenCalled()
  },
)

test.each([
  { asked: "A", holds: false },
  { asked: ["A"], holds: false },
  { asked: ["A", "B"], holds: true },
])("expects the entire accordion selection ($asked)", async ({ asked, holds }) => {
  mount(<Accordion.Root aria-label="Sections" multiple defaultValue={["a", "b"]}>
    {["a", "b"].map(value => <Accordion.Item key={value} value={value}><Accordion.Header>
      <Accordion.Trigger>{value.toUpperCase()}</Accordion.Trigger></Accordion.Header>
      <Accordion.Panel>Panel {value}</Accordion.Panel>
    </Accordion.Item>)}
  </Accordion.Root>)
  const result = await set(createAgent(), "Sections", "expect", asked)
  expect(result.ok).toBe(holds)
})

test.each([false, true])("checks Select evidence after closing a verification reopen (wrapped: %s)", async wrapped => {
  const save = vi.fn()
  function Example() {
    const [value, setValue] = useState("us")
    const [reverted, setReverted] = useState(false)
    const trigger = <Select.Trigger aria-label="Country"><Select.Value>{() => reverted ? "United States" : "Germany"}</Select.Value></Select.Trigger>
    return <><Select.Root name="country" items={countries} value={value} onValueChange={next => {
      if (next) setValue(next)
    }} onOpenChange={(open, details) => {
      if (!open && details.reason === "escape-key") {
        setValue("us")
        if (wrapped) setReverted(true)
      }
    }}>
      {wrapped ? <span>{trigger}</span> : trigger}
      <CountryOptions />
    </Select.Root><button onClick={save}>Save</button></>
  }
  const root = mount(<Example />)
  const result = await createAgent().act({ steps: [
    { ref: "Country", action: "setValue", args: ["Germany"] }, { ref: "Save", action: "press" },
  ] })
  expect(root.querySelector<HTMLInputElement>("input[name=country]")?.value).toBe("us")
  expect(result).toMatchObject({ ok: false, steps: [], error: {
    step: 0, message: expect.stringContaining("didn't last after closing the verification popup"),
  } })
  expect(save).not.toHaveBeenCalled()
})

test.each([false, true])("checks the menu trigger after closing a verification reopen (delayed: %s)", async delayed => {
  const save = vi.fn()
  function Example() {
    const [checked, setChecked] = useState(false)
    return <><Menu.Root modal={false} onOpenChange={(open, details) => {
      if (!open && details.reason === "escape-key") {
        if (delayed) afterFramePairs(2, () => requestAnimationFrame(() => setChecked(false)))
        else setChecked(false)
      }
    }}><Menu.Trigger aria-label="View">{checked ? "Enabled" : "Disabled"}</Menu.Trigger>
      <Menu.Portal><Menu.Positioner><Menu.Popup>
        <Menu.CheckboxItem checked={checked} closeOnClick onCheckedChange={setChecked}>Grid</Menu.CheckboxItem>
      </Menu.Popup></Menu.Positioner></Menu.Portal>
    </Menu.Root><button onClick={save}>Save</button></>
  }
  const root = mount(<Example />)
  const result = await createAgent().act({ steps: [
    { ref: "View", action: "press", args: ["Grid"] }, { ref: "Save", action: "press" },
  ] })
  expect(get(root, "[aria-haspopup=menu]").textContent).toBe("Disabled")
  expect(result).toMatchObject({ ok: false, steps: [], error: {
    step: 0, message: expect.stringContaining("didn't last after closing the verification popup"),
  } })
  expect(save).not.toHaveBeenCalled()
})

test("accepts a kept choice when the menu trigger text only changes while open", async () => {
  function Example() {
    const [checked, setChecked] = useState(false)
    const [open, setOpen] = useState(true)
    return <Menu.Root modal={false} open={open} onOpenChange={setOpen}>
      <Menu.Trigger aria-label="View" style={{ width: 140 }}>{open ? "Hide options" : checked ? "Grid enabled" : "Grid disabled"}</Menu.Trigger>
      <Menu.Portal><Menu.Positioner><Menu.Popup style={{ minWidth: 140 }}>
        <Menu.CheckboxItem checked={checked} onCheckedChange={next => { setChecked(next); setOpen(false) }}>Grid</Menu.CheckboxItem>
      </Menu.Popup></Menu.Positioner></Menu.Portal>
    </Menu.Root>
  }
  const root = mount(<Example />)
  expect(await until(() => !!document.querySelector("[role=menuitemcheckbox]"))).toBe(true)
  expect((await set(createAgent(), "View", "press", "Grid")).error).toBeUndefined()
  expect(get(root, "[aria-haspopup=menu]").textContent).toBe("Grid enabled")
})

test("accepts a kept choice when a custom Select display only changes while open", async () => {
  function Example() {
    const [open, setOpen] = useState(false)
    return <Select.Root items={countries} defaultValue="us" open={open} onOpenChange={setOpen}>
      <Select.Trigger aria-label="Country"><Select.Value>{value => open ? "Choose a country" : value}</Select.Value></Select.Trigger>
      <CountryOptions />
    </Select.Root>
  }
  const root = mount(<Example />)
  expect((await set(createAgent(), "Country", "setValue", "Germany")).error).toBeUndefined()
  expect(get(root, "[role=combobox]").textContent).toBe("de")
})

test.each(["code", "wrapped code", "open-dependent"] as const)(
  "accepts a custom Select choice that commits during the verification reopen (%s)", async mode => {
  const opened = vi.fn()
  function Example() {
    const [value, setValue] = useState<string | null>("us")
    const [isOpen, setOpen] = useState(false)
    const pending = useRef<string | null>(null)
    const trigger = <Select.Trigger aria-label="Country">
      <Select.Value>{value => mode === "open-dependent" && isOpen ? "Choose a country" : value}</Select.Value>
    </Select.Trigger>
    return <Select.Root items={countries} value={value} open={isOpen} onValueChange={next => { pending.current = next }}
      onOpenChange={open => {
        opened(open, value)
        setOpen(open)
        const next = pending.current
        if (open && next) requestAnimationFrame(() => { flushSync(() => setValue(next)) })
      }}>
      {mode === "wrapped code" ? <span>{trigger}</span> : trigger}
      <CountryOptions />
    </Select.Root>
  }
  const root = mount(<Example />)
  const result = await set(createAgent(), "Country", "setValue", "Germany")
  expect(opened.mock.calls).toEqual([[true, "us"], [false, "us"], [true, "us"], [false, "de"]])
  expect(get(root, "[role=combobox]").textContent).toBe("de")
  expect(result.error).toBeUndefined()
  expect(result).toMatchObject({ ok: true, steps: [{ step: 0 }] })
})

test.each([false, true])("reads the pressed menu checkbox after it renames itself (accepted: %s)", async accepted => {
  const before = accepted ? "Enable grid" : "Grid"
  const after = accepted ? "Disable grid" : "Unavailable"
  function Example() {
    const [renamed, setRenamed] = useState(false)
    return <Menu.Root defaultOpen modal={false}><Menu.Trigger>View</Menu.Trigger>
      <Menu.Portal><Menu.Positioner><Menu.Popup>
        <Menu.CheckboxItem checked={accepted && renamed} onCheckedChange={() => setRenamed(true)}>
          {renamed ? after : before}
        </Menu.CheckboxItem>
        {!accepted && <Menu.CheckboxItem checked>Grid labels</Menu.CheckboxItem>}
      </Menu.Popup></Menu.Positioner></Menu.Portal>
    </Menu.Root>
  }
  mount(<Example />)
  expect(await until(() => !!document.querySelector("[role=menuitemcheckbox]"))).toBe(true)
  const result = await set(createAgent(), "View", "press", before)
  expect(result.ok).toBe(accepted)
  expect(get(document, "[role=menuitemcheckbox]").textContent).toBe(after)
})

test.each(["same", "moved", "renamed", "unmounted", "hidden", "other group"] as const)(
  "verifies a menu radio through the original group and position (%s)", async variant => {
  const changed = vi.fn()
  function Example() {
    const [selected, setSelected] = useState("list")
    const updated = selected === "grid"
    const item = (value: string, label: string) => <Menu.RadioItem key={value} value={value}
      data-agent-hidden={updated && variant === "hidden" && value === "grid" ? "" : undefined}>{label}</Menu.RadioItem>
    return <Menu.Root defaultOpen modal={false}><Menu.Trigger>View</Menu.Trigger>
      <Menu.Portal><Menu.Positioner>{(!updated || variant !== "unmounted") && <Menu.Popup>
        <Menu.RadioGroup aria-label={updated && variant === "renamed" ? "Other view" : "Layout"}
          key={variant === "same" || variant === "hidden" || variant === "other group" ? "layout" : selected}
          value={selected} onValueChange={value => { changed(value); setSelected(value) }}>
          {updated && variant === "other group" ? null :
            updated && variant === "moved" ? [item("list", "List"), item("grid", "Grid")] :
            <div key={variant === "same" ? selected : "items"}>{item("grid", "Grid")}{item("list", "List")}</div>}
        </Menu.RadioGroup>
        {updated && variant === "other group" && <Menu.RadioGroup aria-label="Layout" value="grid">
          {item("grid", "Grid")}
        </Menu.RadioGroup>}
      </Menu.Popup>}</Menu.Positioner></Menu.Portal>
    </Menu.Root>
  }
  mount(<Example />)
  expect(await until(() => !!document.querySelector("[role=menuitemradio]"))).toBe(true)
  const result = await set(createAgent(), "View", "press", "Grid")
  expect(changed).toHaveBeenCalledExactlyOnceWith("grid")
  expect(result.ok).toBe(variant === "same")
})

test("reads the accepted option from a reclaimed custom-display Select", async () => {
  function Example() {
    const [value, setValue] = useState("us")
    return <div key={value}>{Country({ value, onValueChange: next => { if (next) setValue(next) } }, { display: true })}</div>
  }
  mount(<Example />)
  const agent = createAgent()
  const { ref } = agent.snapshot()[0]
  const result = await set(agent, ref, "setValue", "Germany")
  expect(agent.snapshot()[0]).toMatchObject({ ref, value: "de", open: false })
  expect(result.error).toBeUndefined()
  expect(result.ok).toBe(true)
})

test("reuses approval for verification after choosing from a person-opened Select", async () => {
  const root = mount(Country({ defaultValue: "us", defaultOpen: true }, { display: true }))
  expect(await until(() => !!document.querySelector("[role=option]"))).toBe(true)
  const allow = vi.fn().mockReturnValueOnce(true).mockReturnValue(false)
  const result = await set(createAgent({ allow }), "Country", "setValue", "Germany")
  expect(get(root, "[role=combobox]").textContent).toBe("de")
  expect(allow).toHaveBeenCalledTimes(1)
  expect(result.error).toBeUndefined()
  expect(result.ok).toBe(true)
})

test("reuses approval for verification after pressing a person-opened menu checkbox", async () => {
  function Example() {
    const [checked, setChecked] = useState(false)
    return <Menu.Root defaultOpen modal={false}><Menu.Trigger>View</Menu.Trigger>
      <Menu.Portal><Menu.Positioner><Menu.Popup>
        <Menu.CheckboxItem checked={checked} onCheckedChange={setChecked} closeOnClick>Grid</Menu.CheckboxItem>
      </Menu.Popup></Menu.Positioner></Menu.Portal>
    </Menu.Root>
  }
  mount(<Example />)
  expect(await until(() => !!document.querySelector("[role=menuitemcheckbox]"))).toBe(true)
  const allow = vi.fn().mockReturnValueOnce(true).mockReturnValue(false)
  const result = await set(createAgent({ allow }), "View", "press", "Grid")
  expect(allow).toHaveBeenCalledTimes(1)
  expect(result.error).toBeUndefined()
  expect(result.ok).toBe(true)
})

test("bounds full scans across mutation batches while opening a popup", async () => {
  const root = html('<button aria-haspopup="dialog" aria-controls="details">Details</button><dialog id="details">Details</dialog>')
  const dialog = root.querySelector("dialog")!
  get(root, "button").onclick = () => requestAnimationFrame(() => {
    let remaining = 20
    const mutate = () => {
      if (--remaining) {
        root.toggleAttribute("data-noise")
        queueMicrotask(mutate)
      } else dialog.show()
    }
    mutate()
  })
  const selectors = vi.spyOn(document, "querySelectorAll")
  try {
    expect((await set(createAgent(), "Details", "setOpen", true)).ok).toBe(true)
    expect(selectors.mock.calls.filter(([selector]) => selector === "[role=tablist]").length).toBeLessThan(12)
  } finally {
    selectors.mockRestore()
  }
})

test("reports the settled value when an accepted text write is replaced", async () => {
  const save = vi.fn()
  function Example() {
    const [value, setValue] = useState("Before")
    return <><input aria-label="Name" value={value} onChange={event => {
      setValue(event.target.value)
      requestAnimationFrame(() => flushSync(() => setValue("Other")))
    }} /><button onClick={save}>Save</button></>
  }
  mount(<Example />)
  const result = await createAgent().act({ steps: [
    { ref: "Name", action: "setValue", args: ["After"] }, { ref: "Save", action: "press" },
  ] })
  expect(result).toMatchObject({
    ok: false, steps: [], values: { "c1 Name": "Other" },
    error: { step: 0, message: 'setValue on Name (c1) took "Other", not "After". It is "Other" now. Send it again with the step after it, 2 steps in one call.' },
  })
  expect(save).not.toHaveBeenCalled()
})

test("keeps a write private when the field becomes secret during settle", async () => {
  function Example() {
    const [value, setValue] = useState("Before")
    const [secret, setSecret] = useState(false)
    return <input aria-label="Name" value={value} data-agent-secret={secret ? "" : undefined} onChange={event => {
      setValue(event.target.value)
      requestAnimationFrame(() => flushSync(() => {
        setSecret(true)
        setValue("Before")
      }))
    }} />
  }
  mount(<Example />)
  expect(await set(createAgent(), "Name", "setValue", "After")).toMatchObject({
    ok: true, values: { "c1 Name": "[redacted]" },
  })
})

test.each([40, 80])("waits for a dialog scheduled to open after %s frame pairs", async pairs => {
  const opened = vi.fn()
  const pressed = vi.fn()
  let cancel: (() => void) | undefined
  function Example() {
    const [open, setOpen] = useState(false)
    return <Dialog.Root modal={false} open={open} onOpenChange={next => {
      opened(next)
      if (next) cancel = afterFramePairs(pairs, () => setOpen(true))
      else setOpen(false)
    }}>
      <Dialog.Trigger>Open details</Dialog.Trigger>
      <Dialog.Portal><Dialog.Popup style={popupStyle}>
        <Dialog.Title>Details</Dialog.Title><Dialog.Close onClick={pressed}>Apply</Dialog.Close>
      </Dialog.Popup></Dialog.Portal>
    </Dialog.Root>
  }
  mount(<Example />)
  try {
    const result = await set(createAgent(), "Open details", "press", "Apply")
    if (pairs === 40) {
      expect(result.ok).toBe(true)
      expect(pressed).toHaveBeenCalledTimes(1)
      expect(opened.mock.calls).toEqual([[true], [false]])
    } else {
      expect(result.error?.message).toBe('press on Open details (c1) didn\'t take: it is still false.')
      expect(pressed).not.toHaveBeenCalled()
      expect(opened.mock.calls).toEqual([[true]])
      expect(document.querySelector("[role=dialog]")).toBeNull()
      expect(await until(() => !!document.querySelector("[role=dialog]"))).toBe(true)
    }
  } finally {
    cancel?.()
    const popup = document.querySelector<HTMLElement>("[role=dialog]")
    if (popup) {
      escape(popup)
      await until(() => !document.querySelector("[role=dialog]"))
    }
  }
})

test.each(["input", "textarea"] as const)("%s writes once per new value and skips satisfied writes", async tag => {
  const Field = tag
  const changed = vi.fn((event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => event.target.value)
  const root = mount(<Field aria-label="Field" maxLength={3} onChange={changed} />)
  const field = get(root, tag)
  const nativeInput = vi.fn()
  field.addEventListener("input", nativeInput)
  const agent = createAgent()
  expect((await set(agent, "Field", "clear")).ok).toBe(true)
  expect((await set(agent, "Field", "setValue", "abc")).ok).toBe(true)
  expect((await set(agent, "Field", "setValue", "abc")).ok).toBe(true)
  expect((await set(agent, "Field", "setValue", false)).ok).toBe(false)
  expect((await set(agent, "Field", "setValue")).ok).toBe(false)
  expect((await set(agent, "Field", "setValue", "abcd")).ok).toBe(false)
  expect((await set(agent, "Field", "toggle")).ok).toBe(false)
  expect((await set(agent, "Field", "clear")).ok).toBe(true)
  expect(changed.mock.results.map(call => call.value)).toEqual(["abc", ""])
  expect(nativeInput.mock.calls.map(([event]) => event.bubbles)).toEqual([true, true])
})

test("writes a current secret value through the input event anyway", async () => {
  const root = html('<input type="password" aria-label="Password" value="private">')
  const input = vi.fn()
  get(root, "input").addEventListener("input", input)
  const result = await set(createAgent(), "Password", "setValue", "private")
  expect(result.ok).toBe(true)
  expect(input).toHaveBeenCalledTimes(1)
  expect(Object.values(result.values)).toEqual(["[redacted]"])
})

test.each(["native checkbox", "checkbox", "switch"] as const)("%s changes in both directions and skips satisfied checks", async kind => {
  const changed = vi.fn()
  const root = mount(kind === "checkbox" ? <Checkbox.Root aria-label="Flag" style={sized} onCheckedChange={changed} />
    : kind === "switch" ? <Switch.Root aria-label="Flag" style={sized} onCheckedChange={changed} />
      : <input type="checkbox" aria-label="Flag" onChange={changed} />)
  const control = get(root, '[aria-label="Flag"]')
  const clicks = vi.fn()
  control.addEventListener("click", clicks)
  const agent = createAgent()
  for (const [value, count] of [[false, 0], [true, 1], [true, 1], [false, 2]] as const) {
    expect((await set(agent, "Flag", "setChecked", value)).ok).toBe(true)
    expect(control instanceof HTMLInputElement ? control.checked : control.getAttribute("aria-checked") === "true").toBe(value)
    expect(changed).toHaveBeenCalledTimes(count)
    expect(clicks).toHaveBeenCalledTimes(count)
  }
  expect((await set(agent, "Flag", "setChecked", "true")).ok).toBe(false)
  expect((await set(agent, "Flag", "setChecked")).ok).toBe(false)
  expect((await set(agent, "Flag", "toggle")).ok).toBe(false)
  expect(changed).toHaveBeenCalledTimes(2)
  expect(clicks).toHaveBeenCalledTimes(2)
})

test.each(["native select", "select", "native radio", "radio", "tabs"] as const)("%s dispatches the resolved item once", async kind => {
  const changed = vi.fn()
  const opened = vi.fn()
  const root = mount(kind === "native select" ? <select aria-label="Choice" defaultValue="one" onChange={changed}>
    <option value="one">First</option><option value="two">Second</option>
  </select> : kind === "select" ? Country({ defaultValue: "us", onValueChange: changed, onOpenChange: opened }, { label: "Choice" })
    : kind === "native radio" ? <fieldset><legend>Choice</legend>
      <label>First<input type="radio" name="choice" value="one" defaultChecked onChange={changed} /></label>
      <label>Second<input type="radio" name="choice" value="two" onChange={changed} /></label>
    </fieldset> : kind === "radio" ? <RadioGroup aria-label="Choice" defaultValue="one" onValueChange={changed}>
      <Radio.Root aria-label="First" value="one" style={sized} /><Radio.Root aria-label="Second" value="two" style={sized} />
    </RadioGroup> : <Tabs.Root defaultValue="one" onValueChange={changed}>
      <Tabs.List aria-label="Choice"><Tabs.Tab value="one">First</Tabs.Tab><Tabs.Tab value="two">Second</Tabs.Tab></Tabs.List>
      <Tabs.Panel value="one">First panel</Tabs.Panel><Tabs.Panel value="two">Second panel</Tabs.Panel>
    </Tabs.Root>)
  const option = kind === "select" ? "Germany" : "Second"
  const agent = createAgent()
  const target = kind === "native select" ? get(root, "select") : root
  const events = vi.fn()
  for (const type of ["click", "input", "change"]) target.addEventListener(type, events)
  expect((await set(agent, "Choice", "setValue", option.toUpperCase())).ok).toBe(true)
  expect(agent.snapshot().find(entry => entry.label === "Choice")?.value)
    .toBe(kind.endsWith("radio") ? "two" : option)
  expect(changed).toHaveBeenCalledTimes(1)
  const dispatches = events.mock.calls.length
  if (kind === "native select") expect(events.mock.calls.map(([event]) => [event.type, event.bubbles])).toEqual([["change", true]])
  if (kind === "tabs") expect(visible(get(root, "[role=tabpanel]"))).toBe(true)
  if (kind !== "select") {
    expect((await set(agent, "Choice", "setValue", option)).ok).toBe(true)
    expect(events).toHaveBeenCalledTimes(dispatches)
  }
  for (const args of [[[option]], ...(kind === "select" ? [] : [[false]])]) {
    expect((await set(agent, "Choice", "setValue", ...args)).ok).toBe(false)
  }
  expect((await set(agent, "Choice", "setValue")).ok).toBe(false)
  expect((await set(agent, "Choice", "setChecked", true)).ok).toBe(false)
  expect(changed).toHaveBeenCalledTimes(1)
  expect(events).toHaveBeenCalledTimes(dispatches)
  if (kind === "select") expect(opened.mock.calls.map(([open]) => open)).toEqual([true, false])
})

test.each([false, true])("accordion actions operate on the named panels with multiple=%s", async multiple => {
  const changed = vi.fn()
  const root = mount(<Accordion.Root multiple={multiple} onValueChange={changed}>
    {["First", "Second"].map(label => <Accordion.Item key={label} value={label}>
      <Accordion.Header><Accordion.Trigger>{label}</Accordion.Trigger></Accordion.Header>
      <Accordion.Panel>{label} content</Accordion.Panel>
    </Accordion.Item>)}
  </Accordion.Root>)
  const agent = createAgent()
  const calls = [
    { action: "close", item: "First", open: [], count: 0 },
    { action: "open", item: "First", open: ["First"], count: 1 },
    { action: "open", item: "Second", open: multiple ? ["First", "Second"] : ["Second"], count: 2 },
    { action: "close", item: "Second", open: multiple ? ["First"] : [], count: 3 },
    { action: "toggle", item: "Second", open: multiple ? ["First", "Second"] : ["Second"], count: 4 },
    { action: "toggle", item: "Second", open: multiple ? ["First"] : [], count: 5 },
  ]
  for (const { action, item, open, count } of calls) {
    expect((await set(agent, "accordion", action, item)).ok).toBe(true)
    expect(agent.snapshot().find(entry => entry.component === "accordion")?.value).toEqual(open)
    expect([...root.querySelectorAll<HTMLElement>("[role=region]")].filter(visible).map(panel => panel.textContent))
      .toEqual(open.map(label => label + " content"))
    expect(changed).toHaveBeenCalledTimes(count)
  }
  for (const action of ["open", "close", "toggle"]) {
    for (const args of [[], [false]]) {
      expect((await set(agent, "accordion", action, ...args)).ok).toBe(false)
    }
    expect(await set(agent, "accordion", action, ["First", "Second"])).toMatchObject({
      ok: false, error: { message: `${action} on accordion (c1) takes one item, not a list.` },
    })
  }
  expect((await set(agent, "accordion", "setOpen", true)).ok).toBe(false)
  expect(changed).toHaveBeenCalledTimes(5)
  if (multiple) expect((await set(agent, "accordion", "close", "First")).ok).toBe(true)
})

test.each(["select", "native select", "radio", "tabs"] as const)("sets a unique whole-word %s item and refuses two matches", async kind => {
  const labels = ["Basic", "EUR — Euro", "USD — United States Dollar", "CAD — Canadian Dollar"]
  const changed = vi.fn()
  mount(kind === "select" ? <Select.Root defaultValue="Basic" onValueChange={changed}>
    <Select.Trigger aria-label="Currency"><Select.Value /></Select.Trigger>
    <Select.Portal><Select.Positioner><Select.Popup><Select.List>
      {labels.map(label => <Select.Item key={label} value={label}><Select.ItemText>{label}</Select.ItemText></Select.Item>)}
    </Select.List></Select.Popup></Select.Positioner></Select.Portal>
  </Select.Root> : kind === "native select" ? <select aria-label="Currency" onChange={changed}>
    {labels.map(label => <option key={label} value={label.split(" ")[0]}>{label}</option>)}
  </select> : kind === "radio" ? <RadioGroup aria-label="Currency" defaultValue="Basic" onValueChange={changed}>
    {labels.map(label => <Radio.Root key={label} value={label} aria-label={label} style={sized} />)}
  </RadioGroup> : <Tabs.Root defaultValue="Basic" onValueChange={changed}>
    <Tabs.List aria-label="Currency">
      {labels.map(label => <Tabs.Tab key={label} value={label}>{label}</Tabs.Tab>)}
    </Tabs.List>
  </Tabs.Root>)
  const allow = vi.fn(() => true)
  const agent = createAgent({ allow })
  expect((await set(agent, "Currency", "setValue", "Euro")).ok).toBe(true)
  expect(allow).toHaveBeenLastCalledWith(expect.objectContaining({ label: "Currency", args: [kind === "native select" ? "EUR" : "EUR — Euro"] }),
    expect.anything())
  expect((await set(agent, "Currency", "setValue", "Dollar")).error?.message)
    .toContain("USD — United States Dollar, CAD — Canadian Dollar")
  expect((await set(agent, "Currency", "setValue", "rope")).ok).toBe(false)
  expect(changed).toHaveBeenCalledTimes(1)
})

test("exact item values and folded exact labels beat whole-word labels", async () => {
  const root = html('<select aria-label="Currency"><option>Basic</option><option value="partial">Euro coins</option>' +
    '<option value="exact">Éuro</option><option value="Euro">European currency</option></select>')
  const agent = createAgent()
  expect((await set(agent, "Currency", "setValue", "Euro")).ok).toBe(true)
  expect((get(root, "select") as HTMLSelectElement).value).toBe("Euro")
  expect((await set(agent, "Currency", "setValue", "EURO")).ok).toBe(true)
  expect((get(root, "select") as HTMLSelectElement).value).toBe("exact")
})

test("a secret item requires an exact name and never appears in the miss", async () => {
  html('<select aria-label="Currency" data-agent-secret><option>Basic</option><option>Euro CANARY-ITEM</option></select>')
  const agent = createAgent()
  const result = await set(agent, "Currency", "setValue", "Euro")
  expect(result.error?.message).toContain("No matching item in Currency")
  expect(JSON.stringify(result)).not.toContain("CANARY")
  expect((await set(agent, "Currency", "setValue", "Euro CANARY-ITEM")).ok).toBe(true)
})

test.each(["Notes", ""])("argument-free accordion actions use its sole item with label %j", async label => {
  mount(<Accordion.Root aria-label="Sections"><Accordion.Item value="notes">
    <Accordion.Header><Accordion.Trigger>{label}</Accordion.Trigger></Accordion.Header>
    <Accordion.Panel>More information</Accordion.Panel>
  </Accordion.Item></Accordion.Root>)
  const allow = vi.fn(() => true)
  const agent = createAgent({ allow })
  for (const [action, value] of [["open", [label]], ["close", []], ["toggle", [label]]] as const) {
    expect((await set(agent, "Sections", action)).steps[0]?.changes).toMatchObject([{ value }])
    expect(allow).toHaveBeenLastCalledWith(expect.objectContaining({ ref: "c1", action, args: [label] }), expect.anything())
  }
})

test("accordion setValue opens named items without closing or toggling the others", async () => {
  const changed = vi.fn()
  mount(<Accordion.Root aria-label="Sections" multiple onValueChange={changed} defaultValue={["Pinned"]}>
    {["Pinned", "Shipping notes", "Shipping costs", "Billing notes"].map(label =>
      <Accordion.Item key={label} value={label}><Accordion.Header><Accordion.Trigger>{label}</Accordion.Trigger></Accordion.Header>
        <Accordion.Panel>More {label}</Accordion.Panel></Accordion.Item>)}
  </Accordion.Root>)
  const allow = vi.fn(() => true)
  const agent = createAgent({ allow })
  expect((await set(agent, "Sections", "open")).error?.message).toContain("Pinned, Shipping notes, Shipping costs, Billing notes")
  expect((await set(agent, "Sections", "setValue", ["Billing", "Shipping"])).error?.message).toContain("Shipping notes, Shipping costs")
  expect(changed).not.toHaveBeenCalled()
  expect((await set(agent, "Sections", "setValue", "Billing")).ok).toBe(true)
  expect((await set(agent, "Sections", "setValue", ["Billing notes", "Shipping notes"])).ok).toBe(true)
  expect(agent.snapshot()[0].value).toEqual(["Pinned", "Shipping notes", "Billing notes"])
  expect(changed).toHaveBeenCalledTimes(2)
  expect(allow.mock.calls).toEqual(["Billing notes", "Shipping notes"].map(label =>
    [expect.objectContaining({ ref: "c1", action: "open", args: [label] }), expect.anything()]))
  expect((await set(agent, "Sections", "close", "Billing")).ok).toBe(true)
  expect((await set(agent, "Sections", "toggle", "Billing")).ok).toBe(true)
})

test("accordion setValue fails when the page cannot keep two requested items open", async () => {
  mount(<Accordion.Root aria-label="Sections" defaultValue={["First"]}>
    {["First", "Second"].map(label => <Accordion.Item key={label} value={label}>
      <Accordion.Header><Accordion.Trigger>{label}</Accordion.Trigger></Accordion.Header>
      <Accordion.Panel>More {label}</Accordion.Panel>
    </Accordion.Item>)}
  </Accordion.Root>)
  const agent = createAgent()
  expect(await set(agent, "Sections", "setValue", ["First", "Second"])).toMatchObject({
    ok: false, error: { message: 'setValue on Sections (c1) took ["Second"], not ["First","Second"]. It is ["Second"] now.' },
  })
})

test("a secret accordion infers its sole item but refuses a partial name without disclosing it", async () => {
  const root = mount(<Accordion.Root aria-label="Sections" data-agent-secret><Accordion.Item value="notes">
    <Accordion.Header><Accordion.Trigger>Notes CANARY-ITEM</Accordion.Trigger></Accordion.Header>
    <Accordion.Panel>More information</Accordion.Panel>
  </Accordion.Item></Accordion.Root>)
  const allow = vi.fn(() => true)
  const agent = createAgent({ allow })
  const result = await set(agent, "Sections", "setValue", ["Notes"])
  expect(result.error?.message).toContain("No matching item in Sections")
  expect(JSON.stringify(result)).not.toContain("CANARY")
  expect((await set(agent, "Sections", "setValue", "Notes CANARY-ITEM")).ok).toBe(true)
  const close = await set(agent, "Sections", "close")
  expect(close.error).toBeUndefined()
  expect(allow).toHaveBeenLastCalledWith(expect.objectContaining({ action: "close", args: ["Notes CANARY-ITEM"] }), expect.anything())
  expect(get(root, "button").getAttribute("aria-expanded")).toBe("false")
  expect(JSON.stringify(close)).not.toContain("CANARY")
})

test("a click alias opens an accordion item and leaves an already-open panel alone", async () => {
  const changed = vi.fn()
  mount(<Accordion.Root onValueChange={changed}><Accordion.Item value="notes">
    <Accordion.Header><Accordion.Trigger>Notes</Accordion.Trigger></Accordion.Header>
    <Accordion.Panel>Content</Accordion.Panel>
  </Accordion.Item></Accordion.Root>)
  const agent = createAgent()
  expect((await set(agent, "Notes", "click")).ok).toBe(true)
  expect((await set(agent, "accordion", "press", "Notes")).ok).toBe(true)
  expect(agent.snapshot()[0].value).toEqual(["Notes"])
  expect(changed).toHaveBeenCalledTimes(1)
  expect((await set(agent, "Notes", "close")).ok).toBe(true)
})

test.each(["collapsible", "select", "menu", "dialog", "alert dialog"] as const)("%s opens and closes once per absolute action", async kind => {
  const changed = vi.fn()
  mount(kind === "collapsible" ? <Collapsible.Root onOpenChange={changed}>
    <Collapsible.Trigger>Panel</Collapsible.Trigger><Collapsible.Panel>Content</Collapsible.Panel>
  </Collapsible.Root> : kind === "select" ? Country({ onOpenChange: changed }, { label: "Panel" })
    : kind === "menu" ? <Menu.Root onOpenChange={changed}><Menu.Trigger>Panel</Menu.Trigger>
      <Menu.Portal><Menu.Positioner><Menu.Popup><Menu.Item>Run</Menu.Item></Menu.Popup></Menu.Positioner></Menu.Portal>
    </Menu.Root> : kind === "dialog" ? <Dialog.Root onOpenChange={changed}><Dialog.Trigger>Panel</Dialog.Trigger>
      <Dialog.Portal><Dialog.Popup style={popupStyle}><Dialog.Title>Details</Dialog.Title></Dialog.Popup></Dialog.Portal>
    </Dialog.Root> : <AlertDialog.Root onOpenChange={changed}><AlertDialog.Trigger>Panel</AlertDialog.Trigger>
      <AlertDialog.Portal><AlertDialog.Popup style={popupStyle}><AlertDialog.Title>Details</AlertDialog.Title></AlertDialog.Popup></AlertDialog.Portal>
    </AlertDialog.Root>)
  const agent = createAgent()
  const ref = agent.snapshot().find(entry => entry.label === "Panel")!.ref
  for (const args of [[], ["true"]]) expect((await set(agent, ref, "setOpen", ...args)).ok).toBe(false)
  expect((await set(agent, ref, "toggle")).ok).toBe(false)
  expect(changed).not.toHaveBeenCalled()
  for (const [open, count] of [[false, 0], [true, 1], [true, 1], [false, 2], [false, 2]] as const) {
    expect((await set(agent, ref, "setOpen", open)).ok).toBe(true)
    expect(agent.snapshot().find(entry => entry.ref === ref)?.open).toBe(open)
    expect(changed).toHaveBeenCalledTimes(count)
  }
  expect(changed.mock.calls.map(([open]) => open)).toEqual([true, false])
})

test("an open alert without a trigger can be satisfied or pressed closed", async () => {
  const changed = vi.fn()
  const dismissed = vi.fn()
  mount(<AlertDialog.Root defaultOpen onOpenChange={changed}><AlertDialog.Portal>
    <AlertDialog.Popup style={popupStyle}><AlertDialog.Title>Warning</AlertDialog.Title>
      <AlertDialog.Close onClick={dismissed}>Dismiss</AlertDialog.Close>
    </AlertDialog.Popup>
  </AlertDialog.Portal></AlertDialog.Root>)
  const agent = createAgent()
  const opened = await set(agent, "Warning", "setOpen", true)
  expect(opened.open).toMatchObject([{ component: "alert-dialog", open: true }])
  expect(changed).not.toHaveBeenCalled()
  expect((await set(agent, "Warning", "press", "Dismiss")).ok).toBe(true)
  expect(dismissed).toHaveBeenCalledTimes(1)
  expect(changed.mock.calls.map(([open]) => open)).toEqual([false])
  expect(document.querySelector("[role=alertdialog]")).toBeNull()
})

test.each(["press", "click", "setValue"])("a button %s dispatches one native click", async action => {
  const clicked = vi.fn()
  const root = html("<button>Run</button>")
  const button = get(root, "button")
  button.onclick = clicked
  button.click = vi.fn()
  const agent = createAgent()
  expect((await set(agent, "Run", action, ...(action === "setValue" ? ["Run"] : []))).steps)
    .toEqual([{ ref: "c1", step: 0, result: 'Pressed "Run".' }])
  expect(clicked).toHaveBeenCalledTimes(1)
  expect(button.click).not.toHaveBeenCalled()
  expect((await set(agent, "Run", "setValue", false)).ok).toBe(false)
  expect((await set(agent, "Run", "clear")).ok).toBe(false)
  expect(clicked).toHaveBeenCalledTimes(1)
})

test.each(["input", "textarea", "native checkbox", "checkbox", "switch", "native select", "native radio", "radio", "tabs", "accordion", "collapsible"] as const)(
  "reports an unchanged %s when its controlled parent refuses the action", async kind => {
    const changed = vi.fn()
    const fixture = {
      input: <input aria-label="Target" value="Before" onChange={changed} />,
      textarea: <textarea aria-label="Target" value="Before" onChange={changed} />,
      "native checkbox": <input aria-label="Target" type="checkbox" checked={false} onChange={changed} />,
      checkbox: <Checkbox.Root aria-label="Target" style={sized} checked={false} onCheckedChange={changed} />,
      switch: <Switch.Root aria-label="Target" style={sized} checked={false} onCheckedChange={changed} />,
      "native select": <select aria-label="Target" value="before" onChange={changed}><option value="before">Before</option><option value="after">After</option></select>,
      "native radio": <fieldset><legend>Target</legend><label>Before<input name="controlled" type="radio" value="before" checked onChange={changed} /></label>
        <label>After<input name="controlled" type="radio" value="after" checked={false} onChange={changed} /></label></fieldset>,
      radio: <RadioGroup aria-label="Target" value="before" onValueChange={changed}>
        <Radio.Root aria-label="Before" value="before" style={sized} /><Radio.Root aria-label="After" value="after" style={sized} />
      </RadioGroup>,
      tabs: <Tabs.Root value="before" onValueChange={changed}><Tabs.List aria-label="Target">
        <Tabs.Tab value="before">Before</Tabs.Tab><Tabs.Tab value="after">After</Tabs.Tab>
      </Tabs.List><Tabs.Panel value="before">Before panel</Tabs.Panel><Tabs.Panel value="after">After panel</Tabs.Panel></Tabs.Root>,
      accordion: <Accordion.Root value={[]} onValueChange={changed}><Accordion.Item value="after">
        <Accordion.Header><Accordion.Trigger>After</Accordion.Trigger></Accordion.Header><Accordion.Panel>Panel</Accordion.Panel>
      </Accordion.Item></Accordion.Root>,
      collapsible: <Collapsible.Root open={false} onOpenChange={changed}>
        <Collapsible.Trigger>Target</Collapsible.Trigger><Collapsible.Panel>Panel</Collapsible.Panel>
      </Collapsible.Root>,
    }[kind]
    mount(fixture)
    const agent = createAgent()
    const ref = kind === "accordion" ? "accordion" : "Target"
    const flag = kind.includes("checkbox") || kind === "switch"
    const action = flag ? "setChecked" : kind === "collapsible" ? "setOpen" : kind === "accordion" ? "open" : "setValue"
    const before = agent.snapshot()
    const result = await set(agent, ref, action, flag || kind === "collapsible" ? true : "After")
    expect(result.error?.message).toContain("didn't take")
    expect(changed).toHaveBeenCalledTimes(1)
    expect(agent.snapshot()).toEqual(before)
  },
)

test.each(["select", "menu", "dialog", "alert dialog"] as const)(
  "reports a veto when a controlled %s refuses to open", async kind => {
    const changed = vi.fn()
    mount(kind === "select" ? Country({ open: false, onOpenChange: changed }, { label: "Target" })
      : kind === "menu" ? <Menu.Root open={false} onOpenChange={changed}><Menu.Trigger>Target</Menu.Trigger>
        <Menu.Portal><Menu.Positioner><Menu.Popup><Menu.Item>Run</Menu.Item></Menu.Popup></Menu.Positioner></Menu.Portal>
      </Menu.Root> : kind === "dialog" ? <Dialog.Root open={false} onOpenChange={changed}><Dialog.Trigger>Target</Dialog.Trigger>
        <Dialog.Portal><Dialog.Popup><Dialog.Title>Target</Dialog.Title></Dialog.Popup></Dialog.Portal>
      </Dialog.Root> : <AlertDialog.Root open={false} onOpenChange={changed}><AlertDialog.Trigger>Target</AlertDialog.Trigger>
        <AlertDialog.Portal><AlertDialog.Popup><AlertDialog.Title>Target</AlertDialog.Title></AlertDialog.Popup></AlertDialog.Portal>
      </AlertDialog.Root>)
    const agent = createAgent()
    const result = await set(agent, "Target", "setOpen", true)
    expect(result.error?.message).toContain("didn't take")
    expect(changed.mock.calls.map(([open]) => open)).toEqual([true])
    expect(agent.snapshot()[0].open).toBe(false)
  }, 8000,
)

test("distinguishes a controlled text transformation from a veto", async () => {
  function Field() {
    const [value, setValue] = useState("Before")
    return <input aria-label="Field" value={value} onChange={event => setValue(event.target.value.toUpperCase())} />
  }
  mount(<Field />)
  const result = await set(createAgent(), "Field", "setValue", "after")
  expect(result.error?.message).toContain('took "AFTER", not "after"')
  expect(result.values).toEqual({ "c1 Field": "AFTER" })
})

test("distinguishes a different chosen tab from an unchanged selection", async () => {
  function Chooser() {
    const [value, setValue] = useState("before")
    return <Tabs.Root value={value} onValueChange={() => setValue("other")}>
      <Tabs.List aria-label="Choice">
        <Tabs.Tab value="before">Before</Tabs.Tab><Tabs.Tab value="after">After</Tabs.Tab><Tabs.Tab value="other">Other</Tabs.Tab>
      </Tabs.List>
      <Tabs.Panel value="before">Before panel</Tabs.Panel><Tabs.Panel value="after">After panel</Tabs.Panel>
      <Tabs.Panel value="other">Other panel</Tabs.Panel>
    </Tabs.Root>
  }
  mount(<Chooser />)
  const result = await set(createAgent(), "Choice", "setValue", "After")
  expect(result.error?.message).toContain('took "Other", not "After"')
  expect(result.values).toEqual({ "c1 Choice": "Other" })
})

test("keeps a person-opened Select open when the requested option is refused", async () => {
  const changed = vi.fn()
  const opened = vi.fn()
  const root = mount(Country({ defaultValue: "us", onValueChange: changed, onOpenChange: opened }))
  get(root, "button").click()
  expect(await until(() => !![...document.querySelectorAll<HTMLElement>("[role=listbox]")].some(visible))).toBe(true)
  get(document, "[role=option]:last-child").setAttribute("aria-disabled", "true")
  try {
    expect((await set(createAgent(), "Country", "setValue", "Germany")).ok).toBe(false)
    expect(changed).not.toHaveBeenCalled()
    expect(opened.mock.calls.map(([open]) => open)).toEqual([true])
    expect(document.querySelector("[role=listbox]")).not.toBeNull()
  } finally {
    escape(get(document, "[role=listbox]"))
    expect(await until(() => ![...document.querySelectorAll<HTMLElement>("[role=listbox]")].some(visible))).toBe(true)
  }
})

test("verifies Select choice while a controlled popup remains open", async () => {
  const changed = vi.fn()
  const opened = vi.fn()
  function OpenSelect() {
    const [open, setOpen] = useState(false)
    return Country({ defaultValue: "us", open, onValueChange: changed, onOpenChange: (next, details) => {
      opened(next)
      if (next || details.reason !== "item-press") setOpen(next)
    } })
  }
  mount(<OpenSelect />)
  const result = await set(createAgent(), "Country", "setValue", "Germany")
  expect(result.ok).toBe(true)
  expect(changed).toHaveBeenCalledExactlyOnceWith("de", expect.any(Object))
  expect(opened.mock.calls.map(([open]) => open)).toEqual([true, false, false])
  expect([...document.querySelectorAll<HTMLElement>("[role=listbox]")].some(visible)).toBe(false)
})

test("uses a radio's form owner and keeps unnamed native radios independent", async () => {
  const root = html(`
    <form id="first"><input type="radio" name="mode" value="on" checked aria-label="On"></form>
    <form id="second"><input type="radio" name="mode" value="on" checked aria-label="On"></form>
    <input type="radio" name="mode" form="first" value="off" aria-label="Off">
    <input type="radio" name="mode" form="second" value="off" aria-label="Off">
    <input type="radio" value="a" checked aria-label="A">
    <input type="radio" value="b" aria-label="B">`)
  const radios = [...root.querySelectorAll("input")]
  const callbacks = radios.map(el => {
    const changed = vi.fn()
    el.addEventListener("change", changed)
    return changed
  })
  const agent = createAgent()
  const entries = agent.snapshot()
  expect(entries).toHaveLength(4)
  expect(entries.map(entry => entry.items?.map(item => item.value))).toEqual([["on", "off"], ["on", "off"], ["a"], ["b"]])
  expect((await set(agent, entries[0].ref, "setValue", "off")).ok).toBe(true)
  expect((await set(agent, entries[3].ref, "setValue", "b")).ok).toBe(true)
  expect(radios.map(el => el.checked)).toEqual([false, true, true, false, true, true])
  expect(callbacks.map(fn => fn.mock.calls.length)).toEqual([0, 0, 1, 0, 0, 1])
})

test("uses the nearest legend containing the entire native radio group", async () => {
  const root = html(`
    <fieldset><legend>Outer</legend>
      <fieldset><legend>Inner</legend><label>First<input type="radio" name="mode" checked></label></fieldset>
      <label>Second<input type="radio" name="mode" value="second"></label>
    </fieldset>`)
  const radio = get(root, '[value="second"]') as HTMLInputElement
  const changed = vi.fn()
  radio.onchange = changed
  expect((await set(createAgent(), "Outer", "setValue", "Second")).ok).toBe(true)
  expect(radio.checked).toBe(true)
  expect(changed).toHaveBeenCalledTimes(1)
})

test("prefers an exact item value, refuses duplicate labels and guards disabled options", async () => {
  const root = html(`
    <select aria-label="Choice">
      <option value="before">Before</option>
      <option value="same">Exact value</option>
      <option value="x">Same</option>
      <option value="y">Same</option>
      <optgroup disabled label="Inactive"><option value="disabled">Inactive item</option></optgroup>
      <option value="dupe">First duplicate value</option>
      <option value="dupe">Second duplicate value</option>
    </select>`)
  const select = get(root, "select") as HTMLSelectElement
  const changed = vi.fn()
  select.onchange = changed
  const agent = createAgent()
  expect((await set(agent, "Choice", "setValue", "same")).ok).toBe(true)
  expect(select.selectedOptions[0].label).toBe("Exact value")
  for (const arg of ["SAME", "Inactive item", "dupe", "Second duplicate value"]) {
    expect((await set(agent, "Choice", "setValue", arg)).ok).toBe(false)
    expect(select.selectedOptions[0].label).toBe("Exact value")
  }
  expect(changed).toHaveBeenCalledTimes(1)
})

test("checks field state and selected labels, with row words for stateless controls", async () => {
  const root = html(`
    <input aria-label="Text" value="  NiÑo  ">
    <input aria-label="Empty"><ul><li>Flag row <input type="checkbox" aria-label="Flag" checked></li></ul>
    <select aria-label="Missing"><option>Unchosen</option></select>
    <ul><li>Choice row <select aria-label="Choice"><option value="de">Germany</option></select></li></ul>
    <ul><li>Shipping row <fieldset><legend>Shipping</legend>
      <label>Express <input type="radio" name="shipping" value="exp" checked></label>
      <label>Standard <input type="radio" name="shipping" value="std"></label>
    </fieldset></li></ul>
    <div><div data-index="0"><button data-index="0" aria-expanded="true">First</button></div>
      <div data-index="1"><button data-index="1" aria-expanded="true">Second</button></div></div>
    `)
  mount(<ul><li>Priya Shah Admin <Menu.Root><Menu.Trigger>Manage</Menu.Trigger></Menu.Root><button>Inspect</button></li></ul>)
  const missing = get(root, '[aria-label="Missing"]') as HTMLSelectElement
  missing.selectedIndex = -1
  const dispatch = vi.fn()
  for (const type of ["click", "input", "change"]) root.addEventListener(type, dispatch)
  const agent = createAgent()
  for (const [ref, wanted] of [
    ["Text", ["niño"]], ["Choice", "GERMANY"], ["Empty", null], ["Empty", []], ["Missing", ""],
    ["accordion", ["FIRST", "second"]], ["Manage", false], ["Manage", "Priya Shah Admin"], ["Inspect", "Priya Shah Admin"], ["Flag", true],
    ["Shipping", "Express"], ["Shipping", "exp"],
  ] as const) {
    expect((await set(agent, ref, "expect", wanted)).ok).toBe(true)
  }
  for (const [ref, wanted] of [["Inspect", "Priy"], ["Flag", false], ["Shipping", "Standard"],
    ["accordion", ["Second", "First"]], ["accordion", ["First", "Second", "Third"]]]) {
    expect((await set(agent, String(ref), "expect", wanted)).ok).toBe(false)
  }
  for (const [ref, now] of [["Flag", true], ["Choice", "Germany"], ["Shipping", "exp"]] as const) {
    const target = agent.snapshot().find(entry => entry.label === ref)!
    const asked = `${ref} row`
    expect((await set(agent, ref, "expect", asked)).error?.message)
      .toBe(`${ref} (${target.ref}) is ${JSON.stringify(now)}, not ${JSON.stringify(asked)}.`)
  }
  expect(dispatch).not.toHaveBeenCalled()
})

test.each([
  ["Jane Doe", "Admin", true],
  ["Priya Shah", "Admin", true],
  ["Priya Shah", "Priya Shah Admin", true],
  ["Priya Shah", "Member", false],
  ["Priya Shah", false, true],
  ["Priya Shah", true, false],
] as const)("expects row menu state for %s with %j", async (name, wanted, ok) => {
  const change = vi.fn()
  mount(<table><tbody><tr>
    <td>{name}</td><td>Admin</td><td>
      <Menu.Root onOpenChange={change}><Menu.Trigger aria-label={`Actions for ${name}`}>...</Menu.Trigger></Menu.Root>
    </td>
  </tr></tbody></table>)
  const agent = createAgent()
  const [menu] = agent.snapshot()
  const result = await set(agent, name, "expect", wanted)
  expect(result.ok).toBe(ok)
  if (!ok) {
    const now = typeof wanted === "boolean" ? false : `${name} Admin`
    expect(result.error?.message).toBe(`${menu.label} (${menu.ref}) is ${JSON.stringify(now)}, not ${JSON.stringify(wanted)}.`)
  }
  expect(change).not.toHaveBeenCalled()
})

test.each(["standalone", "in a row"])("expect checks City's value before Save (%s)", async location => {
  const field = <input aria-label="City" defaultValue="Rome" />
  const save = vi.fn()
  mount(<>{location === "standalone" ? field : <ul><li>City address {field}</li></ul>}
    <button onClick={save}>Save</button></>)
  const result = await createAgent().act({ steps: [
    { ref: "City", action: "expect", args: ["City"] }, { ref: "Save", action: "press" },
  ] })
  expect(result).toMatchObject({
    ok: false, steps: [], values: { "c1 City": "Rome" },
    error: { step: 0, message: 'City (c1) is "Rome", not "City". Send it again with the step after it, 2 steps in one call.' },
  })
  expect(save).not.toHaveBeenCalled()
})

test.each(["tabs", "accordion", "collapsible"] as const)("%s waits for the controlled panel to be shown", async kind => {
  const shell = kind === "tabs"
    ? '<div role="tablist" aria-label="Target"><button role="tab" aria-selected="false" aria-controls="panel">After</button></div>'
    : kind === "accordion" ? '<div><div data-index="0"><button data-index="0" aria-expanded="false" aria-controls="panel">After</button></div></div>'
      : '<button id="panel-trigger" aria-expanded="false">Target</button>'
  const role = kind === "tabs" ? "tabpanel" : kind === "accordion" ? "region" : "group"
  const label = kind === "collapsible" ? ' aria-labelledby="unknown panel-trigger"' : ""
  const root = html(shell + '<div id="panel" hidden role="' + role + '"' + label + '>Content</div>')
  const panel = get(root, "#panel")
  const button = get(root, "button")
  const clicked = vi.fn(() => {
    button.setAttribute(kind === "tabs" ? "aria-selected" : "aria-expanded", "true")
    let frame = 0
    const reveal = () => {
      if (!panel.isConnected) return
      if (++frame < 14) requestAnimationFrame(reveal)
      else panel.hidden = false
    }
    requestAnimationFrame(reveal)
  })
  button.onclick = clicked
  const result = await set(createAgent(), kind === "accordion" ? "accordion" : "Target",
    kind === "tabs" ? "setValue" : kind === "accordion" ? "open" : "setOpen", kind === "collapsible" ? true : "After")
  expect(result.ok).toBe(true)
  expect(visible(panel)).toBe(true)
  expect(clicked).toHaveBeenCalledTimes(1)
})

test.each(["accordion", "collapsible"] as const)("%s waits for its previous panel after the trigger drops aria-controls", async kind => {
  const button = '<button aria-expanded="true" aria-controls="panel"' + (kind === "accordion" ? ' data-index="0"' : "") + '>Target</button>'
  const root = html((kind === "accordion" ? '<div><div data-index="0">' + button + '</div></div>' : button) + '<div id="panel" role="region">Content</div>')
  const panel = get(root, "#panel")
  const trigger = get(root, "button")
  const clicked = vi.fn(() => {
    trigger.setAttribute("aria-expanded", "false")
    trigger.removeAttribute("aria-controls")
    let frame = 0
    const hide = () => {
      if (!panel.isConnected) return
      if (++frame < 14) requestAnimationFrame(hide)
      else panel.hidden = true
    }
    requestAnimationFrame(hide)
  })
  trigger.onclick = clicked
  expect((await set(createAgent(), kind === "accordion" ? "accordion" : "Target",
    kind === "accordion" ? "close" : "setOpen", kind === "accordion" ? "Target" : false)).ok).toBe(true)
  expect(panel.hidden).toBe(true)
  expect(clicked).toHaveBeenCalledTimes(1)
})

test("reports a menu checkbox that refuses to invert", async () => {
  const changed = vi.fn()
  mount(<Menu.Root><Menu.Trigger>Actions</Menu.Trigger><Menu.Portal><Menu.Positioner>
    <Menu.Popup><Menu.CheckboxItem checked onCheckedChange={changed}>Flag</Menu.CheckboxItem></Menu.Popup>
  </Menu.Positioner></Menu.Portal></Menu.Root>)
  const agent = createAgent()
  const result = await set(agent, "Actions", "press", "Flag")
  expect(result.error?.message).toContain('changed nothing: it is still true')
  expect(changed).toHaveBeenCalledTimes(1)
  expect((await set(agent, "Actions", "setOpen", false)).ok).toBe(true)
})

test("cleans up a reopened menu when its checkbox rolls back before readback", async () => {
  const opened = vi.fn()
  const save = vi.fn()
  function Example() {
    const [checked, setChecked] = useState(false)
    return <><Menu.Root onOpenChange={opened}><Menu.Trigger>Actions</Menu.Trigger><Menu.Portal><Menu.Positioner>
      <Menu.Popup><Menu.CheckboxItem checked={checked} closeOnClick onCheckedChange={next => {
        setChecked(next)
        requestAnimationFrame(() => flushSync(() => setChecked(false)))
      }}>Flag</Menu.CheckboxItem></Menu.Popup>
    </Menu.Positioner></Menu.Portal></Menu.Root><button onClick={save}>Save</button></>
  }
  mount(<Example />)
  const result = await createAgent().act({ steps: [
    { ref: "Actions", action: "press", args: ["Flag"] }, { ref: "Save", action: "press" },
  ] })
  expect(result.error).toEqual({ step: 0, message: "press on Actions (c1) changed nothing: it is still false. Send it again with the step after it, 2 steps in one call." })
  expect(opened.mock.calls.map(([open]) => open)).toEqual([true, false, true, false])
  expect(save).not.toHaveBeenCalled()
  expect(document.querySelector("[role=menu]")).toBeNull()
})

test("fails at the step boundary when an accepted menu checkbox disappears", async () => {
  const save = vi.fn()
  function Example() {
    const [checked, setChecked] = useState(false)
    const [shown, setShown] = useState(true)
    return <><Menu.Root modal={false}><Menu.Trigger>Actions</Menu.Trigger><Menu.Portal><Menu.Positioner>
      <Menu.Popup>{shown && <Menu.CheckboxItem checked={checked} onCheckedChange={next => {
        setChecked(next)
        afterFramePairs(2, () => flushSync(() => setShown(false)))
      }}>Flag</Menu.CheckboxItem>}</Menu.Popup>
    </Menu.Positioner></Menu.Portal></Menu.Root><button onClick={save}>Save</button></>
  }
  mount(<Example />)
  const result = await createAgent().act({ steps: [
    { ref: "Actions", action: "press", args: ["Flag"] }, { ref: "Save", action: "press" },
  ] })
  expect(result.error).toEqual({ step: 0, message: "press on Actions (c1) changed nothing: it is still null. Send it again with the step after it, 2 steps in one call." })
  expect(save).not.toHaveBeenCalled()
})

test.each(["menu", "dialog"] as const)("%s presses its trigger and accepts aliases for a popup action", async kind => {
  const opened = vi.fn()
  const pressed = vi.fn()
  mount(kind === "menu" ? <Menu.Root onOpenChange={opened}><Menu.Trigger>Actions</Menu.Trigger>
    <Menu.Portal><Menu.Positioner><Menu.Popup><Menu.Item onClick={pressed}>Run</Menu.Item></Menu.Popup></Menu.Positioner></Menu.Portal>
  </Menu.Root> : <Dialog.Root onOpenChange={opened}><Dialog.Trigger>Actions</Dialog.Trigger>
    <Dialog.Portal><Dialog.Popup style={popupStyle}><Dialog.Title>Details</Dialog.Title>
      <Dialog.Close onClick={pressed}>Run</Dialog.Close>
    </Dialog.Popup></Dialog.Portal>
  </Dialog.Root>)
  const agent = createAgent()
  const ref = agent.snapshot()[0].ref
  expect((await set(agent, ref, "press")).open).toMatchObject([{ ref, open: true }])
  expect(pressed).not.toHaveBeenCalled()
  expect((await set(agent, ref, "click", "Run")).ok).toBe(true)
  expect((await set(agent, ref, "setValue", "Run")).ok).toBe(true)
  expect(opened.mock.calls.map(([open]) => open)).toEqual([true, false, true, false])
  expect(pressed).toHaveBeenCalledTimes(2)
  expect(agent.snapshot().find(entry => entry.ref === ref)?.open).toBe(false)
})

test.each(["tabs", "accordion"] as const)("%s accepts a linked panel with a different role", async kind => {
  const shell = kind === "tabs"
    ? '<div role="tablist" aria-label="Target"><button role="tab" aria-selected="false" aria-controls="panel">After</button></div>'
    : '<div><div data-index="0"><button data-index="0" aria-expanded="false" aria-controls="panel">After</button></div></div>'
  const root = html(shell + '<div id="panel" role="group">Content</div>')
  const button = get(root, "button")
  const clicked = vi.fn(() => button.setAttribute(kind === "tabs" ? "aria-selected" : "aria-expanded", "true"))
  button.onclick = clicked
  const result = await set(createAgent(), kind === "tabs" ? "Target" : "accordion",
    kind === "tabs" ? "setValue" : "open", "After")
  expect(result.ok).toBe(true)
  expect(clicked).toHaveBeenCalledTimes(1)
})

test.each(["tabs", "accordion", "collapsible"] as const)("%s uses the control state when no panel is linked", async kind => {
  const root = mount(kind === "tabs" ? <Tabs.Root defaultValue="first">
    <Tabs.List aria-label="Target"><Tabs.Tab value="first">First</Tabs.Tab><Tabs.Tab value="after">After</Tabs.Tab></Tabs.List>
  </Tabs.Root> : kind === "accordion" ? <Accordion.Root aria-label="Target">
    <Accordion.Item value="after"><Accordion.Header><Accordion.Trigger>After</Accordion.Trigger></Accordion.Header></Accordion.Item>
  </Accordion.Root> : <Collapsible.Root><Collapsible.Trigger>Target</Collapsible.Trigger></Collapsible.Root>)
  const agent = createAgent()
  expect((await set(agent, "Target", kind === "tabs" ? "setValue" : kind === "accordion" ? "open" : "setOpen",
    kind === "collapsible" ? true : "After")).ok).toBe(true)
  expect(get(root, kind === "tabs" ? '[aria-selected="true"]' : '[aria-expanded="true"]').textContent)
    .toBe(kind === "collapsible" ? "Target" : "After")
})

test("succeeds when a collapsible opens but its linked panel stays hidden", async () => {
  const root = html('<button aria-expanded="false" aria-controls="panel">Target</button><div id="panel" hidden>Wrong panel</div>')
  const trigger = get(root, "button")
  trigger.onclick = () => trigger.setAttribute("aria-expanded", "true")
  expect((await set(createAgent(), "Target", "setOpen", true)).ok).toBe(true)
  expect(get(root, "#panel").hidden).toBe(true)
})

test.each(["tabs", "collapsible"] as const)("%s verifies a panel-less control after it settles", async kind => {
  const root = html(kind === "tabs"
    ? '<div role="tablist" aria-label="Target"><button role="tab" aria-selected="true">Before</button><button role="tab" aria-selected="false">After</button></div>'
    : '<button aria-expanded="false">Target</button>')
  const trigger = get(root, "button:last-child")
  const attr = kind === "tabs" ? "aria-selected" : "aria-expanded"
  const original = trigger.previousElementSibling
  trigger.onclick = () => {
    trigger.setAttribute(attr, "true")
    original?.setAttribute(attr, "false")
    requestAnimationFrame(() => {
      trigger.setAttribute(attr, "false")
      original?.setAttribute(attr, "true")
    })
  }
  const result = await set(createAgent(), "Target", kind === "tabs" ? "setValue" : "setOpen", kind === "tabs" ? "After" : true)
  expect(result.error?.message).toContain("didn't take")
})

test("waits for CSS to hide a linked panel after closing a collapsible", async () => {
  const root = html('<button aria-expanded="true" aria-controls="panel">Target</button><div id="panel">Content</div>')
  const trigger = get(root, "button")
  const panel = get(root, "#panel")
  let cancel: (() => void) | undefined
  const frames = vi.spyOn(window, "requestAnimationFrame")
  trigger.onclick = () => {
    trigger.setAttribute("aria-expanded", "false")
    cancel = afterFramePairs(7, () => { panel.style.display = "none" })
  }
  try {
    expect((await set(createAgent(), "Target", "setOpen", false)).ok).toBe(true)
    expect(visible(panel)).toBe(false)
    expect(panel.hidden).toBe(false)
    expect(frames.mock.calls.length).toBeLessThan(60)
  } finally {
    cancel?.()
    frames.mockRestore()
  }
})

test("chooses a closed Select option after the positioner moves on screen", async () => {
  let cancel: (() => void) | undefined
  function DelayedSelect() {
    const [positioned, setPositioned] = useState(false)
    return <Select.Root items={countries} onOpenChange={open => {
      if (open) cancel = afterFramePairs(6, () => setPositioned(true))
    }}>
      <Select.Trigger aria-label="Country"><Select.Value /></Select.Trigger>
      <Select.Portal><Select.Positioner alignItemWithTrigger={false} style={{ overflow: "clip" }}>
        <Select.Popup style={{ minWidth: 140, transform: positioned ? undefined : "translateX(200vw)" }}>
          {countries.map(item => <Select.Item key={item.value} value={item.value} style={{ padding: 8 }}>
            <Select.ItemText>{item.label}</Select.ItemText>
          </Select.Item>)}
        </Select.Popup>
      </Select.Positioner></Select.Portal>
    </Select.Root>
  }
  const root = mount(<DelayedSelect />)
  try {
    expect((await set(createAgent(), "Country", "setValue", "Germany")).ok).toBe(true)
    expect(get(root, '[role="combobox"]').textContent).toBe("Germany")
  } finally {
    cancel?.()
  }
})

test.each([true, false])("lists and operates a native dialog with modal=%s", async modal => {
  const root = html(`
    <button aria-haspopup="dialog" aria-controls="details">Open details</button>
    <button>Outside</button>
    <dialog id="details" aria-labelledby="heading"><h2 id="heading">Details</h2><p>Instructions</p><button>Apply</button></dialog>
  `)
  const popup = root.querySelector("dialog")!
  const applied = vi.fn()
  const outside = vi.fn()
  get(root, '[aria-haspopup="dialog"]').onclick = () => modal ? popup.showModal() : popup.show()
  get(root, "dialog button").onclick = applied
  get(root, "button:nth-child(2)").onclick = outside
  const agent = createAgent()
  const ref = agent.snapshot().find(entry => entry.label === "Open details")!.ref
  expect((await set(agent, ref, "setOpen", true)).ok).toBe(true)
  expect(agent.snapshot()).toEqual(expect.arrayContaining([
    expect.objectContaining({ ref, label: "Details", open: true, text: ["Details", "Instructions Apply"], buttons: ["Apply"] }),
    expect.objectContaining({ label: "Outside", actions: modal ? [] : ["press"] }),
  ]))
  const outsideResult = await set(agent, "Outside", "press")
  expect(outsideResult.ok).toBe(!modal)
  if (modal) expect(outsideResult.error?.message).toContain("behind Details")
  expect(outside).toHaveBeenCalledTimes(modal ? 0 : 1)
  expect((await set(agent, ref, "press", "Apply")).ok).toBe(true)
  expect(applied).toHaveBeenCalledTimes(1)
  const cancel = vi.fn((event: Event) => event.preventDefault())
  popup.addEventListener("cancel", cancel, { once: true })
  expect((await set(agent, ref, "setOpen", false)).error?.message).toContain("didn't take")
  expect(cancel).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ cancelable: true, bubbles: false }))
  expect(popup.open).toBe(true)
  expect((await set(agent, ref, "setOpen", false)).ok).toBe(true)
  expect(popup.open).toBe(false)
}, 8000)

test("a native modal cannot make its outer card reachable", async () => {
  const root = html(`
    <div role="button" aria-label="Card" style="position:fixed;inset:30%">
      <dialog aria-label="Details" style="position:fixed;inset:30%;margin:0;width:40%;height:40%">
        <button>Apply</button>
      </dialog>
    </div>
  `)
  const dialog = root.querySelector("dialog")!
  const card = get(root, '[role="button"]')
  const clicked = vi.fn((event: Event) => event.stopPropagation())
  const applied = vi.fn((event: Event) => event.stopPropagation())
  card.addEventListener("click", clicked)
  dialog.querySelector("button")!.addEventListener("click", applied)
  dialog.showModal()
  const box = card.getBoundingClientRect()
  expect(dialog.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2))).toBe(true)
  const agent = createAgent()
  const result = await set(agent, "Card", "press")
  expect(result.ok).toBe(false)
  expect(result.error?.message).toContain("behind Details")
  expect(clicked).not.toHaveBeenCalled()
  expect((await set(agent, "Details", "press", "Apply")).ok).toBe(true)
  expect(applied).toHaveBeenCalledOnce()
})

test("presses a visible SVG button with a bubbling click", async () => {
  const root = html('<svg role="button" aria-label="Draw" width="60" height="50"><rect width="60" height="50"/></svg>')
  const click = vi.fn()
  root.addEventListener("click", click)
  const agent = createAgent()
  expect(agent.snapshot()).toMatchObject([{ label: "Draw", actions: ["press"] }])
  expect((await set(agent, "Draw", "press")).ok).toBe(true)
  expect(click).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ target: root.querySelector("svg"), bubbles: true }))
})

test("verifies a Select choice on a remounted trigger with the same ref", async () => {
  function Choice({ value, change }: { value: string; change: (value: string | null) => void }) {
    return Country({ value, onValueChange: change })
  }
  function Filter() {
    const [value, setValue] = useState("us")
    return <><Choice key={value} value={value} change={next => { if (next) setValue(next) }} /><button id="continue">Continue</button></>
  }
  const root = mount(<Filter />)
  const trigger = get(root, "[role=combobox]")
  const continued = vi.fn()
  get(root, "#continue").onclick = continued
  const agent = createAgent()
  const ref = agent.snapshot().find(entry => entry.component === "select")!.ref
  const result = await agent.act({ steps: [
    { ref, action: "setValue", args: ["Germany"] },
    { ref: "Continue", action: "press" },
  ] })
  expect(trigger.isConnected).toBe(false)
  expect(agent.snapshot()).toContainEqual(expect.objectContaining({ ref, label: "Country", value: "Germany" }))
  expect(result.ok).toBe(true)
  expect(continued).toHaveBeenCalledTimes(1)
})

test("verifies selection when a tab list remounts with the same ref", async () => {
  function Example() {
    const [value, setValue] = useState("first")
    return <Tabs.Root key={value} value={value} onValueChange={setValue}>
      <Tabs.List aria-label="Examples"><Tabs.Tab value="first">First</Tabs.Tab><Tabs.Tab value="second">Second</Tabs.Tab></Tabs.List>
    </Tabs.Root>
  }
  const root = mount(<Example />)
  const list = get(root, "[role=tablist]")
  const agent = createAgent()
  const ref = agent.snapshot()[0].ref
  const result = await set(agent, ref, "setValue", "Second")
  expect(list.isConnected).toBe(false)
  expect(agent.snapshot()).toContainEqual(expect.objectContaining({ ref, label: "Examples", value: "Second" }))
  expect(result.ok).toBe(true)
})

test("verifies a native select choice when its control and options remount", async () => {
  function Schema() {
    const [value, setValue] = useState("0")
    return <select key={value} aria-label="Schema type" value={value} onChange={event => setValue(event.target.value)}>
      <option value="0">string</option><option value="1">string[]</option>
    </select>
  }
  const root = mount(<Schema />)
  const old = get(root, "select")
  const agent = createAgent()
  const ref = agent.snapshot()[0].ref
  const result = await set(agent, ref, "setValue", "string[]")
  expect(old.isConnected).toBe(false)
  expect(agent.snapshot()).toContainEqual(expect.objectContaining({ ref, label: "Schema type", value: "string[]" }))
  expect(result.ok).toBe(true)
})

test("verifies the chosen Base UI radio state even when there is no companion input", async () => {
  const changed = vi.fn()
  const root = mount(<RadioGroup aria-label="Mode" onValueChange={changed}>
    <Radio.Root aria-label="Public" value="public" style={sized} />
  </RadioGroup>)
  const radio = get(root, "[role=radio]")
  radio.nextElementSibling?.removeAttribute("aria-hidden")
  const agent = createAgent()
  expect(agent.snapshot()[0].items).toEqual([{ label: "Public", value: "Public" }])
  expect((await set(agent, "Mode", "setValue", "Public")).ok).toBe(true)
  expect(radio.getAttribute("aria-checked")).toBe("true")
  expect(changed).toHaveBeenCalledExactlyOnceWith("public", expect.any(Object))
})

test("closes a menu this step opened when its open wait times out", async () => {
  const opened = vi.fn()
  const pressed = vi.fn()
  mount(<>
    <style>{'[role=menu] { opacity:0 !important }'}</style>
    <Menu.Root onOpenChange={opened}><Menu.Trigger>Actions</Menu.Trigger><Menu.Portal><Menu.Positioner>
      <Menu.Popup><Menu.Item onClick={pressed}>Run</Menu.Item></Menu.Popup>
    </Menu.Positioner></Menu.Portal></Menu.Root>
  </>)
  const result = await set(createAgent(), "Actions", "press", "Run")
  expect(result.error?.message).toContain("didn't take")
  expect(pressed).not.toHaveBeenCalled()
  const expanded = get(document, "[aria-haspopup=menu]").getAttribute("aria-expanded")
  if (expanded === "true") {
    escape(get(document, "[role=menu]"))
    await until(() => get(document, "[aria-haspopup=menu]").getAttribute("aria-expanded") === "false")
  }
  expect(expanded).toBe("false")
}, 8000)

test("closes a Select this step opened when its open wait times out", async () => {
  const opened = vi.fn()
  const changed = vi.fn()
  mount(<>
    <style>{'[role=listbox] { opacity:0 !important }'}</style>
    {Country({ onOpenChange: opened, onValueChange: changed })}
  </>)
  const result = await set(createAgent(), "Country", "setValue", "Germany")
  expect(result.error?.message).toContain("didn't take")
  expect(changed).not.toHaveBeenCalled()
  expect(opened.mock.calls.map(([open]) => open)).toEqual([true, false])
  expect(get(document, "[aria-haspopup=listbox]").getAttribute("aria-expanded")).toBe("false")
}, 8000)

test("requires the old panel to close even when a collapsible trigger is removed", async () => {
  const root = html('<button aria-expanded="true" aria-controls="panel">Target</button><div id="panel">Content</div>')
  const panel = get(root, "#panel")
  const trigger = get(root, "button")
  const clicked = vi.fn(() => trigger.remove())
  trigger.onclick = clicked
  const result = await set(createAgent(), "Target", "setOpen", false)
  expect(clicked).toHaveBeenCalledTimes(1)
  expect(visible(panel)).toBe(true)
  expect(result.ok).toBe(false)
})

test.each(["select", "menu", "dialog"] as const)("%s closes with Escape on the popup and never clicks the trigger to close", async kind => {
  const change = vi.fn()
  mount(kind === "select" ? Country({ onOpenChange: change }, { label: "Target" })
    : kind === "menu" ? <Menu.Root onOpenChange={change}><Menu.Trigger>Target</Menu.Trigger><Menu.Portal><Menu.Positioner>
      <Menu.Popup><Menu.Item>Run</Menu.Item></Menu.Popup>
    </Menu.Positioner></Menu.Portal></Menu.Root> : <Dialog.Root onOpenChange={change}>
      <Dialog.Trigger>Target</Dialog.Trigger><Dialog.Portal><Dialog.Popup style={popupStyle}>
        <Dialog.Title>Details</Dialog.Title>
      </Dialog.Popup></Dialog.Portal>
    </Dialog.Root>)
  const agent = createAgent()
  const ref = agent.snapshot()[0].ref
  expect((await set(agent, ref, "setOpen", true)).ok).toBe(true)
  const role = kind === "select" ? "listbox" : kind
  const popup = get(document, "[role=" + role + "]")
  const keys = vi.fn()
  popup.addEventListener("keydown", keys)
  const clicks = vi.fn()
  get(document, "[aria-haspopup=" + role + "]").addEventListener("click", clicks)
  expect((await set(agent, ref, "setOpen", false)).ok).toBe(true)
  expect(keys).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ key: "Escape", target: popup, bubbles: true }))
  expect(clicks).not.toHaveBeenCalled()
  expect(change.mock.calls.map(([open]) => open)).toEqual([true, false])
  expect(visible(popup)).toBe(false)
})

test("reports a menu close that its controlled parent refuses", async () => {
  const changed = vi.fn()
  function Example() {
    const [open, setOpen] = useState(true)
    return <>
      <button onClick={() => setOpen(false)}>Reset</button>
      <Menu.Root open={open} onOpenChange={changed} modal={false}><Menu.Trigger>Target</Menu.Trigger>
        <Menu.Portal><Menu.Positioner><Menu.Popup><Menu.Item>Run</Menu.Item></Menu.Popup></Menu.Positioner></Menu.Portal>
      </Menu.Root>
    </>
  }
  const root = mount(<Example />)
  try {
    expect((await set(createAgent(), "Target", "setOpen", false)).error?.message).toContain("didn't take")
    expect(changed.mock.calls.map(([open]) => open)).toEqual([false])
    expect(visible(get(document, "[role=menu]"))).toBe(true)
  } finally {
    get(root, "button").click()
    expect(await until(() => !document.querySelector("[role=menu]"))).toBe(true)
  }
}, 8000)

test("refuses a Select argument of the wrong type without selecting an option", async () => {
  const changed = vi.fn()
  const opened = vi.fn()
  mount(Country({ defaultValue: "us", onValueChange: changed, onOpenChange: opened }))
  const agent = createAgent()
  expect((await set(agent, "Country", "setValue", false)).ok).toBe(false)
  expect(changed).not.toHaveBeenCalled()
  expect(opened.mock.calls.map(([open]) => open)).toEqual([true, false])
  expect(agent.snapshot()[0]).toMatchObject({ label: "Country", open: false, value: "United States" })
})

test("skips a Select option click if the option becomes selected before dispatch", async () => {
  const change = vi.fn()
  mount(Country({ defaultValue: "us", onValueChange: change }))
  const optionClick = vi.fn()
  const agent = createAgent({ allow() {
    const option = document.querySelector<HTMLElement>("[role=option]:last-child")
    if (option) {
      option.setAttribute("aria-selected", "true")
      option.addEventListener("click", optionClick)
    }
    return true
  } })
  expect((await set(agent, "Country", "setValue", "Germany")).ok).toBe(true)
  expect(change).not.toHaveBeenCalled()
  expect(optionClick).not.toHaveBeenCalled()
  expect(agent.snapshot()[0].open).toBe(false)
})

test("fails selection when the clicked radio disappears before verification", async () => {
  const root = html('<fieldset><legend>Mode</legend><label>Before<input name="mode" type="radio" value="before" checked></label><label>After<input name="mode" type="radio" value="after"></label></fieldset>')
  const before = get(root, '[value="before"]') as HTMLInputElement
  const after = get(root, '[value="after"]') as HTMLInputElement
  after.onclick = () => {
    before.checked = true
    after.remove()
  }
  expect((await set(createAgent(), "Mode", "setValue", "after")).error?.message).toContain("didn't take")
  expect(before.checked).toBe(true)
})

test.each(["text", "radio"] as const)("cancels the %s take wait when the signal is aborted after dispatch", async kind => {
  const controller = new AbortController()
  const root = html(kind === "text" ? '<input aria-label="Target" value="Before">'
    : '<fieldset><legend>Target</legend><label>Before<input type="radio" name="mode" value="before" checked></label><label>After<input type="radio" name="mode" value="after"></label></fieldset>')
  const input = get(root, "input:last-of-type") as HTMLInputElement
  const dispatched = vi.fn(() => {
    if (kind === "text") input.value = "Before"
    else (get(root, '[value="before"]') as HTMLInputElement).checked = true
    requestAnimationFrame(() => controller.abort())
  })
  get(root, kind === "text" ? "input" : '[value="after"]').addEventListener(kind === "text" ? "input" : "click", dispatched)
  const result = await createAgent().act({ steps: [
    { ref: "Target", action: "setValue", args: [kind === "text" ? "After" : "after"] },
  ] }, { signal: controller.signal })
  expect(result.error?.message).toContain("was cancelled")
  expect(dispatched).toHaveBeenCalledTimes(1)
})

test("closes a reopened custom-display Select when the option never becomes selected", async () => {
  const changed = vi.fn()
  const opened = vi.fn()
  mount(Country({ value: "us", onValueChange: changed, onOpenChange: opened }, { display: true }))
  const result = await set(createAgent(), "Country", "setValue", "Germany")
  expect(result.error?.message).toContain("didn't take")
  expect(changed).toHaveBeenCalledExactlyOnceWith("de", expect.any(Object))
  expect(opened.mock.calls.map(([open]) => open)).toEqual([true, false, true, false])
  expect([...document.querySelectorAll<HTMLElement>("[role=listbox]")].some(visible)).toBe(false)
})

test.each(["accepts", "refuses", "remounts and refuses", "disappears", "rolls back during readback"] as const)(
  "verifies the selected option when a Select display already matches (%s)", async behavior => {
    const changed = vi.fn()
    const opened = vi.fn()
    const save = vi.fn()
    function Example() {
      const [value, setValue] = useState("us")
      const [key, setKey] = useState(0)
      return <>{key !== -1 && <Select.Root key={key} items={countries} value={value} onOpenChange={open => {
        opened(open)
        if (open && opened.mock.calls.length === 3 && behavior === "rolls back during readback") {
          afterFramePairs(2, () => flushSync(() => setValue("us")))
        }
      }} onValueChange={next => {
        changed(next)
        if (behavior === "remounts and refuses") setKey(key + 1)
        if (behavior === "disappears") setKey(-1)
        if ((behavior === "accepts" || behavior === "rolls back during readback") && next !== null) setValue(next)
      }}>
        <Select.Trigger aria-label="Country"><Select.Value>{() => "Germany"}</Select.Value></Select.Trigger>
        <CountryOptions />
      </Select.Root>}<button onClick={save}>Save</button></>
    }
    const root = mount(<Example />)
    expect(get(root, "[role=combobox]").textContent).toBe("Germany")
    const result = await createAgent().act({ steps: [
      { ref: "Country", action: "setValue", args: ["Germany"] }, { ref: "Save", action: "press" },
    ] })
    const accepts = behavior === "accepts"
    expect(result.ok).toBe(accepts)
    if (!accepts) expect(result.error?.message).toContain("didn't take")
    expect(changed).toHaveBeenCalledExactlyOnceWith("de")
    expect(save).toHaveBeenCalledTimes(accepts ? 1 : 0)
    if (behavior === "disappears") {
      expect(root.querySelector("[role=combobox]")).toBeNull()
      return
    }
    const openings = opened.mock.calls.map(([open]) => open)
    expect(openings.slice(-2)).toEqual([true, false])
    expect(openings.filter(Boolean)).toHaveLength(2)
    expect(get(root, "[role=combobox]").getAttribute("aria-expanded")).toBe("false")
  },
)

test.each([false, true])("reads the settled option from a person-opened Select (list closes: %s)", async closes => {
  const opened = vi.fn()
  function Example() {
    const [value, setValue] = useState("us")
    const [open, setOpen] = useState(true)
    return <Select.Root items={countries} value={value} open={open} onOpenChange={(next, details) => {
      opened(next)
      if (details.reason !== "item-press") setOpen(next)
    }} onValueChange={next => {
      if (next !== null) setValue(next)
      if (closes) afterFramePairs(4, () => flushSync(() => setOpen(false)))
    }}>
      <Select.Trigger aria-label="Country"><Select.Value>{() => "Germany"}</Select.Value></Select.Trigger>
      <CountryOptions />
    </Select.Root>
  }
  const root = mount(<Example />)
  expect(await until(() => !!document.querySelector("[role=option]"))).toBe(true)
  expect((await set(createAgent(), "Country", "setValue", "Germany")).ok).toBe(true)
  expect(opened.mock.calls.map(([open]) => open)).toEqual(closes ? [false, true, false] : [false])
  expect(get(root, "[role=combobox]").getAttribute("aria-expanded")).toBe(String(!closes))
})
