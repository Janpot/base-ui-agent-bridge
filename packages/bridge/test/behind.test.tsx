import { Accordion } from "@base-ui/react/accordion"
import { AlertDialog } from "@base-ui/react/alert-dialog"
import { Collapsible } from "@base-ui/react/collapsible"
import { Dialog } from "@base-ui/react/dialog"
import { Menu } from "@base-ui/react/menu"
import { Popover } from "@base-ui/react/popover"
import { Switch } from "@base-ui/react/switch"
import { Tabs } from "@base-ui/react/tabs"
import { useState } from "react"
import type { Allow } from "../src"
import { get, html, mount } from "./fixtures/dom"
import { expect, test, vi } from "vitest"
import { createAgent, currentAgentStep } from "../src"
import { benchmark } from "./fixtures/benchmark"
import { Section } from "./fixtures/behind"
import { Country } from "./fixtures/popups"

vi.mock("react-dom/client", { spy: true })

function installers(label: string, item = "Homebrew", secret = false) {
  return <Tabs.Root defaultValue="intro">
    <Tabs.List aria-label={label} data-agent-secret={secret ? "" : undefined}>
      <Tabs.Tab value="intro">Intro</Tabs.Tab><Tabs.Tab value="target">{item}</Tabs.Tab>
    </Tabs.List>
    <Tabs.Panel value="intro">Getting started</Tabs.Panel><Tabs.Panel value="target">Instructions</Tabs.Panel>
  </Tabs.Root>
}

test.each(["open tab", "closed tab", "closed accordion"] as const)("resolves an item within an explicitly named %s", async place => {
  mount(<>
    {place === "closed accordion" ? <Accordion.Root aria-label="Platforms">
      <Accordion.Item value="terminal"><Accordion.Header><Accordion.Trigger>Terminal</Accordion.Trigger></Accordion.Header>
        <Accordion.Panel>{installers("Install methods")}</Accordion.Panel>
      </Accordion.Item>
    </Accordion.Root> : <Tabs.Root defaultValue={place === "open tab" ? "terminal" : "web"}>
      <Tabs.List aria-label="Platforms"><Tabs.Tab value="web">Web</Tabs.Tab><Tabs.Tab value="terminal">Terminal</Tabs.Tab></Tabs.List>
      <Tabs.Panel value="web">{installers("Other methods")}</Tabs.Panel>
      <Tabs.Panel value="terminal">{installers("Install methods")}</Tabs.Panel>
    </Tabs.Root>}
  </>)
  const allow = vi.fn(() => true)
  const agent = createAgent({ allow })
  expect((await agent.act({ steps: [{ ref: "Terminal", action: "setValue", args: ["Homebrew"] }] })).steps[0]?.changes)
    .toContainEqual({ component: "tabs", label: "Install methods", key: "value", value: "Homebrew" })
  const nested = agent.snapshot().find(entry => entry.label === "Install methods")!
  expect(allow).toHaveBeenLastCalledWith({
    ref: nested.ref, component: "tabs", label: "Install methods", action: "setValue", args: ["Homebrew"],
  }, expect.anything())
  expect(agent.snapshot()[0].value).toEqual(place === "closed accordion" ? ["Terminal"] : "Terminal")
})

test("a named place with two matching components names both and restores the previous tab", async () => {
  mount(<Tabs.Root defaultValue="web">
    <Tabs.List aria-label="Platforms"><Tabs.Tab value="web">Web</Tabs.Tab><Tabs.Tab value="terminal">Terminal</Tabs.Tab></Tabs.List>
    <Tabs.Panel value="web">Web instructions</Tabs.Panel>
    <Tabs.Panel value="terminal">{installers("Install")}{installers("Update")}</Tabs.Panel>
  </Tabs.Root>)
  const allow = vi.fn<Allow>(() => true)
  const agent = createAgent({ allow })
  const result = await agent.act({ steps: [{ ref: "Terminal", action: "setValue", args: ["Homebrew"] }] })
  expect(result.error?.message).toContain('"Homebrew" names 2 components: c2 Terminal > Install, c3 Terminal > Update.')
  expect(agent.snapshot()[0].value).toBe("Web")
  expect(allow.mock.calls.map(([step]) => step)).toMatchObject([
    { label: "Platforms", args: ["Terminal"] },
    { label: "Install", args: ["Homebrew"] },
    { label: "Update", args: ["Homebrew"] },
  ])
})

test.each(["missing", "ambiguous in one component", "denied", "disabled"] as const)(
  "keeps the previous tab when a named place lookup is %s", async reason => {
    mount(<Tabs.Root defaultValue="web">
      <Tabs.List aria-label="Platforms">
        <Tabs.Tab value="web">Web</Tabs.Tab><Tabs.Tab value="terminal" disabled={reason === "disabled"}>Terminal</Tabs.Tab>
      </Tabs.List>
      <Tabs.Panel value="web">Web instructions</Tabs.Panel>
      <Tabs.Panel value="terminal">
        {reason === "ambiguous in one component" ? <select aria-label="Install">
          <option value="mac">Homebrew for Mac</option><option value="linux">Homebrew for Linux</option>
        </select> : installers("Install", reason === "missing" ? "Package manager" : "Homebrew")}
      </Tabs.Panel>
    </Tabs.Root>)
    const allow = vi.fn(() => reason !== "denied")
    const agent = createAgent({ allow })
    const result = await agent.act({ steps: [{ ref: "Terminal", action: "setValue", args: ["Homebrew"] }] })
    expect(result.error?.message).toContain(reason === "ambiguous in one component"
      ? "Homebrew for Mac, Homebrew for Linux" : 'No item "Homebrew" in Platforms')
    expect(agent.snapshot()[0].value).toBe("Web")
    expect(allow).toHaveBeenCalledTimes(reason === "disabled" ? 0 : reason === "missing" ? 2 : 1)
  },
)

