import { Accordion } from "@base-ui/react/accordion"
import { Menu } from "@base-ui/react/menu"
import { Dialog } from "@base-ui/react/dialog"
import { Tabs } from "@base-ui/react/tabs"
import { useState } from "react"
import { escape, until } from "../src/dom"
import { get, html, mount } from "./fixtures/dom"
import { Country } from "./fixtures/popups"
import { afterEach, expect, test, vi } from "vitest"
import type { AgentAction, Allow } from "../src"
import { createAgent, currentAgentStep } from "../src"

const container = document.createElement("div")
afterEach(() => container.remove())

test("asks for confirmation before dispatch and attributes the approved click", async () => {
  document.body.append(container)
  container.innerHTML = '<button data-agent-confirm=" Delete it. ">Delete</button>'
  const button = container.querySelector("button")!
  const calls = vi.fn(currentAgentStep)
  button.addEventListener("click", calls)
  const input = { steps: [{ ref: "Delete", action: "press" }] }
  expect(await createAgent().act(input)).toMatchObject({
    ok: false, error: { step: 0, message: 'Needs a person: "Delete it.". Ask them to make this change themselves.' },
  })
  expect(calls).not.toHaveBeenCalled()
  const allow = vi.fn<Allow>(() => true)
  expect((await createAgent({ allow }).act(input)).ok).toBe(true)
  expect(allow).toHaveBeenCalledExactlyOnceWith(
    { ref: "c1", component: "button", label: "Delete", action: "press", args: [], confirm: "Delete it." },
    { signal: expect.any(AbortSignal) },
  )
  expect(calls.mock.results[0].value).toEqual(allow.mock.calls[0][0])
  button.click()
  expect(calls.mock.results[1].value).toBeUndefined()
})

test("rechecks a checked box, a read-only field and a changing confirmation after approval", async () => {
  document.body.append(container)
  container.innerHTML = '<label>Flag <input type="checkbox"></label><label>Name <input></label><button data-agent-confirm="Before">Save</button>'
  const [box, field] = container.querySelectorAll("input")
  const button = container.querySelector("button")!
  const changed = vi.fn()
  box.addEventListener("click", changed)
  field.addEventListener("input", changed)
  button.addEventListener("click", changed)
  const asks: AgentAction[] = []
  const agent = createAgent({ allow: async step => {
    asks.push(step)
    if (step.label === "Flag") box.checked = true
    if (step.label === "Name") field.readOnly = true
    if (step.label === "Save" && step.confirm === "Before") button.dataset.agentConfirm = "After"
    return true
  } })
  expect((await agent.act({ steps: [{ ref: "Flag", action: "setChecked", args: [true] }] }))).toMatchObject({
    ok: true, steps: [{ step: 0, ref: "c1" }], values: { "c1 Flag": true },
  })
  expect(changed).not.toHaveBeenCalled()
  expect((await agent.act({ steps: [{ ref: "Name", action: "setValue", args: ["Atlas"] }] })).error?.message).toContain("disabled now")
  expect(changed).not.toHaveBeenCalled()
  expect((await agent.act({ steps: [{ ref: "Save", action: "press" }] })).ok).toBe(true)
  expect(asks.map(step => step.confirm)).toEqual([undefined, undefined, "Before", "After"])
  expect(changed).toHaveBeenCalledTimes(1)
})

test.each(["timeout", "abort"] as const)("%s releases the queue and aborts the allow signal", async mode => {
  document.body.append(container)
  container.innerHTML = "<button>Hold</button><button>Next</button>"
  const callbacks = vi.fn()
  for (const button of container.querySelectorAll("button")) button.onclick = callbacks
  const controller = new AbortController()
  let hold: AbortSignal | undefined
  let started: (() => void) | undefined
  const waiting = new Promise<void>(resolve => { started = resolve })
  const agent = createAgent({ timeout: 40, allow: (step, { signal }) => {
    if (step.label !== "Hold") return true
    hold = signal
    started?.()
    return new Promise<boolean>(() => {})
  } })
  const first = agent.act({ steps: [{ ref: "Hold", action: "press" }] }, { signal: controller.signal })
  const query = agent.query({ text: "Next" })
  const second = agent.act({ steps: [{ ref: "Next", action: "press" }] })
  await waiting
  if (mode === "abort") controller.abort()
  expect((await first).error?.message).toMatch(mode === "abort" ? /press on c1 was cancelled/ : /No answer to press on c1 in 40 ms/)
  expect(hold?.aborted).toBe(true)
  expect(await query).toMatchObject([{ label: "Next" }])
  expect((await second).ok).toBe(true)
  expect(callbacks).toHaveBeenCalledTimes(1)
})

