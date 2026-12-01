import { Accordion } from "@base-ui/react/accordion"
import { Tabs } from "@base-ui/react/tabs"
import type { Allow } from "../src"
import { get, mount } from "./fixtures/dom"
import { expect, test, vi } from "vitest"
import { createAgent } from "../src"
import { benchmark } from "./fixtures/benchmark"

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

test("restores a tab whose selected panel never becomes ready", async () => {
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
      setTimeout(() => get(root, 'button[data-index="0"]').click(), 10)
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