test("restores both searched tabs when the named place label identifies two items", async () => {
  mount(<Tabs.Root defaultValue="web">
    <Tabs.List aria-label="Platforms">
      <Tabs.Tab value="web">Web</Tabs.Tab><Tabs.Tab value="mac">Terminal</Tabs.Tab><Tabs.Tab value="linux">Términal</Tabs.Tab>
    </Tabs.List>
    <Tabs.Panel value="web">Web instructions</Tabs.Panel>
    <Tabs.Panel value="mac">{installers("Install for Mac")}</Tabs.Panel>
    <Tabs.Panel value="linux">{installers("Install for Linux")}</Tabs.Panel>
  </Tabs.Root>)
  const allow = vi.fn<Allow>(() => true)
  const agent = createAgent({ allow })
  const result = await agent.act({ steps: [{ ref: "Terminal", action: "setValue", args: ["Homebrew"] }] })
  expect(result.error?.message).toContain('"Terminal" names 2 items in Platforms (c1): Terminal, Términal.')
  expect(agent.snapshot()[0].value).toBe("Web")
  expect(allow.mock.calls.map(([step]) => step)).toMatchObject([
    { label: "Platforms", args: ["Terminal"] },
    { label: "Install for Mac", args: ["Homebrew"] },
    { label: "Platforms", args: ["Términal"] },
    { label: "Install for Linux", args: ["Homebrew"] },
  ])
})

test("a named tab with no panel leaves the original item error", async () => {
  mount(<Tabs.Root defaultValue="terminal">
    <Tabs.List aria-label="Platforms"><Tabs.Tab value="terminal">Terminal</Tabs.Tab></Tabs.List>
  </Tabs.Root>)
  const result = await createAgent().act({ steps: [{ ref: "Terminal", action: "setValue", args: ["Homebrew"] }] })
  expect(result.error?.message).toContain('No item "Homebrew" in Platforms')
})

test("a scoped popup can be found inside a closed tab", async () => {
  const clicked = vi.fn()
  mount(<Tabs.Root defaultValue="web">
    <Tabs.List aria-label="Platforms"><Tabs.Tab value="web">Web</Tabs.Tab><Tabs.Tab value="terminal">Terminal</Tabs.Tab></Tabs.List>
    <Tabs.Panel value="web">Web instructions</Tabs.Panel>
    <Tabs.Panel value="terminal"><Menu.Root>
      <Menu.Trigger>Options</Menu.Trigger>
      <Menu.Portal><Menu.Positioner><Menu.Popup><Menu.Item onClick={clicked}>Install</Menu.Item></Menu.Popup></Menu.Positioner></Menu.Portal>
    </Menu.Root></Tabs.Panel>
  </Tabs.Root>)
  const agent = createAgent()
  const result = await agent.act({ steps: [{ ref: "Options > Install", action: "press" }] })
  expect(result.error).toBeUndefined()
  expect(clicked).toHaveBeenCalledTimes(1)
  expect(agent.snapshot()[0].value).toBe("Terminal")
})

test("a named place ignores secret nested items and an outer item keeps precedence", async () => {
  mount(<Tabs.Root defaultValue="terminal">
    <Tabs.List aria-label="Platforms"><Tabs.Tab value="terminal">Terminal</Tabs.Tab><Tabs.Tab value="direct">Direct</Tabs.Tab></Tabs.List>
    <Tabs.Panel value="terminal">
      {installers("Install", "Direct")}{installers("Private methods", "CANARY-ITEM", true)}
    </Tabs.Panel>
    <Tabs.Panel value="direct">Direct instructions</Tabs.Panel>
  </Tabs.Root>)
  const allow = vi.fn(() => true)
  const agent = createAgent({ allow })
  const install = (item: string) => agent.act({ steps: [{ ref: "Terminal", action: "setValue", args: [item] }] })
  const miss = await install("CANARY")
  expect(miss.error?.message).toContain('No item "CANARY" in Platforms')
  expect(JSON.stringify(miss)).not.toContain("CANARY-ITEM")
  expect(allow.mock.calls).toEqual([
    [expect.objectContaining({ label: "Platforms", args: ["Direct"] }), expect.anything()],
    [expect.objectContaining({ label: "Install", args: ["Direct"] }), expect.anything()],
  ])
  expect(agent.snapshot()[0].value).toBe("Terminal")
  expect((await install("Direct")).ok).toBe(true)
  expect(agent.snapshot()[0].value).toBe("Direct")
  expect(allow).toHaveBeenCalledWith(expect.objectContaining({ label: "Platforms", args: ["Direct"] }), expect.anything())
})

test("a secret outer item does not resolve a named place", async () => {
  mount(<Tabs.Root defaultValue="web">
    <Tabs.List aria-label="Platforms" data-agent-secret=""><Tabs.Tab value="web">Web</Tabs.Tab><Tabs.Tab value="terminal">CANARY-ITEM</Tabs.Tab></Tabs.List>
    <Tabs.Panel value="web">Web instructions</Tabs.Panel><Tabs.Panel value="terminal">{installers("Install")}</Tabs.Panel>
  </Tabs.Root>)
  const allow = vi.fn(() => true)
  const agent = createAgent({ allow })
  const result = await agent.act({ steps: [{ ref: "CANARY", action: "setValue", args: ["Homebrew"] }] })
  expect(result.ok).toBe(false)
  expect(JSON.stringify(result)).not.toContain("CANARY-ITEM")
  expect(allow).not.toHaveBeenCalled()
})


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
      requestAnimationFrame(() => {
        get(root, 'button[data-index="0"]').click()
      })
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

test("keeps an edited uncontrolled field mounted during a miss and a closed query", async () => {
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
  const miss = await agent.act({ steps: [{ ref: "Kept control", action: "press" }] })
  expect(miss.error?.message).toContain("Not searched: Kept, because First has unsaved input")
  expect(await agent.query({ closed: true, kind: "button" })).toMatchObject([
    { ref: "closed", component: "closed", closed: ["Kept", "Unmounted"],
      note: expect.stringContaining("First has unsaved input"), actions: [] },
  ])
  expect(root.querySelector("input")).toBe(field)
  expect(field.value).toBe("Edited")
  expect(change).not.toHaveBeenCalled()

  field.value = field.defaultValue
  const result = await agent.query({ closed: true, kind: "button" })
  expect(result).toMatchObject([
    { label: "Kept control", offPage: true, section: "Kept" },
    { label: "Unmounted control", offPage: true, section: "Unmounted" },
  ])
  expect(await agent.query({ closed: true, kind: "button" })).toEqual(result)
  expect(root.querySelector("input")).not.toBe(field)
  expect(change.mock.results.map(call => call.value)).toEqual([
    ["kept", "Kept"], ["first", "First"], ["unmounted", "Unmounted"], ["first", "First"],
    ["kept", "Kept"], ["first", "First"], ["unmounted", "Unmounted"], ["first", "First"],
  ])
})

