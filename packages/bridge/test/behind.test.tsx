import { Accordion } from "@base-ui/react/accordion"
import { Collapsible } from "@base-ui/react/collapsible"
import { Tabs } from "@base-ui/react/tabs"
import { useState } from "react"
import type { Allow } from "../src"
import { get, html, mount } from "./fixtures/dom"
import { expect, test, vi } from "vitest"
import { createAgent, currentAgentStep } from "../src"
import { benchmark } from "./fixtures/benchmark"
import { Section } from "./fixtures/behind"

vi.mock("react-dom/client", { spy: true })



test("queries closed benchmark sections in walk order and restores General refs", async () => {
  await benchmark()
  const agent = createAgent()
  const original = agent.snapshot()
  const result = await agent.query({ closed: true })
  const member = (ref: string, label: string, role: string) => ({
    ref, component: "menu", label: `Actions for ${label}`, row: `${label} ${role}`, open: false,
    section: "Members", offPage: true, actions: [],
  })
  const toggle = (ref: string, label: string, checked: boolean, channel: string) => ({
    ref, component: "switch", label, checked,
    section: `Notifications > ${channel}`, offPage: true, actions: [],
  })
  expect(JSON.parse(JSON.stringify(result))).toEqual([
    ...JSON.parse(JSON.stringify(original.slice(0, 4))),
    member("c5", "Ada Okafor", "Admin"),
    member("c6", "Ben Carter", "Member"),
    member("c7", "Chloé Martin", "Member"),
    {
      ref: "c29", component: "accordion", value: [], section: "Notifications", offPage: true, actions: [],
      items: [{ value: "Email", label: "Email" }, { value: "Slack", label: "Slack" }],
    },
    toggle("c30", "Deploy failures", false, "Email"),
    toggle("c31", "Weekly digest", true, "Email"),
    toggle("c32", "Mentions", true, "Email"),
    toggle("c33", "Deploy failures", true, "Slack"),
    toggle("c34", "New members", false, "Slack"),
    { ref: "more", component: "more", more: 21, use: "query", actions: [] },
  ])
  expect(agent.snapshot()).toEqual(original)
})

test("leaves a unique scoped route open", async () => {
  await benchmark()
  const agent = createAgent()
  expect(await agent.act({ steps: [
    { ref: "Email notifications > Deploy failures", action: "setChecked", args: [true] },
  ] })).toMatchObject({ ok: true, steps: [{ changes: expect.arrayContaining([
    { component: "switch", label: "Deploy failures", key: "checked", value: true },
  ]) }] })
  expect(agent.snapshot()).toEqual(expect.arrayContaining([
    expect.objectContaining({ component: "tabs", value: "Notifications" }),
    expect.objectContaining({ component: "accordion", value: ["Email"] }),
  ]))
})

test.each([
  ["tab", "Password", <Tabs.Root defaultValue="general">
    <Tabs.List><Tabs.Tab value="general">General</Tabs.Tab><Tabs.Tab value="security">Security</Tabs.Tab></Tabs.List>
    <Tabs.Panel value="general">General settings</Tabs.Panel>
    <Tabs.Panel value="security"><input type="password" aria-label="Password" /></Tabs.Panel>
  </Tabs.Root>],
  ["accordion section", "Security > Password", <Accordion.Root>
    <Accordion.Item value="security">
      <Accordion.Header><Accordion.Trigger>Security</Accordion.Trigger></Accordion.Header>
      <Accordion.Panel><input type="password" aria-label="Password" /></Accordion.Panel>
    </Accordion.Item>
  </Accordion.Root>],
] as const)("sets a private field behind a closed %s without exposing its value", async (_place, ref, page) => {
  const root = mount(page)
  const agent = createAgent()
  const value = "round-two-password-canary"
  expect(root.querySelector('input[type="password"]')).toBeNull()
  const result = await agent.act({ steps: [{ ref, action: "setValue", args: [value] }] })
  expect(result).toMatchObject({ ok: true, steps: [{ step: 0 }] })
  expect(root.querySelector<HTMLInputElement>('input[type="password"]')?.value).toBe(value)
  const snapshot = agent.snapshot()
  const query = await agent.query({ text: "Password" })
  expect(JSON.stringify({ result, snapshot, query })).not.toContain(value)
  expect(query).toEqual(expect.arrayContaining([expect.objectContaining({ label: "Password", value: "[redacted]" })]))
})