test("asks again when a new anchor reclaims the approved field's ref", async () => {
  const root = html('<section aria-label="Profile"><input aria-label="Name" value="Before"></section>')
  const original = get(root, "input") as HTMLInputElement
  const replacement = original.cloneNode() as HTMLInputElement
  const written = vi.fn()
  replacement.addEventListener("input", written)
  const allow = vi.fn<Allow>(() => {
    if (original.isConnected) original.replaceWith(replacement)
    return true
  })
  const agent = createAgent({ allow })
  const [{ ref }] = agent.snapshot()
  const result = await agent.act({ steps: [{ ref, action: "setValue", args: ["After"] }] })
  expect(agent.snapshot()).toMatchObject([{ ref, label: "Name" }])
  expect(original.isConnected).toBe(false)
  expect(replacement.isConnected).toBe(true)
  expect({ requests: allow.mock.calls.map(([step]) => step.ref), ok: result.ok, writes: written.mock.calls.length })
    .toEqual({ requests: [ref, ref], ok: true, writes: 1 })
  expect(replacement.value).toBe("After")
})

test("asks again before closing a replacement dialog with the same trigger", async () => {
  const root = html('<button aria-haspopup="dialog" aria-controls="details">Open details</button><dialog id="details" aria-label="Details">Content</dialog>')
  const original = root.querySelector("dialog")!
  const replacement = original.cloneNode(true) as HTMLDialogElement
  const cancelled = vi.fn()
  original.addEventListener("cancel", cancelled)
  replacement.addEventListener("cancel", cancelled)
  original.show()
  const allow = vi.fn<Allow>(async () => {
    if (!original.isConnected) return false
    original.close()
    original.replaceWith(replacement)
    replacement.show()
    return true
  })
  const agent = createAgent({ allow })
  const [{ ref }] = agent.snapshot()
  const result = await agent.act({ steps: [{ ref, action: "setOpen", args: [false] }] })
  expect(allow).toHaveBeenCalledTimes(2)
  expect(allow.mock.calls[0][0]).toEqual(allow.mock.calls[1][0])
  expect(result.error?.message).toContain("refused setOpen")
  expect(cancelled).not.toHaveBeenCalled()
  expect(replacement.open).toBe(true)
})

test("keeps verification on the dispatched field when a later remount reclaims its ref", async () => {
  const root = html('<input aria-label="Name" value="Before">')
  const original = get(root, "input") as HTMLInputElement
  const approved = original.cloneNode() as HTMLInputElement
  const later = original.cloneNode() as HTMLInputElement
  later.value = "After"
  approved.addEventListener("input", () => approved.replaceWith(later))
  const allow = vi.fn<Allow>(() => {
    if (original.isConnected) original.replaceWith(approved)
    return true
  })
  const agent = createAgent({ allow })
  const [{ ref }] = agent.snapshot()
  const result = await agent.act({ steps: [{ ref, action: "setValue", args: ["After"] }] })
  expect(allow).toHaveBeenCalledTimes(2)
  expect(later.isConnected).toBe(true)
  expect(agent.snapshot()).toMatchObject([{ ref, value: "After" }])
  expect(result.ok).toBe(false)
})

test.each([["B", "A; B"], ["A", "A"]])("joins step confirmations with a chosen-item mark of %s", async (mark, confirm) => {
  html(`<select aria-label="Choice" data-agent-confirm=" A ">
    <option selected>Before</option><option data-agent-confirm="${mark}">After</option>
  </select>`)
  const allow = vi.fn<Allow>(() => true)
  const result = await createAgent({ allow }).act({ steps: [{ ref: "Choice", action: "setValue", args: ["After"] }] })
  expect(result.ok).toBe(true)
  expect(allow).toHaveBeenCalledExactlyOnceWith(
    { ref: "c1", component: "select", label: "Choice", action: "setValue", args: ["After"], confirm },
    { signal: expect.any(AbortSignal) },
  )
})