test.each([
  ["Popover", "Open Notifications", "Notifications", "dialog",
    <Popover.Root><Popover.Trigger>Open Notifications</Popover.Trigger><Popover.Portal><Popover.Positioner>
      <Popover.Popup><Popover.Title>Notifications</Popover.Title></Popover.Popup>
    </Popover.Positioner></Popover.Portal></Popover.Root>],
  ["non-modal Dialog", "Open Dialog", "Details", "dialog",
    <Dialog.Root modal={false}><Dialog.Trigger>Open Dialog</Dialog.Trigger><Dialog.Portal>
      <Dialog.Popup><Dialog.Title>Details</Dialog.Title></Dialog.Popup>
    </Dialog.Portal></Dialog.Root>],
  ["AlertDialog", "Open Alert", "Warning", "alert-dialog",
    <AlertDialog.Root><AlertDialog.Trigger>Open Alert</AlertDialog.Trigger><AlertDialog.Portal>
      <AlertDialog.Popup><AlertDialog.Title>Warning</AlertDialog.Title></AlertDialog.Popup>
    </AlertDialog.Portal></AlertDialog.Root>],
  ["Menu", "Actions", "Actions", "menu",
    <Menu.Root modal={false}><Menu.Trigger>Actions</Menu.Trigger><Menu.Portal><Menu.Positioner>
      <Menu.Popup><Menu.Item>Archive</Menu.Item></Menu.Popup>
    </Menu.Positioner></Menu.Portal></Menu.Root>],
  ["Select", "Country", "Country", "select", Country({ modal: false })],
] as const)("skips outside tabs while %s is open", async (_kind, trigger, label, component, popup) => {
  const clicked = vi.fn()
  mount(<>
    <Tabs.Root defaultValue="general">
      <Tabs.List><Tabs.Tab value="general" onClick={clicked}>General</Tabs.Tab>
        <Tabs.Tab value="billing" onClick={clicked}>Billing</Tabs.Tab></Tabs.List>
      <Tabs.Panel value="general">Start</Tabs.Panel>
      <Tabs.Panel value="billing"><button>Outside target</button></Tabs.Panel>
    </Tabs.Root>
    {popup}
  </>)
  const agent = createAgent()
  const open = { component, label, open: true }
  const note = `Not searched while ${label} is open: Billing.`
  const result = await agent.act({ steps: [
    { ref: trigger, action: "setOpen", args: [true] },
    { ref: "Outside target", action: "press" },
  ] })
  expect(result.steps).toHaveLength(1)
  expect(result.error?.message).toContain(note)
  expect(agent.snapshot()).toContainEqual(expect.objectContaining(open))
  expect(await agent.query({ closed: true, text: "Outside target" })).toMatchObject([
    { ref: "closed", component: "closed", closed: ["Billing"], note, actions: [] },
  ])
  expect(agent.snapshot()).toContainEqual(expect.objectContaining(open))
  expect(clicked).not.toHaveBeenCalled()
})

test.each(["ARIA banner", "native modeless dialog"])("looks behind tabs with an open %s", async kind => {
  const popupStyle = { position: "fixed", inset: "auto 0 0", margin: 0 } as const
  const root = mount(<>
    <Tabs.Root defaultValue="general">
      <Tabs.List><Tabs.Tab value="general">General</Tabs.Tab><Tabs.Tab value="billing">Billing</Tabs.Tab></Tabs.List>
      <Tabs.Panel value="general">Start</Tabs.Panel>
      <Tabs.Panel value="billing"><input aria-label="Card holder" /></Tabs.Panel>
    </Tabs.Root>
    {kind === "ARIA banner"
      ? <div role="dialog" aria-label="Cookie preferences" style={popupStyle}><button>Accept</button></div>
      : <dialog aria-label="Cookie preferences" style={popupStyle}><button>Accept</button></dialog>}
  </>)
  root.querySelector("dialog")?.show()
  const agent = createAgent()
  const open = expect.objectContaining({ component: "dialog", label: "Cookie preferences", open: true })
  expect(agent.snapshot()).toContainEqual(open)
  expect(await agent.query({ closed: true, text: "Card holder" })).toMatchObject([
    { label: "Card holder", offPage: true, section: "Billing" },
  ])
  expect(agent.snapshot()).toContainEqual(open)
  expect((await agent.act({ steps: [{ ref: "Card holder", action: "setValue", args: ["Ada"] }] })).ok).toBe(true)
  expect(root.querySelector("input")?.value).toBe("Ada")
  expect(agent.snapshot()).toContainEqual(open)
})

test.each(["menu", "listbox"])("skips outside tabs while an inline %s is open", async role => {
  const triggerRole = role === "listbox" ? 'role="combobox"' : ""
  const root = html(`
    <button ${triggerRole} aria-haspopup="${role}" aria-controls="choices" aria-expanded="true">Choices</button>
    <div role="${role}" id="choices"><div>Choice</div></div>
    <div role="tablist"><button role="tab" aria-selected="true">General</button>
      <button role="tab" aria-selected="false">Billing</button></div>
  `)
  const clicked = vi.fn()
  get(root, '[role="tab"][aria-selected="false"]').onclick = clicked
  expect(await createAgent().query({ closed: true, text: "Invoice" })).toMatchObject([
    { closed: ["Billing"], note: "Not searched while Choices is open: Billing." },
  ])
  expect(clicked).not.toHaveBeenCalled()
})