test("tries an additive section before switching tabs and ignores an unrelated collapsed button", async () => {
  const clicks: string[] = []
  const irrelevant = vi.fn()
  const root = mount(<>
    <Accordion.Root><Accordion.Item value="a"><Accordion.Header><Accordion.Trigger onClick={() => clicks.push("Accordion")}>Extra</Accordion.Trigger></Accordion.Header>
      <Accordion.Panel><button>Target</button></Accordion.Panel></Accordion.Item></Accordion.Root>
    <Tabs.Root defaultValue="a">
      <Tabs.List><Tabs.Tab value="a">First</Tabs.Tab><Tabs.Tab value="b" onClick={() => clicks.push("Tab")}>Second</Tabs.Tab></Tabs.List>
      <Tabs.Panel value="a">First</Tabs.Panel><Tabs.Panel value="b"><button>Target</button></Tabs.Panel>
    </Tabs.Root>
    <button aria-expanded="false" onClick={irrelevant}>Unrelated</button>
  </>)
  const agent = createAgent()
  expect((await agent.act({ steps: [{ ref: "Target", action: "press" }] })).ok).toBe(true)
  expect(clicks).toEqual(["Accordion", "Accordion", "Accordion"])
  expect((await agent.act({ steps: [{ ref: "Missing", action: "press" }] })).ok).toBe(false)
  expect(await agent.query({ closed: true })).toEqual(expect.arrayContaining([expect.objectContaining({ offPage: true })]))
  expect(irrelevant).not.toHaveBeenCalled()
  expect(get(root, "[role=tab][aria-selected=true]").textContent).toBe("First")
})

function threeTabs(onChange?: (tab: string) => void) {
  return mount(<Tabs.Root defaultValue="a" onValueChange={onChange}>
    <Tabs.List aria-label="Sections"><Tabs.Tab value="a">First</Tabs.Tab><Tabs.Tab value="b">Second</Tabs.Tab>
      <Tabs.Tab value="c" data-agent-confirm="Do not walk here">Third</Tabs.Tab></Tabs.List>
    <Tabs.Panel value="a">One</Tabs.Panel><Tabs.Panel value="b"><button>Found</button></Tabs.Panel><Tabs.Panel value="c">Three</Tabs.Panel>
  </Tabs.Root>)
}

test.each(["allow", "dispatch", "mark"] as const)("skips a restore when the person changed the tab or marked its inverse during %s", async mode => {
  const calls: string[] = []
  const root = threeTabs(tab => {
    calls.push(tab)
    if (tab === "b" && mode === "dispatch") queueMicrotask(() => get(root, "[role=tab]:nth-child(3)").click())
    if (tab === "b" && mode === "mark") get(root, "[role=tab]").setAttribute("data-agent-confirm", "Stay")
  })
  const allow = vi.fn<Allow>(() => {
    if (mode === "allow") get(root, "[role=tab]:nth-child(3)").click()
    return true
  })
  await createAgent({ allow }).query({ closed: true })
  expect(calls).toEqual(mode === "allow" ? ["c"] : mode === "dispatch" ? ["b", "c"] : ["b"])
  expect(get(root, "[aria-selected=true]").textContent).toBe(mode === "mark" ? "Second" : "Third")
})

test("reuses the selected route when its inverse was skipped", async () => {
  const changes = vi.fn((tab: string) => {
    if (tab === "b") get(root, "[role=tab]").setAttribute("data-agent-confirm", "Stay on Second")
  })
  const root = threeTabs(changes)
  const pressed = vi.fn()
  root.addEventListener("click", event => {
    if ((event.target as HTMLElement).textContent === "Found") pressed()
  })
  const result = await createAgent().act({ steps: [{ ref: "Found", action: "press" }] })
  expect(result.ok).toBe(true)
  expect(changes).toHaveBeenCalledExactlyOnceWith("b", expect.any(Object))
  expect(pressed).toHaveBeenCalledTimes(1)
  expect(get(root, "[aria-selected=true]").textContent).toBe("Second")
})

test("restores a tab with no panel even when the original tab has one", async () => {
  const changes = vi.fn()
  const root = mount(<Tabs.Root defaultValue="a" onValueChange={changes}>
    <Tabs.List><Tabs.Tab value="a">First</Tabs.Tab><Tabs.Tab value="b">Second</Tabs.Tab></Tabs.List>
    <Tabs.Panel value="a"><button>Original action</button></Tabs.Panel>
  </Tabs.Root>)
  const result = await createAgent().query({ closed: true })
  expect(result).toEqual(expect.arrayContaining([expect.objectContaining({ label: "Original action" })]))
  expect(changes.mock.calls.map(([tab]) => tab)).toEqual(["b", "a"])
  expect(get(root, "[aria-selected=true]").textContent).toBe("First")
})