test("waits 300,000 ms by default for an approval to answer", async () => {
  const root = html("<button>Run</button>")
  const clicked = vi.fn()
  get(root, "button").onclick = clicked
  const allow = vi.fn<Allow>(() => new Promise<boolean>(() => {}))
  const controller = new AbortController()
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
  try {
    const finished = vi.fn()
    const result = createAgent({ allow }).act({ steps: [{ ref: "Run", action: "press" }] }, { signal: controller.signal })
    void result.then(finished)
    expect(await until(() => allow.mock.calls.length > 0)).toBe(true)
    const { signal } = allow.mock.calls[0][1]
    await vi.advanceTimersByTimeAsync(299_999)
    expect(signal.aborted).toBe(false)
    expect(finished).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(signal.aborted).toBe(true)
    expect((await result).error?.message).toContain("No answer to press on c1 in 300 seconds, so it didn't run.")
    expect(clicked).not.toHaveBeenCalled()
  } finally {
    controller.abort()
    vi.useRealTimers()
  }
})

test("asks again for an explicit tab step after a person changes the displaced selection", async () => {
  const tabs = mount(<Tabs.Root defaultValue="one">
    <Tabs.List aria-label="Sections">
      <Tabs.Tab value="one">One</Tabs.Tab><Tabs.Tab value="two">Two</Tabs.Tab><Tabs.Tab value="three">Three</Tabs.Tab>
    </Tabs.List>
    <Tabs.Panel value="one">First</Tabs.Panel><Tabs.Panel value="two">Second</Tabs.Panel><Tabs.Panel value="three">Third</Tabs.Panel>
  </Tabs.Root>)
  const asks = vi.fn<Allow>(() => true)
  asks.mockImplementationOnce(() => {
    get(tabs, "[role=tab]:nth-child(3)").click()
    return true
  })
  const agent = createAgent({ allow: asks })
  expect((await agent.act({ steps: [{ ref: "Sections", action: "setValue", args: ["Two"] }] })).ok).toBe(true)
  expect(asks).toHaveBeenCalledTimes(2)
  expect(get(tabs, '[aria-selected=true]').textContent).toBe("Two")
})

test("asks again when a marked option is revealed, with the mark", async () => {
  const changes = vi.fn()
  mount(Country({ defaultValue: "us", onValueChange: changes }, { marked: true }))
  const allow = vi.fn<Allow>(() => true)
  const result = await createAgent({ allow }).act({ steps: [{ ref: "Country", action: "setValue", args: ["Germany"] }] })
  expect(result.error).toBeUndefined()
  expect(allow.mock.calls.map(([step]) => step.confirm)).toEqual([undefined, "Change country"])
  expect(changes).toHaveBeenCalledExactlyOnceWith("de", expect.any(Object))
})

test("reuses approval when reopening a custom-display Select to verify", async () => {
  const changed = vi.fn()
  const opened = vi.fn()
  mount(Country({ defaultValue: "us", onValueChange: changed, onOpenChange: opened }, { display: true }))
  const allow = vi.fn<Allow>(() => false).mockReturnValueOnce(true).mockReturnValueOnce(true)
  const result = await createAgent({ allow }).act({ steps: [{ ref: "Country", action: "setValue", args: ["Germany"] }] })
  expect(result.error).toBeUndefined()
  expect(result.ok).toBe(true)
  expect(allow).toHaveBeenCalledTimes(2)
  expect(changed).toHaveBeenCalledExactlyOnceWith("de", expect.any(Object))
  expect(opened.mock.calls.map(([open]) => open)).toEqual([true, false, true, false])
})