test("walks tabs inside the frontmost popup and skips tabs inside another open popup", async () => {
  const rearTab = vi.fn()
  const frontTab = vi.fn()
  const popupStyle = { position: "fixed", left: 80, top: 80, width: 360, height: 220 } as const
  mount(<>
    <Dialog.Root open modal={false}>
      <Dialog.Portal><Dialog.Popup style={{ ...popupStyle, zIndex: 2 }}>
        <Dialog.Title>Front</Dialog.Title>
        <Tabs.Root defaultValue="start">
          <Tabs.List><Tabs.Tab value="start">Start</Tabs.Tab><Tabs.Tab value="inside" onClick={frontTab}>Inside</Tabs.Tab></Tabs.List>
          <Tabs.Panel value="start">Start</Tabs.Panel>
          <Tabs.Panel value="inside"><input aria-label="Inside target" /></Tabs.Panel>
        </Tabs.Root>
      </Dialog.Popup></Dialog.Portal>
    </Dialog.Root>
    <Dialog.Root open modal={false}>
      <Dialog.Portal><Dialog.Popup initialFocus={false} style={{ ...popupStyle, zIndex: 1 }}>
        <Dialog.Title>Rear</Dialog.Title>
        <Tabs.Root defaultValue="start">
          <Tabs.List><Tabs.Tab value="start">Start</Tabs.Tab><Tabs.Tab value="rear" onClick={rearTab}>Rear tab</Tabs.Tab></Tabs.List>
          <Tabs.Panel value="rear"><input aria-label="Rear target" /></Tabs.Panel>
        </Tabs.Root>
      </Dialog.Popup></Dialog.Portal>
    </Dialog.Root>
  </>)
  const agent = createAgent()
  expect(await agent.query({ closed: true, kind: "input" })).toMatchObject([
    { label: "Inside target", offPage: true, section: "Inside" },
    { closed: ["Rear tab"], note: "Not searched while Front is open: Rear tab." },
  ])
  expect((await agent.act({ steps: [{ ref: "Inside target", action: "setValue", args: ["Found"] }] })).ok).toBe(true)
  expect(frontTab).toHaveBeenCalledTimes(3)
  expect(rearTab).not.toHaveBeenCalled()
})

test("keeps all skipped place names in the trailer and limits the note without naming a private popup", async () => {
  const places = ["Billing", "Notifications", "Danger"].map(name => name.padEnd(80, "x"))
  mount(<>
    <Tabs.Root defaultValue="general">
      <Tabs.List><Tabs.Tab value="general">General</Tabs.Tab>
        {places.map(place => <Tabs.Tab key={place} value={place}>{place}</Tabs.Tab>)}
      </Tabs.List>
    </Tabs.Root>
    <Popover.Root defaultOpen><Popover.Portal><Popover.Positioner>
      <Popover.Popup data-agent-secret=""><Popover.Title>Private popup label</Popover.Title></Popover.Popup>
    </Popover.Positioner></Popover.Portal></Popover.Root>
  </>)
  const result = await createAgent().query({ closed: true, kind: "button" })
  expect(result).toMatchObject([{ component: "closed", closed: places }])
  const note = Array.isArray(result) ? result.at(-1)?.note ?? "" : ""
  expect(note).toContain(`Not searched while dialog is open: ${places[0]}`)
  expect(note.length).toBeLessThan(200)
  expect(note).not.toContain("Private popup label")
})

test("walks away from an edited controlled text input whose default follows its value", async () => {
  function Screen() {
    const [value, setValue] = useState("Initial")
    return <Tabs.Root defaultValue="general">
      <Tabs.List><Tabs.Tab value="general">General</Tabs.Tab><Tabs.Tab value="billing">Billing</Tabs.Tab></Tabs.List>
      <Tabs.Panel value="general"><input aria-label="Project" value={value}
        onChange={event => setValue(event.target.value)} /></Tabs.Panel>
      <Tabs.Panel value="billing"><button>Invoice</button></Tabs.Panel>
    </Tabs.Root>
  }
  const root = mount(<Screen />)
  const agent = createAgent()
  expect((await agent.act({ steps: [{ ref: "Project", action: "setValue", args: ["Edited"] }] })).ok).toBe(true)
  const field = root.querySelector("input")!
  expect([field.value, field.defaultValue]).toEqual(["Edited", "Edited"])
  expect(await agent.query({ closed: true, text: "Invoice" })).toMatchObject([{ label: "Invoice", offPage: true }])
  expect(root.querySelector("input")?.value).toBe("Edited")
  expect((await agent.act({ steps: [{ ref: "Invoice", action: "press" }] })).ok).toBe(true)
})

test.each(["in the same call", "in a second call"])("finds General after toggling two notification switches %s", async mode => {
  await benchmark()
  const agent = createAgent()
  const switches = [
    { ref: "Email notifications > Deploy failures", action: "setChecked", args: [true] },
    { ref: "Email notifications > Weekly digest", action: "setChecked", args: [false] },
  ]
  const check = { ref: "Project name", action: "expect", args: ["Apollo"] }
  const separate = mode === "in a second call"
  if (separate) expect((await agent.act({ steps: switches })).ok).toBe(true)
  const result = await agent.act({ steps: separate ? [check] : [...switches, check] })
  expect(result).toMatchObject({ ok: true, steps: Array.from({ length: separate ? 1 : 3 }, (_, step) => ({ step })) })
  expect(JSON.stringify(result)).not.toContain("Not searched")
  expect(agent.snapshot()).toEqual(expect.arrayContaining([
    expect.objectContaining({ component: "tabs", value: "General" }),
    expect.objectContaining({ label: "Project name", value: "Apollo" }),
  ]))
})

test.each([
  ["implicit range", 'type="range" min="10" max="30" step="5"', "20", "25"],
  ["clamped range", 'type="range" min="10" max="30" step="5" value="44"', "30", "25"],
  ["rounded range", 'type="range" min="10" max="30" step="5" value="16"', "15", "25"],
  ["implicit color", 'type="color"', "#000000", "#ff0000"],
  ["number", 'type="number" value="bad"', "", "7"],
  ["date", 'type="date" value="2026-02-31"', "", "2026-03-01"],
  ["time", 'type="time" value="26:00"', "", "10:00"],
  ["datetime-local", 'type="datetime-local" value="2026-10-12 10:00"', "2026-10-12T10:00", "2026-10-12T11:00"],
  ["month", 'type="month" value="2026-13"', "", "2026-12"],
  ["week", 'type="week" value="2026-W99"', "", "2026-W01"],
  ["multiple email", 'type="email" multiple value=" one@example.com , two@example.com "', "one@example.com,two@example.com", "x@example.com"],
])("compares %s with its browser-normalized default", async (_kind, attrs, initial, edited) => {
  const root = mount(<Tabs.Root defaultValue="general">
    <Tabs.List><Tabs.Tab value="general">General</Tabs.Tab><Tabs.Tab value="billing">Billing</Tabs.Tab></Tabs.List>
    <Tabs.Panel value="general" keepMounted><div dangerouslySetInnerHTML={{ __html: `<input form="external-form" ${attrs}>` }} /></Tabs.Panel>
    <Tabs.Panel value="billing"><button>Invoice</button></Tabs.Panel>
  </Tabs.Root>)
  const field = root.querySelector("input")!
  const agent = createAgent()
  const query = { closed: true, text: "Invoice" }
  expect(field.value).toBe(initial)
  expect(await agent.query(query)).toMatchObject([{ label: "Invoice", offPage: true }])
  field.value = edited
  expect(await agent.query(query)).toMatchObject([
    { closed: ["Billing"], note: "Not searched: Billing, because General has unsaved input." },
  ])
  expect(field.value).toBe(edited)
})