test("restores a multiple accordion without reopening a section the person closed", async () => {
  const opens: string[][] = []
  const root = mount(<Accordion.Root multiple defaultValue={["a"]} onValueChange={value => {
    opens.push(value)
    if (value.includes("a") && value.includes("b")) {
      // Let the walk read both items as open before the person's click.
      requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => {
        get(root, 'button[data-index="0"]').click()
      })))
    }
  }}>
    <Accordion.Item value="a"><Accordion.Header><Accordion.Trigger>A</Accordion.Trigger></Accordion.Header><Accordion.Panel>One</Accordion.Panel></Accordion.Item>
    <Accordion.Item value="b"><Accordion.Header><Accordion.Trigger>B</Accordion.Trigger></Accordion.Header><Accordion.Panel><button>Found</button></Accordion.Panel></Accordion.Item>
  </Accordion.Root>)
  expect(await createAgent().query({ closed: true })).toEqual(expect.arrayContaining([expect.objectContaining({ label: "Found", offPage: true })]))
  expect(opens).toEqual([["a", "b"], ["b"], []])
  expect(root.querySelector("[aria-expanded=true]")).toBeNull()
})

test("reports distinct matching closed routes and restores the original tab", async () => {
  const root = mount(<Tabs.Root defaultValue="a">
    <Tabs.List><Tabs.Tab value="a">First</Tabs.Tab><Tabs.Tab value="b">Second</Tabs.Tab><Tabs.Tab value="c">Third</Tabs.Tab></Tabs.List>
    <Tabs.Panel value="a">First</Tabs.Panel><Tabs.Panel value="b"><button>Save</button></Tabs.Panel>
    <Tabs.Panel value="c"><button>Save</button></Tabs.Panel>
  </Tabs.Root>)
  const result = await createAgent().act({ steps: [{ ref: "Save", action: "press" }] })
  expect(result.error?.message).toContain('"Save" is in 2 closed sections: Second, Third.')
  expect(get(root, "[aria-selected=true]").textContent).toBe("First")
})

test("walks additive accordions before earlier tabs and replaces an open accordion item in page order", async () => {
  const events: string[] = []
  mount(<>
    <Tabs.Root defaultValue="start" onValueChange={tab => events.push(tab)}>
      <Tabs.List><Tabs.Tab value="start">Start</Tabs.Tab><Tabs.Tab value="tab">Tab</Tabs.Tab></Tabs.List>
      <Tabs.Panel value="start"><button>Live</button></Tabs.Panel>
      <Tabs.Panel value="tab"><button>Tab control</button></Tabs.Panel>
    </Tabs.Root>
    <Accordion.Root defaultValue={["Original"]} onValueChange={value => events.push(value.join(",") || "none")}>
      <Section name="Original" />
      <Section name="Replacing"><button>Replacing control</button></Section>
    </Accordion.Root>
    <Accordion.Root onValueChange={value => events.push(value.join(",") || "empty")}>
      <Section name="Additive"><button>Additive control</button></Section>
      <Section name="Later"><button>Later control</button></Section>
    </Accordion.Root>
  </>)
  const allow = vi.fn<Allow>(() => true)
  const result = await createAgent({ allow }).query({ closed: true, kind: "button" })
  expect(result).toMatchObject([
    { label: "Live", actions: ["press"] },
    { label: "Additive control", offPage: true, section: "Additive", actions: [] },
    { label: "Later control", offPage: true, section: "Later", actions: [] },
    { label: "Tab control", offPage: true, section: "Tab", actions: [] },
    { label: "Replacing control", offPage: true, section: "Replacing", actions: [] },
  ])
  expect(events).toEqual(["Additive", "empty", "Later", "empty", "tab", "start", "Replacing", "none", "Original"])
  expect(allow.mock.calls.map(([step]) => [step.action, step.args])).toEqual([
    ["open", ["Additive"]], ["open", ["Later"]], ["setValue", ["Tab"]], ["open", ["Replacing"]],
  ])
})