test("reuses approval when reopening a menu to verify a checkbox", async () => {
  const changed = vi.fn()
  const opened = vi.fn()
  function Example() {
    const [checked, setChecked] = useState(false)
    return <Menu.Root onOpenChange={opened}><Menu.Trigger>Options</Menu.Trigger>
      <Menu.Portal><Menu.Positioner><Menu.Popup>
        <Menu.CheckboxItem checked={checked} closeOnClick style={{ padding: 8 }} onCheckedChange={next => {
          setChecked(next)
          changed(next)
        }}>Flag</Menu.CheckboxItem>
      </Menu.Popup></Menu.Positioner></Menu.Portal>
    </Menu.Root>
  }
  mount(<Example />)
  const allow = vi.fn<Allow>(() => false).mockReturnValueOnce(true).mockReturnValueOnce(true)
  const result = await createAgent({ allow }).act({ steps: [{ ref: "Options", action: "press", args: ["Flag"] }] })
  expect(result.error).toBeUndefined()
  expect(result.ok).toBe(true)
  expect(allow).toHaveBeenCalledTimes(2)
  expect(changed).toHaveBeenCalledExactlyOnceWith(true)
  expect(opened.mock.calls.map(([open]) => open)).toEqual([true, false, true, false])
})

test("includes the mark of an open accordion sibling that can be displaced", async () => {
  mount(<Accordion.Root defaultValue={["a"]}>
    <Accordion.Item value="a"><Accordion.Header><Accordion.Trigger data-agent-confirm="Close A">A</Accordion.Trigger></Accordion.Header>
      <Accordion.Panel>First</Accordion.Panel></Accordion.Item>
    <Accordion.Item value="b"><Accordion.Header><Accordion.Trigger>B</Accordion.Trigger></Accordion.Header>
      <Accordion.Panel>Second</Accordion.Panel></Accordion.Item>
  </Accordion.Root>)
  const allow = vi.fn<Allow>(() => true)
  const agent = createAgent({ allow })
  expect((await agent.act({ steps: [{ ref: "B", action: "open" }] })).ok).toBe(true)
  expect(allow.mock.calls.map(([step]) => step.confirm)).toEqual(["Close A"])
  expect(agent.snapshot()).toMatchObject([{ component: "accordion", value: ["B"] }])
})

test("includes the checked menu radio's mark when selecting a different radio", async () => {
  const changed = vi.fn()
  const root = mount(<Menu.Root><Menu.Trigger>Choose</Menu.Trigger>
    <Menu.Portal><Menu.Positioner><Menu.Popup style={{ minWidth: 120 }}>
      <Menu.RadioGroup defaultValue="a" onValueChange={changed}>
        <Menu.RadioItem value="a" data-agent-confirm="Deselect A">A</Menu.RadioItem>
        <Menu.RadioItem value="b">B</Menu.RadioItem>
      </Menu.RadioGroup>
    </Menu.Popup></Menu.Positioner></Menu.Portal>
  </Menu.Root>)
  const allow = vi.fn<Allow>(() => true)
  get(root, "button").click()
  expect(await until(() => !!document.querySelector('[role=menuitemradio]'))).toBe(true)
  expect((await createAgent({ allow }).act({ steps: [{ ref: "Choose", action: "press", args: ["B"] }] })).ok).toBe(true)
  expect(allow.mock.calls.map(([step]) => step.confirm)).toEqual(["Deselect A"])
  expect(changed).toHaveBeenCalledExactlyOnceWith("b", expect.any(Object))
  escape(get(document, "[role=menu]"))
  expect(await until(() => !document.querySelector("[role=menu]"))).toBe(true)
})

test("resolves native radios with identical labels by value", async () => {
  const root = html('<fieldset><legend>Speed</legend><label>Same <input type="radio" name="speed" value="a" checked></label><label>Same <input type="radio" name="speed" value="b"></label></fieldset>')
  const agent = createAgent()
  expect((await agent.act({ steps: [{ ref: "Speed", action: "setValue", args: ["b"] }] })).ok).toBe(true)
  expect((get(root, '[value=b]') as HTMLInputElement).checked).toBe(true)
  expect((await agent.act({ steps: [{ ref: "Speed", action: "setValue", args: ["a"] }] })).ok).toBe(true)
  expect((get(root, '[value=a]') as HTMLInputElement).checked).toBe(true)
})