test("compares a textarea with its browser-normalized line endings", async () => {
  const root = mount(<Tabs.Root defaultValue="general">
    <Tabs.List><Tabs.Tab value="general">General</Tabs.Tab><Tabs.Tab value="billing">Billing</Tabs.Tab></Tabs.List>
    <Tabs.Panel value="general" keepMounted><textarea /></Tabs.Panel>
    <Tabs.Panel value="billing"><button>Invoice</button></Tabs.Panel>
  </Tabs.Root>)
  const field = root.querySelector("textarea")!
  field.defaultValue = "First\r\nSecond\rThird"
  expect(field.value).toBe("First\nSecond\nThird")
  const agent = createAgent()
  const query = { closed: true, text: "Invoice" }
  expect(await agent.query(query)).toMatchObject([{ label: "Invoice", offPage: true }])
  field.value = "Edited"
  expect(await agent.query(query)).toMatchObject([
    { closed: ["Billing"], note: "Not searched: Billing, because General has unsaved input." },
  ])
})

test.each(["direct", "reverse"])("preserves a draft in a second %s-linked panel", async link => {
  const root = html(`
    <div role="tablist">
      <button id="general" role="tab" aria-selected="true" aria-controls="summary${link === "direct" ? " detail" : ""}">General</button>
      <button role="tab" aria-selected="false">Billing</button>
    </div>
    <div id="summary">General summary</div>
    <div id="detail"${link === "reverse" ? ' aria-labelledby="general"' : ""}><textarea>Original</textarea></div>
  `)
  const [general, billing] = root.querySelectorAll("button")
  const detail = get(root, "#detail")
  const draft = root.querySelector("textarea")!
  draft.value = "Edited"
  const clicked = vi.fn(() => {
    general.setAttribute("aria-selected", "false")
    billing.setAttribute("aria-selected", "true")
    detail.innerHTML = "<button>Invoice</button>"
  })
  billing.onclick = clicked
  general.onclick = () => {
    general.setAttribute("aria-selected", "true")
    billing.setAttribute("aria-selected", "false")
    detail.innerHTML = "<textarea>Original</textarea>"
  }
  expect(await createAgent().query({ closed: true, text: "Invoice" })).toMatchObject([
    { closed: ["Billing"], note: "Not searched: Billing, because General has unsaved input." },
  ])
  expect(clicked).not.toHaveBeenCalled()
  expect(draft.isConnected).toBe(true)
  expect(draft.value).toBe("Edited")
})

test.each(["implicit", "controlled"] as const)("walks away from an untouched native select with an %s default", async mode => {
  mount(<Tabs.Root defaultValue="general">
    <Tabs.List><Tabs.Tab value="general">General</Tabs.Tab><Tabs.Tab value="billing">Billing</Tabs.Tab></Tabs.List>
    <Tabs.Panel value="general"><select aria-label="Plan" {...(mode === "controlled" && { value: "pro", onChange() {} })}>
      <option value="free">Free</option><option value="pro">Pro</option></select></Tabs.Panel>
    <Tabs.Panel value="billing"><button>Invoice</button></Tabs.Panel>
  </Tabs.Root>)
  expect(await createAgent().query({ closed: true, text: "Invoice" })).toMatchObject([{ label: "Invoice", offPage: true }])
})

test.each(["tabs", "accordion", "scoped"] as const)("allows an explicit %s action to displace an edited panel", async mode => {
  const unrelated = vi.fn()
  const root = mount(mode === "accordion" ? <Accordion.Root aria-label="Settings" defaultValue={["General"]}>
    <Section name="General"><textarea aria-label="Draft" defaultValue="Initial" /></Section>
    <Section name="Billing"><button>Auto renew</button></Section>
  </Accordion.Root> : <Tabs.Root defaultValue="general">
    <Tabs.List aria-label="Settings"><Tabs.Tab value="general">General</Tabs.Tab>
      <Tabs.Tab value="other" onClick={unrelated}>Other</Tabs.Tab><Tabs.Tab value="billing">Billing</Tabs.Tab></Tabs.List>
    <Tabs.Panel value="general"><textarea aria-label="Draft" defaultValue="Initial" /></Tabs.Panel>
    <Tabs.Panel value="billing"><button>Auto renew</button></Tabs.Panel>
  </Tabs.Root>)
  root.querySelector("textarea")!.value = "Edited"
  const agent = createAgent()
  const step = mode === "scoped" ? { ref: "Billing > Auto renew", action: "press" } :
    { ref: "Settings", action: mode === "tabs" ? "setValue" : "open", args: ["Billing"] }
  expect((await agent.act({ steps: [step] })).ok).toBe(true)
  expect(root.querySelector("textarea")).toBeNull()
  expect(unrelated).not.toHaveBeenCalled()
})