test("walks past disabled, private, hidden, and marked places and never enters a collapsible", async () => {
  const skipped = vi.fn()
  mount(<>
    <Tabs.Root defaultValue="a" onValueChange={skipped}>
      <Tabs.List aria-disabled="true"><Tabs.Tab value="a">First</Tabs.Tab><Tabs.Tab value="b">Disabled holder</Tabs.Tab></Tabs.List>
      <Tabs.Panel value="b"><button>Disabled target</button></Tabs.Panel>
    </Tabs.Root>
    <Tabs.Root defaultValue="a" onValueChange={skipped}>
      <Tabs.List><Tabs.Tab value="a" data-agent-confirm="Keep selected">First</Tabs.Tab><Tabs.Tab value="b">Marked selection</Tabs.Tab></Tabs.List>
      <Tabs.Panel value="b"><button>Marked target</button></Tabs.Panel>
    </Tabs.Root>
    <Accordion.Root onValueChange={skipped}><Section name="Marked item" data-agent-confirm="Ask first" /></Accordion.Root>
    <Accordion.Root onValueChange={skipped}><Section name="Disabled item" disabled /></Accordion.Root>
    <Accordion.Root onValueChange={skipped} data-agent-secret=""><Section name="Private item" /></Accordion.Root>
    <Accordion.Root onValueChange={skipped} data-agent-hidden=""><Section name="Hidden item" /></Accordion.Root>
    <Collapsible.Root onOpenChange={skipped}>
      <Collapsible.Trigger>Collapsed</Collapsible.Trigger><Collapsible.Panel><button>Collapsed target</button></Collapsible.Panel>
    </Collapsible.Root>
    <Accordion.Root><Section name="Available"><button>Available target</button></Section></Accordion.Root>
  </>)
  const allow = vi.fn<Allow>(() => true)
  const agent = createAgent({ allow })
  expect(await agent.query({ closed: true, kind: "button" })).toMatchObject([{ label: "Available target" }])
  expect(allow.mock.calls.map(([step]) => step.args)).toEqual([["Available"]])
  expect((await agent.act({ steps: [{ ref: "Collapsed target", action: "press" }] })).ok).toBe(false)
  expect(skipped).not.toHaveBeenCalled()
})

test("skips duplicate destination labels without choosing either tab", async () => {
  const change = vi.fn()
  const allow = vi.fn<Allow>(() => true)
  mount(<Tabs.Root defaultValue="a" onValueChange={change}>
    <Tabs.List><Tabs.Tab value="a">First</Tabs.Tab><Tabs.Tab value="b">Same</Tabs.Tab><Tabs.Tab value="c">Same</Tabs.Tab></Tabs.List>
    <Tabs.Panel value="b"><button>Second button</button></Tabs.Panel>
    <Tabs.Panel value="c"><button>Third button</button></Tabs.Panel>
  </Tabs.Root>)
  expect(await createAgent({ allow }).query({ closed: true, kind: "button" })).toEqual([])
  expect(change).not.toHaveBeenCalled()
  expect(allow).not.toHaveBeenCalled()
})

test.each(["removed", "disabled", "hidden original", "missing original", "removed original", "disabled original"] as const)("skips a stale walk or inverse after a tablist is changed (%s)", async mode => {
  const root = html(`
    <div role="tablist" aria-label="Sections">
      <button role="tab" aria-selected="true">First</button>
      <button role="tab" aria-selected="false" aria-controls="second-panel">Second</button>
      <button role="tab" aria-selected="false">Third</button>
    </div>
    <div role="tabpanel" id="second-panel" hidden><button>Revealed</button></div>
  `)
  const list = get(root, "[role=tablist]")
  const [first, second, third] = list.querySelectorAll<HTMLButtonElement>("button")
  const panel = get(root, "[role=tabpanel]")
  const restore = vi.fn()
  first.onclick = restore
  third.onclick = vi.fn()
  second.onclick = () => {
    first.setAttribute("aria-selected", "false")
    second.setAttribute("aria-selected", "true")
    panel.hidden = false
    if (mode === "removed") requestAnimationFrame(() => list.remove())
    if (mode === "disabled") list.setAttribute("aria-disabled", "true")
    if (mode === "hidden original") requestAnimationFrame(() => first.setAttribute("data-agent-hidden", ""))
    if (mode === "missing original") first.removeAttribute("role")
    if (mode === "removed original") first.remove()
    if (mode === "disabled original") first.setAttribute("aria-disabled", "true")
    if (mode.endsWith("original")) third.setAttribute("data-agent-confirm", "Stay on Second")
  }
  const allow = vi.fn<Allow>(() => true)
  const found = await createAgent({ allow }).query({ closed: true, text: "Revealed", kind: "button" })
  expect(found).toMatchObject([{ label: "Revealed", actions: ["press"] }])
  expect(restore).not.toHaveBeenCalled()
  expect(third.onclick).not.toHaveBeenCalled()
  expect(allow.mock.calls.map(([step]) => step.args)).toEqual([["Second"]])
})