test("asks separately to enter two tablists that both have Settings", async () => {
  const panel = (name: string) => <Tabs.Root key={name} defaultValue="one">
    <Tabs.List aria-label={name}><Tabs.Tab value="one">General</Tabs.Tab><Tabs.Tab value="two">Settings</Tabs.Tab></Tabs.List>
    <Tabs.Panel value="one">First</Tabs.Panel><Tabs.Panel value="two"><button>{name} action</button></Tabs.Panel>
  </Tabs.Root>
  const root = mount(<>{panel("A")}{panel("B")}</>)
  const allow = vi.fn<Allow>(() => true)
  const result = await createAgent({ allow }).query({ closed: true })
  expect(result).toEqual(expect.arrayContaining([
    expect.objectContaining({ label: "A action", offPage: true }),
    expect.objectContaining({ label: "B action", offPage: true }),
  ]))
  expect(allow.mock.calls.map(([step]) => [step.label, step.args])).toEqual([["A", ["Settings"]], ["B", ["Settings"]]])
  expect([...root.querySelectorAll("[aria-selected=true]")].map(el => el.textContent)).toEqual(["General", "General"])
})

test.each([
  ["a synchronous refusal", "", (): boolean => false, "The app refused press on c1."],
  ["an asynchronous refusal", ' data-agent-confirm="Before saving"', async (): Promise<boolean> => false, 'The person said no to "Before saving".'],
  ["a thrown error", "", () => { throw new Error("Approval threw") }, "Approval threw"],
  ["a rejected answer", "", async () => { throw new Error("Approval rejected") }, "Approval rejected"],
] as const)("returns %s without dispatching the step", async (_name, mark, answer, expected) => {
  const root = html(`<button${mark}>Save</button>`)
  const clicked = vi.fn()
  get(root, "button").onclick = clicked
  const allow = vi.fn<Allow>(answer)
  const result = await createAgent({ allow }).act({ steps: [{ ref: "Save", action: "press" }] })
  expect(result).toMatchObject({ ok: false, error: { step: 0, message: expected }, steps: [] })
  expect(allow).toHaveBeenCalledTimes(1)
  expect(clicked).not.toHaveBeenCalled()
  expect(currentAgentStep()).toBeUndefined()
})

test("passes no optional fields for an unnamed unmarked control and scopes attribution to the callback", async () => {
  const clicked = vi.fn(currentAgentStep)
  const later = vi.fn(currentAgentStep)
  const duringApproval = vi.fn(currentAgentStep)
  const root = html("<button style='width:32px;height:24px'></button>")
  const button = get(root, "button")
  button.onclick = async () => {
    clicked()
    await Promise.resolve()
    later()
  }
  const allow = vi.fn<Allow>(async (_step, { signal }) => {
    duringApproval()
    expect(signal.aborted).toBe(false)
    await Promise.resolve()
    duringApproval()
    expect(signal.aborted).toBe(false)
    return true
  })
  const agent = createAgent({ allow })
  expect(currentAgentStep()).toBeUndefined()
  expect((await agent.act({ steps: [{ ref: agent.snapshot()[0].ref, action: "press" }] })).ok).toBe(true)
  expect(allow.mock.calls[0][0]).toStrictEqual({ ref: "c1", component: "button", action: "press", args: [] })
  expect(clicked.mock.results.map(call => call.value)).toEqual([allow.mock.calls[0][0]])
  expect(duringApproval.mock.results.map(call => call.value)).toEqual([undefined, undefined])
  expect(later.mock.results.map(call => call.value)).toEqual([undefined])
  expect(currentAgentStep()).toBeUndefined()
})

test("asks again for an identical choice mounted on a new DOM node", async () => {
  const root = html('<label>Theme <select><option>Light</option><option>Dark</option></select></label>')
  const select = root.querySelector("select")!
  const changed = vi.fn()
  select.onchange = changed
  const allow = vi.fn<Allow>(() => true).mockImplementationOnce(() => {
    const option = select.options[1]
    option.replaceWith(option.cloneNode(true))
    return true
  })
  const result = await createAgent({ allow }).act({ steps: [{ ref: "Theme", action: "setValue", args: ["Dark"] }] })
  expect(result.ok).toBe(true)
  expect(allow.mock.calls.map(([step]) => step)).toEqual([
    { ref: "c1", component: "select", label: "Theme", action: "setValue", args: ["Dark"] },
    { ref: "c1", component: "select", label: "Theme", action: "setValue", args: ["Dark"] },
  ])
  expect(changed).toHaveBeenCalledTimes(1)
  expect(select.value).toBe("Dark")
})