test.each([
  { type: "checkbox", skipsBilling: false },
  { type: "radio", skipsBilling: false },
  { type: "select", skipsBilling: false },
  { type: "textarea", skipsBilling: true },
] as const)("skips Billing for an edited native $type only when it's text", async ({ type, skipsBilling }) => {
  const entered = vi.fn()
  const root = mount(<>
    <Accordion.Root defaultValue={["General"]}>
      <Section name="General">
        {type === "select" ? <select multiple defaultValue={["old"]}><option value="old">Old</option>
          <option value="new">New</option></select> : type === "textarea" ? <textarea defaultValue="Initial" /> :
          <input type={type} aria-label="Private draft" data-agent-secret="" />}
      </Section>
      <Section name="Billing" onClick={entered}><button>Invoice</button></Section>
    </Accordion.Root>
    <Accordion.Root><Section name="Extra"><button>Extra action</button></Section></Accordion.Root>
  </>)
  const field = root.querySelector("input,select,textarea")
  if (field instanceof HTMLSelectElement) field.options[1].selected = true
  else if (field instanceof HTMLTextAreaElement) field.value = "Edited"
  else if (field instanceof HTMLInputElement) field.checked = true
  const result = await createAgent().query({ closed: true, kind: "button" })
  expect(result).toMatchObject(skipsBilling ? [
    { label: "Extra action", offPage: true },
    { closed: ["Billing"], note: "Not searched: Billing, because General has unsaved input." },
  ] : [
    { label: "Extra action", offPage: true },
    { label: "Invoice", offPage: true },
  ])
  expect(JSON.stringify(result)).not.toContain("Private draft")
  expect(entered).toHaveBeenCalledTimes(skipsBilling ? 0 : 2)
  expect(field?.isConnected).toBe(skipsBilling)
})

test.each(["tabs", "accordion"] as const)("keeps a field edited during a %s probe when restoring would lose it", async kind => {
  const restore = vi.fn()
  const draft = (field: HTMLInputElement | null) => { if (field) field.value = "Edited on open" }
  const root = mount(kind === "tabs" ? <Tabs.Root defaultValue="a">
    <Tabs.List><Tabs.Tab value="a" onClick={restore}>General</Tabs.Tab><Tabs.Tab value="b">Billing</Tabs.Tab></Tabs.List>
    <Tabs.Panel value="a">Start</Tabs.Panel>
    <Tabs.Panel value="b"><input ref={draft} aria-label="Draft" defaultValue="Initial" /></Tabs.Panel>
  </Tabs.Root> : <Accordion.Root onValueChange={restore}>
    <Section name="Billing"><input ref={draft} aria-label="Draft" defaultValue="Initial" /></Section>
  </Accordion.Root>)
  const result = await createAgent().query({ closed: true, kind: "input" })
  expect(result).toMatchObject([{ label: "Draft", value: "Edited on open" },
    { component: "closed", note: expect.stringContaining("Billing has unsaved input") }])
  expect(root.querySelector("input")?.value).toBe("Edited on open")
  expect(restore).toHaveBeenCalledTimes(kind === "tabs" ? 0 : 1)
})