test("leaves an accordion alone when a person opens another item during the probe", async () => {
  const root = html(`
    <div>
      <div data-index="0"><button data-index="0" aria-expanded="false" aria-controls="probe">Probe</button>
        <div role="region" id="probe" hidden><button>Revealed</button></div></div>
      <div data-index="1"><button data-index="1" aria-expanded="false" data-agent-confirm="Person only">Other</button></div>
    </div>
  `)
  const probe = get(root, '[data-index="0"] > button')
  const other = get(root, '[data-index="1"] > button')
  const click = vi.fn(() => {
    probe.setAttribute("aria-expanded", "true")
    get(root, "[role=region]").hidden = false
    requestAnimationFrame(() => other.setAttribute("aria-expanded", "true"))
  })
  probe.onclick = click
  const result = await createAgent().query({ closed: true, kind: "button" })
  expect(result).toMatchObject([{ label: "Revealed", actions: ["press"] }])
  expect(click).toHaveBeenCalledTimes(1)
  expect([probe, other].map(el => el.getAttribute("aria-expanded"))).toEqual(["true", "true"])
})

test.each(["already reopened", "new selection", "removed displaced", "moved displaced"] as const)("restores only a still-closed displaced accordion item (%s)", async mode => {
  const root = html(`
    <div>
      <div data-index="0"><button data-index="0" aria-expanded="true">Original</button></div>
      <div data-index="1"><button data-index="1" aria-expanded="false" aria-controls="probe">Probe</button>
        <div role="region" id="probe" hidden><button>Found</button></div></div>
      <div data-index="2"><button data-index="2" aria-expanded="false" disabled>Third</button></div>
    </div>
  `)
  const [original, probe, third] = root.querySelectorAll<HTMLButtonElement>("button[data-index]")
  const panel = get(root, "#probe")
  const reopen = vi.fn()
  original.onclick = reopen
  const click = vi.fn(() => {
    const opening = probe.getAttribute("aria-expanded") === "false"
    probe.setAttribute("aria-expanded", String(opening))
    panel.hidden = !opening
    if (opening) {
      original.setAttribute("aria-expanded", "false")
      if (mode === "moved displaced") root.append(original)
    } else if (mode === "already reopened") original.setAttribute("aria-expanded", "true")
    else if (mode === "new selection") third.setAttribute("aria-expanded", "true")
    else if (mode === "removed displaced") original.remove()
  })
  probe.onclick = click
  expect(await createAgent().query({ closed: true, kind: "button" })).toMatchObject([{ label: "Found", offPage: true }])
  expect(click).toHaveBeenCalledTimes(2)
  expect(reopen).not.toHaveBeenCalled()
  expect(original.getAttribute("aria-expanded")).toBe(mode === "already reopened" ? "true" : "false")
  expect(third.getAttribute("aria-expanded")).toBe(mode === "new selection" ? "true" : "false")
})

test("keeps the first capture when the same control appears in more than one place", async () => {
  const root = html(`
    <div role="tablist"><button role="tab" aria-selected="true" aria-controls="initial-panel">First</button>
      <button role="tab" aria-selected="false" aria-controls="shared-panel">Second</button>
      <button role="tab" aria-selected="false" aria-controls="shared-panel">Third</button></div>
    <div id="initial-panel" role="tabpanel"></div>
    <div id="shared-panel" role="tabpanel" hidden><button>Shared</button></div>
  `)
  const tabs = [...root.querySelectorAll<HTMLButtonElement>("[role=tab]")]
  const panel = get(root, "#shared-panel")
  const initial = get(root, "#initial-panel")
  tabs.forEach((tab, index) => {
    tab.onclick = () => {
      tabs.forEach(item => item.setAttribute("aria-selected", String(item === tab)))
      get(panel, "button").textContent = index === 2 ? "Updated" : "Shared"
      panel.hidden = index === 0
      initial.hidden = index !== 0
    }
  })
  const agent = createAgent()
  const result = await agent.query({ closed: true, kind: "button" })
  expect(result).toMatchObject([{ ref: "c2", label: "Shared", section: "Second", offPage: true, actions: [] }])
  expect(await agent.query({ closed: true, text: "Updated" })).toEqual([])
})

