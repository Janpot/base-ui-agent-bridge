import { Accordion } from "@base-ui/react/accordion"
import { Menu } from "@base-ui/react/menu"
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