test("rechecks for edited input after awaiting permission for a probe", async () => {
  const change = vi.fn()
  const root = mount(<Tabs.Root defaultValue="a" onValueChange={change}>
    <Tabs.List><Tabs.Tab value="a">General</Tabs.Tab><Tabs.Tab value="b">Billing</Tabs.Tab></Tabs.List>
    <Tabs.Panel value="a"><input defaultValue="Initial" /></Tabs.Panel>
    <Tabs.Panel value="b"><button>Invoice</button></Tabs.Panel>
  </Tabs.Root>)
  const field = root.querySelector("input")!
  const allow = vi.fn(() => {
    field.value = "Edited during approval"
    return true
  })
  expect(await createAgent({ allow }).query({ closed: true, kind: "button" })).toMatchObject([
    { closed: ["Billing"], note: "Not searched: Billing, because General has unsaved input." },
  ])
  expect(allow).toHaveBeenCalledTimes(1)
  expect(change).not.toHaveBeenCalled()
  expect(field.isConnected).toBe(true)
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

test("includes a duplicate label in the miss outline when a section adds another control", async () => {
  mount(<>
    <label><Switch.Root /> Email</label>
    <Accordion.Root><Accordion.Item>
      <Accordion.Header><Accordion.Trigger>Marketing</Accordion.Trigger></Accordion.Header>
      <Accordion.Panel><label><Switch.Root /> Email</label></Accordion.Panel>
    </Accordion.Item></Accordion.Root>
  </>)
  const result = await createAgent().act({ steps: [{ ref: "Marketing emails", action: "setChecked", args: [true] }] })
  expect(result).toMatchObject({
    ok: false, error: { message: expect.stringContaining("Behind what is closed: Marketing: Email.") },
  })
})

test("omits already visible labels from a miss outline when opening sections remounts rows", async () => {
  function Catalog() {
    const [filter, setFilter] = useState("All")
    return <>
      <Accordion.Root<string> aria-label="Model filters" onValueChange={items => setFilter(items[0] ?? "All")}>
        <Section name="Prompt pricing" />
        <Section name="Series"><button>GPT</button></Section>
      </Accordion.Root>
      <ul key={filter}><li>{filter} model <button>Pin model</button></li></ul>
    </>
  }
  mount(<Catalog />)
  const agent = createAgent()
  const result = await agent.act({ steps: [{ ref: "Sort", action: "setValue", args: ["Lowest pricing"] }] })
  expect(result.error?.message).toBe(
    'No component "Sort" on the page. Its labels: Model filters, Pin model. Behind what is closed: Series: GPT.',
  )
  await expect(agent.query({ closed: true, kind: "button", text: "Pin model" })).resolves.toMatchObject([
    { label: "Pin model", row: "All model" },
    { label: "Pin model", row: "Prompt pricing model", offPage: true, section: "Prompt pricing" },
    { label: "Pin model", row: "Series model", offPage: true, section: "Series" },
  ])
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
  const selectors = vi.spyOn(document, "querySelectorAll")
  try {
    const result = await createAgent().query({ closed: true, kind: "button" })
    expect(result).toMatchObject([
      { label: "Original action", actions: ["press"] },
      { label: "Unready action", offPage: true, actions: [] },
    ])
    expect(changes.mock.calls.map(([tab]) => tab)).toEqual([unready, original])
    expect(selectors.mock.calls.filter(([selector]) => selector === "[role=tablist]").length).toBeLessThan(20)
  } finally {
    selectors.mockRestore()
  }
})

test("captures a control mounted in the second frame of a linked tab transition", async () => {
  function Example() {
    const [revealed, setRevealed] = useState(false)
    return <Tabs.Root defaultValue="home" onValueChange={value => {
      if (value === "settings") requestAnimationFrame(() => requestAnimationFrame(() => setRevealed(true)))
      else setRevealed(false)
    }}>
      <Tabs.List><Tabs.Tab value="home">Home</Tabs.Tab><Tabs.Tab value="settings">Settings</Tabs.Tab></Tabs.List>
      <Tabs.Panel value="home">Home panel</Tabs.Panel>
      <Tabs.Panel value="settings">{revealed && <input aria-label="Theme" />}</Tabs.Panel>
    </Tabs.Root>
  }
  const root = mount(<Example />)
  const result = await createAgent().query({ closed: true, kind: "input" })
  expect(result).toEqual(expect.arrayContaining([expect.objectContaining({ label: "Theme", offPage: true })]))
  expect(get(root, '[aria-selected="true"]').textContent).toBe("Home")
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
    expect(frames.mock.calls.length).toBeLessThan(80)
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


test("an exact field behind a partial accordion item wins", async () => {
  mount(<Accordion.Root aria-label="Settings">
    <Section name="Email settings"><input aria-label="Email" /></Section>
  </Accordion.Root>)
  const result = await createAgent().act({ steps: [{ ref: "Email", action: "setValue", args: ["test@example.com"] }] })
  expect(result.steps[0]?.changes).toContainEqual({ component: "input", label: "Email", key: "value", value: "test@example.com" })
})

test("an exact field behind another tab beats a nested whole-word argument", async () => {
  mount(<Tabs.Root defaultValue="terminal">
    <Tabs.List aria-label="Platforms"><Tabs.Tab value="terminal">Terminal</Tabs.Tab><Tabs.Tab value="other">Other</Tabs.Tab></Tabs.List>
    <Tabs.Panel value="terminal">{installers("Install", "Homebrew for Mac")}</Tabs.Panel>
    <Tabs.Panel value="other"><input aria-label="Terminal" /></Tabs.Panel>
  </Tabs.Root>)
  const result = await createAgent().act({ steps: [{ ref: "Terminal", action: "setValue", args: ["Homebrew"] }] })
  expect(result.steps[0]?.changes).toContainEqual({ component: "input", label: "Terminal", key: "value", value: "Homebrew" })
})

test("an exact field behind a tab beats a field named by its placeholder", async () => {
  const root = mount(<>
    <input placeholder="Email" />
    <Tabs.Root defaultValue="profile">
      <Tabs.List><Tabs.Tab value="profile">Profile</Tabs.Tab><Tabs.Tab value="notifications">Notifications</Tabs.Tab></Tabs.List>
      <Tabs.Panel value="profile">Profile panel</Tabs.Panel>
      <Tabs.Panel value="notifications"><input aria-label="Email" /></Tabs.Panel>
    </Tabs.Root>
  </>)
  const result = await createAgent().act({ steps: [{ ref: "Email", action: "setValue", args: ["work@example.com"] }] })
  expect(result.steps[0]?.changes).toContainEqual({ component: "input", label: "Email", key: "value", value: "work@example.com" })
  expect((get(root, "input[placeholder]") as HTMLInputElement).value).toBe("")
})

test("a closed tab supplies the scoped switch before a popup can match its item", async () => {
  const menuChanged = vi.fn()
  const menuOpened = vi.fn()
  mount(<>
    <Menu.Root onOpenChange={menuOpened}>
      <Menu.Trigger>Notifications</Menu.Trigger>
      <Menu.Portal><Menu.Positioner><Menu.Popup>
        <Menu.CheckboxItem onCheckedChange={menuChanged}>Email digest</Menu.CheckboxItem>
      </Menu.Popup></Menu.Positioner></Menu.Portal>
    </Menu.Root>
    <Tabs.Root defaultValue="profile">
      <Tabs.List><Tabs.Tab value="profile">Profile</Tabs.Tab><Tabs.Tab value="notifications">Notifications</Tabs.Tab></Tabs.List>
      <Tabs.Panel value="profile">Profile panel</Tabs.Panel>
      <Tabs.Panel value="notifications"><input type="checkbox" role="switch" aria-label="Email" /></Tabs.Panel>
    </Tabs.Root>
  </>)
  const result = await createAgent().act({ steps: [{ ref: "Notifications > Email", action: "setChecked", args: [true] }] })
  expect(result.steps[0]?.changes).toContainEqual({ component: "switch", label: "Email", key: "checked", value: true })
  expect(menuOpened).not.toHaveBeenCalled()
  expect(menuChanged).not.toHaveBeenCalled()
})

test("a named tab lookup reports that an edited panel blocked entry", async () => {
  const root = mount(<Tabs.Root defaultValue="web">
    <Tabs.List aria-label="Platforms"><Tabs.Tab value="web">Web</Tabs.Tab><Tabs.Tab value="terminal">Terminal</Tabs.Tab></Tabs.List>
    <Tabs.Panel value="web"><input aria-label="Draft" /></Tabs.Panel>
    <Tabs.Panel value="terminal">{installers("Install methods")}</Tabs.Panel>
  </Tabs.Root>)
  const draft = get(root, "input") as HTMLInputElement
  draft.value = "draft"
  const result = await createAgent().act({ steps: [{ ref: "Terminal", action: "setValue", args: ["Homebrew"] }] })
  expect(result.error?.message).toContain("Not searched: Terminal, because Web has unsaved input.")
  expect(get(root, "[aria-selected=true]").textContent).toBe("Web")
})


test("an exact field inside the named tab beats the nested item shortcut", async () => {
  mount(<Tabs.Root defaultValue="web">
    <Tabs.List aria-label="Platforms"><Tabs.Tab value="web">Web</Tabs.Tab><Tabs.Tab value="terminal">Terminal</Tabs.Tab></Tabs.List>
    <Tabs.Panel value="web">Web instructions</Tabs.Panel>
    <Tabs.Panel value="terminal"><input aria-label="Terminal" />{installers("Install", "Homebrew for Mac")}</Tabs.Panel>
  </Tabs.Root>)
  const result = await createAgent().act({ steps: [{ ref: "Terminal", action: "setValue", args: ["Homebrew"] }] })
  expect(result.steps[0]?.changes).toContainEqual({ component: "input", label: "Terminal", key: "value", value: "Homebrew" })
})


test("a scoped popup with an exact owner behind a tab beats a partial live owner", async () => {
  const exact = vi.fn()
  const partial = vi.fn()
  const menu = (label: string, clicked: () => void) => <Menu.Root modal={false}>
    <Menu.Trigger>{label}</Menu.Trigger>
    <Menu.Portal><Menu.Positioner><Menu.Popup><Menu.Item onClick={clicked}>Run</Menu.Item></Menu.Popup></Menu.Positioner></Menu.Portal>
  </Menu.Root>
  mount(<>
    {menu("Other options", partial)}
    <Tabs.Root defaultValue="web">
      <Tabs.List><Tabs.Tab value="web">Web</Tabs.Tab><Tabs.Tab value="terminal">Terminal</Tabs.Tab></Tabs.List>
      <Tabs.Panel value="web">Web instructions</Tabs.Panel>
      <Tabs.Panel value="terminal">{menu("Options", exact)}</Tabs.Panel>
    </Tabs.Root>
  </>)
  const result = await createAgent().act({ steps: [{ ref: "Options > Run", action: "press" }] })
  expect(result.error).toBeUndefined()
  expect(exact).toHaveBeenCalledOnce()
  expect(partial).not.toHaveBeenCalled()
})

test("an exact input in a closed section beats one inside a live popup owner", async () => {
  const root = mount(<>
    <dialog open aria-label="Notifications" style={{ position: "fixed", left: "auto", right: 0, top: 200 }}><input aria-label="Email" defaultValue="popup" /></dialog>
    <Tabs.Root defaultValue="web">
      <Tabs.List><Tabs.Tab value="web">Web</Tabs.Tab><Tabs.Tab value="notifications">Notifications</Tabs.Tab></Tabs.List>
      <Tabs.Panel value="web">Web instructions</Tabs.Panel>
      <Tabs.Panel value="notifications"><input aria-label="Email" defaultValue="panel" /></Tabs.Panel>
    </Tabs.Root>
  </>)
  const result = await createAgent().act({ steps: [{ ref: "Notifications > Email", action: "setValue", args: ["updated"] }] })
  expect(result.error).toBeUndefined()
  expect(root.querySelector<HTMLInputElement>("[role=tabpanel] input")?.value).toBe("updated")
  expect(root.querySelector<HTMLInputElement>("dialog input")?.value).toBe("popup")
})


test.each(["setValue", "press", "missing", "disabled", "denied"] as const)(
  "a whole-word named panel resolves the nested item for %s or restores the tab",
  async mode => {
    const update = vi.fn()
    mount(<Tabs.Root defaultValue="web">
      <Tabs.List aria-label="Platforms">
        <Tabs.Tab value="web">Web</Tabs.Tab><Tabs.Tab value="terminal" disabled={mode === "disabled"}>Terminal tools</Tabs.Tab>
      </Tabs.List>
      <Tabs.Panel value="web">Web instructions</Tabs.Panel>
      <Tabs.Panel value="terminal">
        {mode === "setValue" ? <Accordion.Root aria-label="Install methods" onValueChange={update}>
          <Section name="Homebrew">Instructions</Section>
        </Accordion.Root> : installers("Install methods", mode === "missing" ? "Package manager" : "Homebrew")}
      </Tabs.Panel>
    </Tabs.Root>)
    const agent = createAgent({ allow: () => mode !== "denied" })
    const result = await agent.act({ steps: [{ ref: "Terminal", action: mode === "press" ? "press" : "setValue", args: ["Homebrew"] }] })
    if (mode === "missing" || mode === "disabled" || mode === "denied") {
      expect(result.error?.message).toContain('No item "Homebrew"')
      expect(agent.snapshot()[0].value).toBe("Web")
    } else {
      expect(result.error).toBeUndefined()
      expect(result.steps[0]?.changes).toContainEqual({ component: mode === "setValue" ? "accordion" : "tabs",
        label: "Install methods", key: "value", value: mode === "setValue" ? ["Homebrew"] : "Homebrew" })
      expect(agent.snapshot()[0].value).toBe("Terminal tools")
      if (mode === "setValue") expect(update.mock.calls.map(([value]) => value)).toEqual([["Homebrew"], [], ["Homebrew"]])
    }
  },
)

test("a named tab lookup reports that an open menu blocked entry", async () => {
  mount(<>
    <Tabs.Root defaultValue="web">
      <Tabs.List aria-label="Platforms"><Tabs.Tab value="web">Web</Tabs.Tab><Tabs.Tab value="terminal">Terminal</Tabs.Tab></Tabs.List>
      <Tabs.Panel value="web">Web instructions</Tabs.Panel>
      <Tabs.Panel value="terminal">{installers("Install methods")}</Tabs.Panel>
    </Tabs.Root>
    <Menu.Root defaultOpen modal={false}>
      <Menu.Trigger>Options</Menu.Trigger>
      <Menu.Portal><Menu.Positioner><Menu.Popup><Menu.Item>Run</Menu.Item></Menu.Popup></Menu.Positioner></Menu.Portal>
    </Menu.Root>
  </>)
  const agent = createAgent()
  const result = await agent.act({ steps: [{ ref: "Terminal", action: "setValue", args: ["Homebrew"] }] })
  expect(result.error?.message).toContain("Not searched while Options is open: Terminal.")
  expect(agent.snapshot()[0].value).toBe("Web")
})


test("a whole-word item inside a closed route resolves its nested item after exact lookup", async () => {
  mount(<Tabs.Root defaultValue="general">
    <Tabs.List><Tabs.Tab value="general">General</Tabs.Tab><Tabs.Tab value="tools">Tools</Tabs.Tab></Tabs.List>
    <Tabs.Panel value="general">General panel</Tabs.Panel>
    <Tabs.Panel value="tools"><Accordion.Root aria-label="Platforms">
      <Section name="Terminal tools">{installers("Install methods")}</Section>
    </Accordion.Root></Tabs.Panel>
  </Tabs.Root>)
  const result = await createAgent().act({ steps: [{ ref: "Terminal", action: "setValue", args: ["Homebrew"] }] })
  expect(result.error).toBeUndefined()
  expect(result.steps[0]?.changes).toContainEqual({ component: "tabs", label: "Install methods", key: "value", value: "Homebrew" })
})