test("opens kept-mounted content and reclaims the same refs after probing an unmounted panel twice", async () => {
  const change = vi.fn((tab: string) => [tab, currentAgentStep()?.args[0]])
  const root = mount(<Tabs.Root defaultValue="first" onValueChange={change}>
    <Tabs.List><Tabs.Tab value="first">First</Tabs.Tab><Tabs.Tab value="kept">Kept</Tabs.Tab><Tabs.Tab value="unmounted">Unmounted</Tabs.Tab></Tabs.List>
    <Tabs.Panel value="first"><input aria-label="Unsaved" defaultValue="Initial" /></Tabs.Panel>
    <Tabs.Panel keepMounted value="kept"><button>Kept control</button></Tabs.Panel>
    <Tabs.Panel value="unmounted"><button>Unmounted control</button></Tabs.Panel>
  </Tabs.Root>)
  const field = root.querySelector<HTMLInputElement>("input")!
  field.value = "Edited"
  const agent = createAgent()
  expect(get(root, "[hidden] button").textContent).toBe("Kept control")
  expect(agent.snapshot()).toMatchObject([{ component: "tabs" }, { label: "Unsaved", value: "Edited" }, { component: "closed" }])
  const result = await agent.query({ closed: true, kind: "button" })
  expect(result).toMatchObject([
    { label: "Kept control", offPage: true, section: "Kept" },
    { label: "Unmounted control", offPage: true, section: "Unmounted" },
  ])
  expect(await agent.query({ closed: true, kind: "button" })).toEqual(result)
  expect(root.querySelector("input")).not.toBe(field)
  expect(agent.snapshot()).toMatchObject([{ component: "tabs" }, { label: "Unsaved", value: "Initial" }, { component: "closed" }])
  expect(change.mock.results.map(call => call.value)).toEqual([
    ["kept", "Kept"], ["first", "First"], ["unmounted", "Unmounted"], ["first", "First"],
    ["kept", "Kept"], ["first", "First"], ["unmounted", "Unmounted"], ["first", "First"],
  ])
})

test("includes only the first eight labels per visited place in a miss outline", async () => {
  mount(<Accordion.Root>
    <Section name="Empty" />
    <Section name="Full">{Array.from({ length: 10 }, (_, index) => <button key={index}>Choice {index + 1}</button>)}</Section>
  </Accordion.Root>)
  const result = await createAgent().act({ steps: [{ ref: "Missing", action: "press" }] })
  expect(result.error?.message).toContain(
    "Behind what is closed: Full: Choice 1, Choice 2, Choice 3, Choice 4, Choice 5, Choice 6, Choice 7, Choice 8 and 2 more.",
  )
})

function manyPlaces() {
  const names = Array.from({ length: 25 }, (_, index) => `Place ${index + 1}`)
  mount(<Accordion.Root>
    {names.map(name => <Section key={name} name={name}><button>Action in {name}</button></Section>)}
  </Accordion.Root>)
  return names
}

test("probes only 24 places even when an approval is refused", async () => {
  const names = manyPlaces()
  const allow = vi.fn<Allow>(step => step.args[0] === names.at(-1))
  const result = await createAgent({ allow }).act({ steps: [{ ref: "Action in Place 25", action: "press" }] })
  expect(result.error?.message).toContain('No component "Action in Place 25"')
  expect(allow.mock.calls.map(([step]) => step.args[0])).toEqual(names.slice(0, 24))
})

test("a closed query probes the same 24 places and no more", async () => {
  const names = manyPlaces()
  const allow = vi.fn<Allow>(() => false)
  await createAgent({ allow }).query({ closed: true })
  expect(allow.mock.calls.map(([step]) => step.args[0])).toEqual(names.slice(0, 24))
})