test("stops a step when the approval key keeps changing", async () => {
  const root = html('<button data-agent-confirm="Revision 0">Save</button>')
  const button = get(root, "button")
  const clicked = vi.fn()
  button.onclick = clicked
  let revision = 0
  const allow = vi.fn<Allow>(() => {
    button.dataset.agentConfirm = `Revision ${++revision}`
    return true
  })
  const result = await createAgent({ allow }).act({ steps: [{ ref: "Save", action: "press" }] })
  expect(result.error).toEqual({ step: 0, message: "c1 kept changing while it was being approved." })
  expect(allow.mock.calls.map(([step]) => step.confirm)).toEqual(["Revision 0", "Revision 1", "Revision 2"])
  expect(clicked).not.toHaveBeenCalled()
})

test("asks again for the same action in a later step", async () => {
  const root = html("<button>Save</button>")
  const clicked = vi.fn()
  get(root, "button").onclick = clicked
  const allow = vi.fn<Allow>(() => true).mockReturnValueOnce(true).mockReturnValueOnce(false)
  const step = { ref: "Save", action: "press" }
  const result = await createAgent({ allow }).act({ steps: [step, step] })
  expect(result.error).toEqual({ step: 1, message: "The app refused press on c1. The steps before this one stay done." })
  expect(allow).toHaveBeenCalledTimes(2)
  expect(clicked).toHaveBeenCalledTimes(1)
})

test("asks a person to press the named button when opening a marked menu without approval", async () => {
  const opened = vi.fn()
  mount(<Menu.Root onOpenChange={opened}><Menu.Trigger data-agent-confirm="Review first">Options</Menu.Trigger></Menu.Root>)
  const result = await createAgent().act({ steps: [{ ref: "Options", action: "press", args: ["Remove"] }] })
  expect(result.error).toEqual({ step: 0, message: 'Needs a person: "Review first". Ask them to press "Remove" themselves.' })
  expect(opened).not.toHaveBeenCalled()
})

test("attributes menu opens, item clicks and Escape cleanup to the requested press", async () => {
  const events: [string, AgentAction | undefined][] = []
  mount(<Menu.Root onOpenChange={open => events.push([open ? "open" : "close", currentAgentStep()])}>
    <Menu.Trigger>Options</Menu.Trigger>
    <Menu.Portal><Menu.Positioner><Menu.Popup>
      <Menu.Item style={{ padding: 8 }} onClick={() => events.push(["item", currentAgentStep()])}>Run</Menu.Item>
    </Menu.Popup></Menu.Positioner></Menu.Portal>
  </Menu.Root>)
  const agent = createAgent()
  expect((await agent.act({ steps: [{ ref: "Options", action: "press", args: ["Run"] }] })).ok).toBe(true)
  expect(events.splice(0)).toEqual(["open", "item", "close"].map(event => [
    event, { ref: "c1", component: "menu", label: "Options", action: "press", args: ["Run"] },
  ]))
  expect((await agent.act({ steps: [{ ref: "Options", action: "press", args: ["Missing"] }] })).ok).toBe(false)
  expect(events).toEqual(["open", "close"].map(event => [
    event, { ref: "c1", component: "menu", label: "Options", action: "press", args: ["Missing"] },
  ]))
  expect(document.querySelector("[role=menu]")).toBeNull()
  expect(currentAgentStep()).toBeUndefined()
})

test("clears attribution even when a dispatched event throws", async () => {
  const root = html('<input aria-label="Name"><button>Check</button>')
  const field = root.querySelector("input")!
  const within = vi.fn(currentAgentStep)
  const outside = vi.fn(currentAgentStep)
  field.dispatchEvent = () => {
    within()
    throw new Error("Input dispatch broke")
  }
  const check = get(root, "button")
  check.onclick = outside
  const result = await createAgent().act({ steps: [{ ref: "Name", action: "setValue", args: ["Next"] }] })
  expect(result.error).toEqual({ step: 0, message: "Input dispatch broke" })
  expect(within.mock.results[0].value).toEqual({
    ref: "c1", component: "input", label: "Name", action: "setValue", args: ["Next"],
  })
  check.click()
  expect(outside.mock.results[0].value).toBeUndefined()
})