test.each(["refused", "target disappeared", "allowed"] as const)("rechecks a nested route when it is re-entered (%s)", async mode => {
  let visits = 0
  const pressed = vi.fn()
  const root = mount(<Tabs.Root defaultValue="a" onValueChange={value => {
    if (value === "b") visits++
  }}>
    <Tabs.List><Tabs.Tab value="a">First</Tabs.Tab><Tabs.Tab value="b">Second</Tabs.Tab></Tabs.List>
    <Tabs.Panel value="a">Original</Tabs.Panel>
    <Tabs.Panel value="b"><Accordion.Root onValueChange={value => {
      if (value.includes("Nested") && visits === 2 && mode === "target disappeared") {
        requestAnimationFrame(() => get(root, "[data-target]").setAttribute("data-agent-hidden", ""))
      }
    }}><Section name="Nested">
      <button data-target="" onClick={pressed}>Target</button>
    </Section></Accordion.Root></Tabs.Panel>
  </Tabs.Root>)
  const allow = vi.fn<Allow>(step => {
    return visits !== 2 || step.args[0] !== "Nested" || mode !== "refused"
  })
  const agent = createAgent({ allow })
  const result = await agent.act({ steps: [{ ref: "Target", action: "press" }] })
  expect(allow.mock.calls.map(([step]) => step.args)).toEqual([
    ["Second"], ["Nested"], ["Second"], ["Nested"], ...(mode === "allowed" ? [[]] : []),
  ])
  expect(result.ok).toBe(mode === "allowed")
  expect(pressed).toHaveBeenCalledTimes(mode === "allowed" ? 1 : 0)
  expect(get(root, "[aria-selected=true]").textContent).toBe(mode === "allowed" ? "Second" : "First")
  if (mode !== "allowed") expect(result.error?.message).toContain("Second > Nested: Target")
})

test("restores the current probe and stops before another place when the act is aborted", async () => {
  const changes = vi.fn()
  const controller = new AbortController()
  mount(<Accordion.Root onValueChange={value => {
    changes(value)
    if (value.includes("First")) controller.abort()
  }}>
    <Section name="First"><button>Unrelated</button></Section>
    <Section name="Second"><button>Target</button></Section>
  </Accordion.Root>)
  const allow = vi.fn<Allow>(() => true)
  const agent = createAgent({ allow })
  const result = await agent.act({ steps: [{ ref: "Target", action: "press" }] }, { signal: controller.signal })
  expect(result.error).toEqual({ step: 0, message: "press on Target was cancelled." })
  expect(changes.mock.calls.map(([value]) => value)).toEqual([["First"], []])
  expect(allow.mock.calls.map(([step]) => step.args)).toEqual([["First"]])
  expect(agent.snapshot()).toMatchObject([{ component: "accordion", value: [] }, { component: "closed" }])
})

test("keeps a tab selected by the person during approval without dispatching an inverse", async () => {
  const change = vi.fn(currentAgentStep)
  const root = threeTabs(change)
  const allow = vi.fn<Allow>(() => {
    get(root, "[role=tab]:nth-child(2)").click()
    return true
  })
  const agent = createAgent({ allow })
  expect(await agent.query({ closed: true, text: "Found" })).toMatchObject([{ label: "Found", actions: ["press"] }])
  expect(change.mock.results.map(call => call.value)).toEqual([undefined])
  expect(allow).toHaveBeenCalledTimes(1)
  expect(get(root, "[aria-selected=true]").textContent).toBe("Second")
})

test("keeps the first selected tab when there is no previous tab to restore", async () => {
  const root = html(`
    <div role="tablist"><button role="tab" aria-selected="false" aria-controls="only-panel">Only</button></div>
    <div role="tabpanel" id="only-panel" hidden><button>Found</button></div>
  `)
  const tab = get(root, "[role=tab]")
  const clicks = vi.fn(() => {
    tab.setAttribute("aria-selected", "true")
    get(root, "[role=tabpanel]").hidden = false
  })
  tab.onclick = clicks
  expect(await createAgent().query({ closed: true, text: "Found" })).toMatchObject([{ label: "Found", actions: ["press"] }])
  expect(clicks).toHaveBeenCalledTimes(1)
  expect(tab.getAttribute("aria-selected")).toBe("true")
})

test("restores the outer panel when approval for a nested probe rejects", async () => {
  const changes = vi.fn()
  const root = mount(<Tabs.Root defaultValue="a" onValueChange={changes}>
    <Tabs.List><Tabs.Tab value="a">First</Tabs.Tab><Tabs.Tab value="b">Second</Tabs.Tab></Tabs.List>
    <Tabs.Panel value="a"><button>Original action</button></Tabs.Panel>
    <Tabs.Panel value="b"><Accordion.Root><Section name="Nested"><button>Target</button></Section></Accordion.Root></Tabs.Panel>
  </Tabs.Root>)
  const allow = vi.fn<Allow>(async step => {
    if (step.args[0] === "Nested") throw new Error("Cannot decide")
    return true
  })
  expect(await createAgent({ allow }).query({ closed: true })).toEqual({ error: "Cannot decide What is closed wasn't read." })
  expect(changes.mock.calls.map(([value]) => value)).toEqual(["b", "a"])
  expect(get(root, "[aria-selected=true]").textContent).toBe("First")
})

test("captures revealed controls when the selected tab's linked panel stays hidden", async () => {
  const root = html(`
    <div role="tablist">
      <button role="tab" aria-selected="true" aria-controls="original-panel">Original</button>
      <button role="tab" aria-selected="false" aria-controls="unready-panel">Unready</button>
    </div>
    <div role="tabpanel" id="original-panel"><button>Original action</button></div>
    <div id="unready-panel" role="tabpanel" hidden></div>
    <button id="revealed" hidden>Unready action</button>
  `)
  const [original, unready] = root.querySelectorAll<HTMLButtonElement>("[role=tab]")
  const changes = vi.fn((tab: HTMLElement) => {
    original.setAttribute("aria-selected", String(tab === original))
    unready.setAttribute("aria-selected", String(tab === unready))
    get(root, "#original-panel").hidden = tab !== original
    get(root, "#revealed").hidden = tab !== unready
  })
  original.onclick = () => changes(original)
  unready.onclick = () => changes(unready)
  const result = await createAgent().query({ closed: true, kind: "button" })
  expect(result).toMatchObject([
    { label: "Original action", actions: ["press"] },
    { label: "Unready action", offPage: true, actions: [] },
  ])
  expect(changes.mock.calls.map(([tab]) => tab)).toEqual([unready, original])
})

test.each(["query", "missed step"] as const)("bounds frame waits for panel-less tabs during a %s", async mode => {
  const changes = vi.fn()
  function Switcher({ lazy }: { lazy: boolean }) {
    const [revealed, setRevealed] = useState(false)
    return <Tabs.Root defaultValue="first" onValueChange={value => {
      changes(value)
      if (value === "second") setRevealed(true)
    }}>
      <Tabs.List><Tabs.Tab value="first">First</Tabs.Tab><Tabs.Tab value="second">Second</Tabs.Tab></Tabs.List>
      {lazy && <Tabs.Panel value="first">Original content</Tabs.Panel>}
      {lazy && revealed && <Tabs.Panel value="second"><button>Lazy action</button></Tabs.Panel>}
    </Tabs.Root>
  }
  const root = mount(<>{Array.from({ length: 10 }, (_, i) => <Switcher key={i} lazy={i === 9} />)}</>)
  const frames = vi.spyOn(window, "requestAnimationFrame")
  try {
    const agent = createAgent()
    if (mode === "query") {
      expect(await agent.query({ closed: true, kind: "button" })).toMatchObject([{ label: "Lazy action", offPage: true }])
    } else {
      const result = await agent.act({ steps: [{ ref: "Missing action", action: "press" }] })
      expect(result.error?.message).toContain("Second: Lazy action")
    }
    expect(changes.mock.calls.map(([value]) => value)).toEqual(Array.from({ length: 10 }, () => ["second", "first"]).flat())
    expect(root.querySelectorAll('[aria-selected="true"]').length).toBe(10)
    expect(frames.mock.calls.length).toBeLessThan(200)
  } finally {
    frames.mockRestore()
  }
}, 30000)

test("reports the full paths and a leaf-label example when nested routes match", async () => {
  const root = mount(<Tabs.Root defaultValue="general">
    <Tabs.List>
      <Tabs.Tab value="general">General</Tabs.Tab><Tabs.Tab value="billing">Billing</Tabs.Tab><Tabs.Tab value="delivery">Delivery</Tabs.Tab>
    </Tabs.List>
    <Tabs.Panel value="general">Original</Tabs.Panel>
    <Tabs.Panel value="billing"><Accordion.Root><Section name="Invoices"><button>Save</button></Section></Accordion.Root></Tabs.Panel>
    <Tabs.Panel value="delivery"><Accordion.Root><Section name="Address"><button>Save</button></Section></Accordion.Root></Tabs.Panel>
  </Tabs.Root>)
  const result = await createAgent().act({ steps: [{ ref: "Save", action: "press" }] })
  expect(result.error).toEqual({
    step: 0,
    message: '"Save" is in 2 closed sections: Billing > Invoices, Delivery > Address. Put the one you mean first, like "Invoices > Save".',
  })
  expect(get(root, "[aria-selected=true]").textContent).toBe("General")
})