test("attributes menu checkbox and radio changes to the press on their owner", async () => {
  const changed = vi.fn((value: string | boolean) => [value, currentAgentStep()])
  mount(<Menu.Root><Menu.Trigger>Options</Menu.Trigger>
    <Menu.Portal><Menu.Positioner><Menu.Popup>
      <Menu.CheckboxItem style={{ padding: 8 }} closeOnClick={false} onCheckedChange={changed}>Flag</Menu.CheckboxItem>
      <Menu.RadioGroup defaultValue="one" onValueChange={changed}>
        <Menu.RadioItem value="one">One</Menu.RadioItem><Menu.RadioItem closeOnClick={false} style={{ padding: 8 }} value="two">Two</Menu.RadioItem>
      </Menu.RadioGroup>
    </Menu.Popup></Menu.Positioner></Menu.Portal>
  </Menu.Root>)
  const result = await createAgent().act({ steps: [
    { ref: "Options", action: "press", args: ["Flag"] }, { ref: "Options", action: "press", args: ["Two"] },
  ] })
  escape(get(document, "[role=menu]"))
  expect(await until(() => !document.querySelector("[role=menu]"))).toBe(true)
  expect(result.error).toBeUndefined()
  expect(changed.mock.results.map(call => call.value)).toEqual([
    [true, { ref: "c1", component: "menu", label: "Options", action: "press", args: ["Flag"] }],
    ["two", { ref: "c1", component: "menu", label: "Options", action: "press", args: ["Two"] }],
  ])
})

test("attributes dialog open and Escape callbacks to the requested steps", async () => {
  const changed = vi.fn((open: boolean) => [open, currentAgentStep()])
  mount(<Dialog.Root onOpenChange={changed}>
    <Dialog.Trigger>Open Details</Dialog.Trigger>
    <Dialog.Portal><Dialog.Popup style={{ position: "fixed", left: 140, top: 90, padding: 20 }}>
      <Dialog.Title>Details</Dialog.Title><Dialog.Close>Close</Dialog.Close>
    </Dialog.Popup></Dialog.Portal>
  </Dialog.Root>)
  const agent = createAgent()
  expect((await agent.act({ steps: [
    { ref: "Open Details", action: "setOpen", args: [true] },
    { ref: "Details", action: "setOpen", args: [false] },
  ] })).ok).toBe(true)
  expect(changed.mock.results.map(call => call.value)).toEqual([
    [true, { ref: "c1", component: "dialog", label: "Open Details", action: "setOpen", args: [true] }],
    [false, { ref: "c1", component: "dialog", label: "Details", action: "setOpen", args: [false] }],
  ])
  expect(document.querySelector("[role=dialog]")).toBeNull()
})

test.each([
  ["select", '<label>Choice <select><option selected data-agent-confirm="Leave Old">Old</option><option>New</option></select></label>'],
  ["radio", '<fieldset><legend>Choice</legend><label>Old <input type="radio" name="choice" value="old" checked data-agent-confirm="Leave Old"></label><label>New <input type="radio" name="choice" value="new"></label></fieldset>'],
] as const)("includes the selected %s item's confirmation before replacing it", async (component, markup) => {
  const root = html(markup)
  const changed = vi.fn()
  root.addEventListener("change", changed)
  const allow = vi.fn<Allow>(() => false)
  const result = await createAgent({ allow }).act({ steps: [{ ref: "Choice", action: "setValue", args: ["New"] }] })
  expect(allow).toHaveBeenCalledExactlyOnceWith(
    { ref: "c1", component, label: "Choice", action: "setValue", args: ["New"], confirm: "Leave Old" },
    { signal: expect.any(AbortSignal) },
  )
  expect(result.error).toEqual({ step: 0, message: 'The person said no to "Leave Old".' })
  expect(changed).not.toHaveBeenCalled()
})
