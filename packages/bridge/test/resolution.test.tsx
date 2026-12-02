import { useState } from "react"
import type { MouseEvent } from "react"
import { expect, test, vi } from "vitest"
import { Menu } from "@base-ui/react/menu"
import { Accordion } from "@base-ui/react/accordion"
import { NavigationMenu } from "@base-ui/react/navigation-menu"
import { Tabs } from "@base-ui/react/tabs"
import { createAgent } from "../src"
import { frames, until } from "../src/dom"
import { find } from "../src/find"
import { Scanner } from "../src/scan"
import { benchmark } from "./fixtures/benchmark"
import { get, html, mount } from "./fixtures/dom"

vi.mock("react-dom/client", { spy: true })

test("does not retry a first-step target that arrives after initial settling", async () => {
  const root = html("<button>Existing</button>")
  const clicked = vi.fn()
  const arrived = (async () => {
    for (let pair = 0; pair < 8; pair++) await frames()
    const button = document.createElement("button")
    button.textContent = "Continue"
    button.onclick = clicked
    root.append(button)
  })()
  const result = await createAgent().act({ steps: [{ ref: "Continue", action: "press" }] })
  const presentAtReturn = root.querySelectorAll("button").length
  await arrived
  expect(result.error).toEqual({ step: 0, message: 'No component "Continue" on the page. Its labels: Existing.' })
  expect(result.steps).toEqual([])
  expect(presentAtReturn).toBe(1)
  expect(get(root, "button:last-child").textContent).toBe("Continue")
  expect(clicked).not.toHaveBeenCalled()
})

test.each([150, 900])("retries after dispatch within 500 ms when a target arrives after %s ms", async delay => {
  const root = html("<button>Start</button>")
  const clicked = vi.fn()
  let timer: ReturnType<typeof setTimeout> | undefined
  let active = true
  const arrived = new Promise<void>(resolve => {
    get(root, "button").onclick = async () => {
      const elapsed = new Promise<void>(done => { timer = setTimeout(done, delay) })
      // Outlast the quiet waits even if frames arrive slowly.
      for (let pair = 0; pair < 7 && active; pair++) await frames()
      await elapsed
      if (!active) return
      const button = document.createElement("button")
      button.textContent = "Continue"
      button.onclick = clicked
      root.append(button)
      resolve()
    }
  })
  try {
    const result = await createAgent().act({ steps: [
      { ref: "Start", action: "press" }, { ref: "Continue", action: "press" },
    ] })
    if (delay === 150) {
      expect(result.error).toBeUndefined()
      expect(result.steps[1]).toEqual({ step: 1, ref: "c2", result: 'Pressed "Continue".' })
      expect(clicked).toHaveBeenCalledTimes(1)
    } else {
      expect(result.error).toEqual({ step: 1,
        message: 'No component "Continue" on the page. Its labels: Start. The steps before this one stay done.' })
      await arrived
      expect(get(root, "button:last-child").textContent).toBe("Continue")
      expect(clicked).not.toHaveBeenCalled()
    }
  } finally {
    active = false
    clearTimeout(timer)
  }
})

test("matches contiguous whole words and folds case and accents", async () => {
  const root = html("<button>Pay Łódź invoice</button><button>Unpaid</button>")
  const called = vi.fn()
  get(root, "button").onclick = called
  const agent = createAgent()
  expect((await agent.act({ steps: [{ ref: "LODZ", action: "press" }] })).ok).toBe(true)
  expect((await agent.act({ steps: [{ ref: "Paid", action: "press" }] })).ok).toBe(false)
  expect(called).toHaveBeenCalledTimes(1)
})

test("an exact label beats row text and action capability breaks an exact tie", async () => {
  const root = html('<button>Admin</button><ul><li>Admin <button>Remove</button></li></ul>')
  const agent = createAgent()
  expect((await agent.act({ steps: [{ ref: "Admin", action: "press" }] })).steps[0]?.ref).toBe("c1")
  root.innerHTML = '<button>Admin</button><label>Admin<input type="checkbox"></label>'
  expect((await agent.act({ steps: [{ ref: "Admin", action: "setChecked", args: [true] }] })).ok).toBe(true)
  expect((get(root, "input") as HTMLInputElement).checked).toBe(true)
})

test("prefers native setValue over a press alias and names both native takers in a tie", async () => {
  const root = html('<button>Category</button><select aria-label="Category"><option>All</option><option>Coffee</option></select>')
  const click = vi.fn()
  get(root, "button").onclick = click
  const allow = vi.fn(() => true)
  const agent = createAgent({ allow })
  const step = { ref: "Category", action: "setValue", args: ["Coffee"] }
  expect((await agent.act({ steps: [step] })).steps[0]).toMatchObject({ ref: "c2" })
  expect(allow).toHaveBeenLastCalledWith({ ref: "c2", component: "select", label: "Category", action: "setValue", args: ["Coffee"] },
    expect.anything())
  root.insertAdjacentHTML("beforeend", '<input aria-label="Category">')
  expect((await agent.act({ steps: [step] })).error?.message).toContain('"Category" names 2 components: c2 Category, c3 Category.')
  expect(allow).toHaveBeenCalledTimes(1)
  expect(click).not.toHaveBeenCalled()
})

test("a whole-word item ref opens its accordion only when the item is unique", async () => {
  const root = mount(<Accordion.Root aria-label="Syntax" multiple>
    {["Strings & Literals 6", "Strings & Constants 3"].map(label =>
      <Accordion.Item key={label} value={label}><Accordion.Header><Accordion.Trigger>{label}</Accordion.Trigger></Accordion.Header>
        <Accordion.Panel>More {label}</Accordion.Panel></Accordion.Item>)}
  </Accordion.Root>)
  const agent = createAgent()
  const press = (ref: string) => agent.act({ steps: [{ ref, action: "press" }] })
  expect((await press("Strings & Literals")).steps[0]?.changes).toMatchObject([{ value: ["Strings & Literals 6"] }])
  expect((await press("Strings")).error?.message).toContain("Strings & Literals 6, Strings & Constants 3")
  expect([...root.querySelectorAll("button")].map(el => el.getAttribute("aria-expanded"))).toEqual(["true", "false"])
})

test("an exact item ref wins over a partial item ref in a different holder", async () => {
  mount(<>
    {["Homebrew setup", "Homebrew"].map((label, index) => <Tabs.Root key={label} defaultValue="intro">
      <Tabs.List aria-label={`Methods ${index}`}><Tabs.Tab value="intro">Intro</Tabs.Tab><Tabs.Tab value="target">{label}</Tabs.Tab></Tabs.List>
    </Tabs.Root>)}
  </>)
  const agent = createAgent()
  const press = (ref: string) => agent.act({ steps: [{ ref, action: "press" }] })
  expect((await press("Homebrew")).steps[0]?.ref).toBe("c2")
  expect((await press("Home")).ok).toBe(false)
  expect((await press("Intro")).error?.message).toContain("c1 Methods 0, c2 Methods 1")
})

test("an existing kind ref wins over a whole-word item in another holder", async () => {
  mount(<>
    <Tabs.Root defaultValue="interface">
      <Tabs.List><Tabs.Tab value="interface">Interface</Tabs.Tab><Tabs.Tab value="syntax">Syntax</Tabs.Tab></Tabs.List>
    </Tabs.Root>
    <Accordion.Root aria-label="Interface">
      <Accordion.Item value="tabs"><Accordion.Header><Accordion.Trigger>Tabs 3</Accordion.Trigger></Accordion.Header>
        <Accordion.Panel>More about tabs</Accordion.Panel>
      </Accordion.Item>
    </Accordion.Root>
  </>)
  const agent = createAgent()
  const result = await agent.act({ steps: [{ ref: "tabs", action: "setValue", args: ["Syntax"] }] })
  expect(result.steps[0]?.changes).toMatchObject([{ component: "tabs", value: "Syntax" }])
})

test("a partial item ref ignores a secret holder and names two public holders", async () => {
  mount(<>
    {["Coffee East", "Coffee West", "Coffee CANARY-ITEM"].map((item, index) => <Tabs.Root key={item} defaultValue="intro">
      <Tabs.List aria-label={`Methods ${index}`} data-agent-secret={index === 2 ? "" : undefined}>
        <Tabs.Tab value="intro">Intro</Tabs.Tab><Tabs.Tab value="target">{item}</Tabs.Tab>
      </Tabs.List>
    </Tabs.Root>)}
  </>)
  const agent = createAgent()
  const press = (ref: string) => agent.act({ steps: [{ ref, action: "press" }] })
  const tie = await press("Coffee")
  expect(tie.error?.message).toContain("c1 Methods 0, c2 Methods 1")
  expect(JSON.stringify(tie)).not.toContain("CANARY")
  expect((await press("CANARY")).ok).toBe(false)
  expect(agent.snapshot().slice(0, 3).map(entry => entry.value)).toEqual(["Intro", "Intro", "[redacted]"])
})

test("resolves a tie to a button when it is the sole trigger of the other candidates", () => {
  html('<button>Actions</button><button aria-haspopup="menu">Actions</button><button aria-haspopup="dialog">Actions</button>')
  const [button, menu, dialog] = new Scanner().scan()
  // The scanner claims each trigger once, so supply the shared trigger to the resolver directly.
  const tied = [menu, dialog].map(entry => ({ ...entry, found: { ...entry.found, trigger: button.found.anchor } }))
  expect(find([...tied, button], "Actions", "press")).toBe(button)
  expect(() => find([tied[0], dialog, button], "Actions", "press")).toThrow('"Actions" names 3 components')
})

function menu(items: { label: string; call: () => void }[]) {
  return <Menu.Root>
    <Menu.Trigger aria-label="Actions">⋯</Menu.Trigger>
    <Menu.Portal><Menu.Positioner><Menu.Popup style={{ minWidth: 140 }}>
      {items.map(item => <Menu.Item style={{ padding: 8 }} key={item.label} onClick={item.call}>{item.label}</Menu.Item>)}
    </Menu.Popup></Menu.Positioner></Menu.Portal>
  </Menu.Root>
}

test("finds a menu by row and applies the exact, whole-word and ordered press tiers", { timeout: 10_000 }, async () => {
  const exact = vi.fn()
  const near = vi.fn()
  const ordered = vi.fn()
  mount(<ul><li><span>Jamie Doe</span>{menu([
    { label: "Remove", call: exact }, { label: "Remove member", call: near }, { label: "Mark paid", call: ordered },
  ])}</li></ul>)
  const result = await createAgent().act({ steps: ["Remove", "member", "Mark as paid"].map(text => ({
    ref: "Jamie Doe", action: "press", args: [text],
  })) })
  expect(result.error).toBeUndefined()
  expect(exact).toHaveBeenCalledTimes(1)
  expect(near).toHaveBeenCalledTimes(1)
  expect(ordered).toHaveBeenCalledTimes(1)
  expect(document.querySelector("[role=menu]")).toBeNull()
})

test("falls back to the open owner before visiting a closed tab", async () => {
  const item = vi.fn()
  const closed = vi.fn()
  const toggle = vi.fn()
  const root = mount(<Tabs.Root defaultValue="general" onValueChange={toggle}>
    <Tabs.List><Tabs.Tab value="general">General</Tabs.Tab><Tabs.Tab value="billing">Billing</Tabs.Tab></Tabs.List>
    <Tabs.Panel value="general">{menu([{ label: "Remove", call: item }])}</Tabs.Panel>
    <Tabs.Panel value="billing"><button onClick={closed}>Remove</button></Tabs.Panel>
  </Tabs.Root>)
  const agent = createAgent()
  agent.snapshot()
  get(root, "[aria-haspopup=menu]").click()
  expect(await until(() => !!document.querySelector("[role=menuitem]"))).toBe(true)
  expect((await agent.act({ steps: [{ ref: "Remove", action: "press" }] })).ok).toBe(true)
  expect(item).toHaveBeenCalledTimes(1)
  expect(closed).not.toHaveBeenCalled()
  expect(toggle).not.toHaveBeenCalled()
  expect(document.querySelector("[role=menu]")).toBeNull()
})

test("checks fallback menu items without scrolling before approval", async () => {
  const root = html(`
    <button aria-haspopup="menu" aria-expanded="true" aria-controls="long-menu">Options</button>
    <div role="menu" id="long-menu" style="height: 40px; overflow: auto">
      <div style="height: 240px"></div><div role="menuitem">Lower action</div>
    </div>`)
  const popup = get(root, "[role=menu]")
  const pressed = vi.fn()
  get(popup, "[role=menuitem]").onclick = pressed
  const approve = vi.fn(() => false)
  const result = await createAgent({ allow: approve }).act({ steps: [{ ref: "Lower action", action: "press" }] })
  expect(result.ok).toBe(false)
  expect(popup.scrollTop).toBe(0)
  expect(approve).not.toHaveBeenCalled()
  expect(pressed).not.toHaveBeenCalled()

  const explicit = await createAgent().act({ steps: [{ ref: "Options", action: "press", args: ["Lower action"] }] })
  expect(explicit.ok).toBe(true)
  expect(popup.scrollTop).toBeGreaterThan(0)
  expect(pressed).toHaveBeenCalledTimes(1)
})

test("finds a closed section by whitespace split", async () => {
  await benchmark()
  const result = await createAgent().act({ steps: [{ ref: "Email Weekly digest", action: "setChecked", args: [false] }] })
  expect(result.ok).toBe(true)
  expect(result.steps[0].changes).toContainEqual({ component: "switch", label: "Weekly digest", key: "checked", value: false })
})

test("a row cannot capture a scoped step", async () => {
  const unrelated = vi.fn()
  const scoped = vi.fn()
  mount(<>
    <ul><li>Billing Auto renew <input type="checkbox" aria-label="Outside" onChange={unrelated} /></li></ul>
    <section aria-label="Billing"><label>Auto renew <input type="checkbox" onChange={scoped} /></label></section>
  </>)
  expect((await createAgent().act({ steps: [{ ref: "Billing > Auto renew", action: "setChecked", args: [true] }] })).ok).toBe(true)
  expect(unrelated).not.toHaveBeenCalled()
  expect(scoped).toHaveBeenCalledTimes(1)
})

test("queries whole words in rows and substrings in list items", async () => {
  html('<ul><li>Janet Doe <button>Actions</button></li></ul><label>Pick<select><option>Janet Doe</option><option>Other</option></select></label>')
  const agent = createAgent()
  expect(await agent.query({ text: "Jane" })).toMatchObject([{ component: "select", items: [{ label: "Janet Doe" }] }])
  expect(await agent.query({ text: "Janet" })).toMatchObject([{ component: "button" }, { component: "select" }])
})

test.each([
  {
    rule: "a live ref beats an identical label",
    markup: '<button>First</button><button>c1</button>',
    ref: "c1", winner: "c1", action: "press", args: [],
  },
  {
    rule: "a folded label beats an item label",
    markup: '<button>Résumé</button><select aria-label="Format"><option>Plain</option><option>Resume</option></select>',
    ref: "RESUME", winner: "c1", action: "setValue", args: ["Résumé"],
  },
  {
    rule: "a label joined to its row beats an item label",
    markup: '<ul><li>Jamie Doe <button>Actions</button></li></ul><select><option>Actions Jamie</option></select>',
    ref: " Actions  Jamie ", winner: "c1", action: "press", args: [],
  },
  {
    rule: "an item label beats a component kind",
    markup: '<select aria-label="Destination"><option>Home</option><option>Input</option></select><input aria-label="Search">',
    ref: "INPUT", winner: "c1", action: "setValue", args: ["Input"],
  },
  {
    rule: "an exact kind finds an alert dialog",
    markup: '<div role="alertdialog" aria-label="Warning"><button>Dismiss</button></div>',
    ref: "alert-dialog", winner: "c1", action: "press", args: ["Dismiss"],
  },
  {
    rule: "a folded kind suffix finds an alert dialog",
    markup: '<div role="alertdialog" aria-label="Warning"><button>Dismiss</button></div>',
    ref: "DIALOG", winner: "c1", action: "press", args: ["Dismiss"],
  },
  {
    rule: "a whitespace split finds an exact name in a live section",
    markup: '<section aria-label="Account Billing"><button>Renew</button></section><button>Renew</button>',
    ref: "Billing Renew", winner: "c1", action: "press", args: [],
  },
  {
    rule: "a direct live label beats a matching whitespace split",
    markup: '<section aria-label="Billing"><button>Renew</button></section><button>Billing Renew</button>',
    ref: "Billing Renew", winner: "c2", action: "press", args: [],
  },
  {
    rule: "an earlier successful whitespace split wins",
    markup: '<section aria-label="Account"><button>Billing Renew</button></section><section aria-label="Account Billing"><button>Renew</button></section>',
    ref: "Account Billing Renew", winner: "c1", action: "press", args: [],
  },
  {
    rule: "a literal folded label beats a scoped match",
    markup: '<button>Bílling &gt; Renew</button><section aria-label="Billing"><button>Renew</button></section>',
    ref: "BILLING > Renew", winner: "c1", action: "press", args: [],
  },
  {
    rule: "nested live sections beat the inside of a matching component",
    markup: '<section aria-label="Account"><section aria-label="Billing"><input aria-label="Search"></section></section>' +
      '<div role="dialog" aria-label="Billing Account details"><input aria-label="Search"></div>',
    ref: "Billing Account > Search", winner: "c1", action: "setValue", args: ["Found"],
  },
  {
    rule: "a scoped name uses the last delimiter",
    markup: '<section aria-label="Account"><section aria-label="Billing"><button>Renew</button></section></section>',
    ref: "Account > Billing > Renew", winner: "c1", action: "press", args: [],
  },
  {
    rule: "a scope can name an owner by its label words",
    markup: '<input aria-label="Search"><div role="dialog" aria-label="Invoice details"><input aria-label="Search"></div>',
    ref: "Invoice > Search", winner: "c3", action: "setValue", args: ["Found"],
  },
  {
    rule: "a scope can name an owner by its kind",
    markup: '<input aria-label="Search"><div role="dialog" aria-label="Invoice details"><input aria-label="Search"></div>',
    ref: "dialog > Search", winner: "c3", action: "setValue", args: ["Found"],
  },
  {
    rule: "a unique exact label wins among matches in the same row",
    markup: '<ul><li>Remove <button>Archive</button><button>Remove</button></li></ul>',
    ref: "Remove", winner: "c2", action: "press", args: [],
  },
  {
    rule: "own trigger text breaks a press tie",
    markup: '<button aria-label="Actions">Archive selected</button><button aria-label="Actions">Remove selected</button>',
    ref: "Actions", winner: "c2", action: "press", args: ["Remove"],
  },
  {
    rule: "an open popup wins when none of the labels match exactly",
    markup: '<button>Advanced Actions</button><button aria-haspopup="menu" aria-controls="actions">Other Actions</button>' +
      '<div role="menu" id="actions"><button role="menuitem">Choose</button></div>',
    ref: "Actions", winner: "c2", action: "press", args: ["Choose"],
  },
  {
    rule: "an open popup wins when all of the labels match exactly",
    markup: '<button>Actions</button><button aria-haspopup="menu" aria-controls="actions">Actions</button>' +
      '<div role="menu" id="actions"><button role="menuitem">Choose</button></div>',
    ref: "Actions", winner: "c2", action: "press", args: ["Choose"],
  },
  {
    rule: "action capability wins before the open-popup preference",
    markup: '<label>Actions<input type="checkbox"></label><button aria-haspopup="menu" aria-controls="actions">Actions</button>' +
      '<div role="menu" id="actions"><button role="menuitem">Choose</button></div>',
    ref: "Actions", winner: "c1", action: "setChecked", args: [true],
  },
])("$rule", async ({ markup, ref, winner, action, args }) => {
  html(markup)
  const result = await createAgent().act({ steps: [{ ref, action, args }] })
  expect(result.error).toBeUndefined()
  expect(result.steps).toMatchObject([{ step: 0, ref: winner }])
})

test("keeps all exact candidates when none takes the action", async () => {
  html('<section aria-label="Billing"><button>Save</button></section>' +
    '<section aria-label="Account"><button>Save</button></section><button>Save draft</button>')
  const result = await createAgent().act({ steps: [{ ref: "Save", action: "setChecked", args: [true] }] })
  expect(result.error).toEqual({ step: 0, message:
    '"Save" names 2 components: c1 Billing > Save, c2 Account > Save. ' +
    'Use a ref, or put its section first, like "Billing > Save". A page tells them apart with a word in one label the other lacks, like a verb or the row\'s name.',
  })
})

test("an exact closed candidate beats a partial open one", async () => {
  html('<button>Actions</button><button aria-haspopup="menu" aria-controls="actions">More Actions</button>' +
    '<div role="menu" id="actions"><button role="menuitem">Choose</button></div>')
  const result = await createAgent().act({ steps: [{ ref: "Actions", action: "press", args: ["Choose"] }] })
  expect(result.error).toEqual({ step: 0, message: 'No button "Choose" in c1. Buttons: Actions.' })
})

test.each([
  ["the name is only a word in a label", '<section aria-label="Billing"><button>Auto Renew</button></section>', "Billing Renew",
    'No component "Billing Renew" on the page. Its labels: Auto Renew.'],
  ["the scoped string is only the name of an item", '<select aria-label="Country"><option>Billing &gt; Renew</option></select>', "Billing > Renew",
    'No "Renew" in a section or tab named like "Billing".'],
  ["the scope matches no section or owner", '<section aria-label="General"><button>Renew</button></section>', "Billing > Renew",
    'No "Renew" in a section or tab named like "Billing".'],
  ["the fallback button only matches by whole words", '<button aria-haspopup="menu" aria-controls="actions">Actions</button>' +
    '<div role="menu" id="actions"><button role="menuitem">Remove member</button></div>', "Remove",
    'No component "Remove" on the page. Its labels: Actions.'],
  ["two open owners have the exact button", '<button aria-haspopup="menu" aria-controls="first">First</button>' +
    '<div role="menu" id="first"><button role="menuitem">Remove</button></div>' +
    '<button aria-haspopup="menu" aria-controls="second">Second</button>' +
    '<div role="menu" id="second"><button role="menuitem">Remove</button></div>', "Remove",
    'No component "Remove" on the page. Its labels: First, Second.'],
] as const)("misses when %s", async (_, markup, ref, message) => {
  html(markup)
  const result = await createAgent().act({ steps: [{ ref, action: "press" }] })
  expect(result.error).toEqual({ step: 0, message })
})

test("excludes an outer owner when its open menu contains an open dialog", async () => {
  const outer = vi.fn()
  const inner = vi.fn()
  const root = html('<button aria-haspopup="menu" aria-controls="actions">Actions</button>' +
    '<div role="menu" id="actions"><button role="menuitem">Close</button>' +
    '<div role="dialog" aria-label="Details"><button>Close</button></div></div>')
  const menu = get(root, "[role=menu]")
  get(menu, "[role=menuitem]").onclick = outer
  get(menu, "[role=dialog] button").onclick = () => { inner(); menu.remove() }
  const result = await createAgent().act({ steps: [{ ref: "Close", action: "press" }] })
  expect(result.error).toBeUndefined()
  expect(inner).toHaveBeenCalledTimes(1)
  expect(outer).not.toHaveBeenCalled()
})

test("retries a late scoped component and reports it gone if the press removes it", async () => {
  const root = html('<button>Start</button><section aria-label="Billing"></section>')
  const start = get(root, "button")
  const scope = get(root, "section")
  const click = vi.fn()
  start.onclick = async () => {
    for (let pair = 0; pair < 8; pair++) await frames()
    const button = document.createElement("button")
    button.textContent = "Continue"
    button.onclick = () => { click(); button.remove() }
    scope.append(button)
  }
  const result = await createAgent().act({ steps: [
    { ref: "Start", action: "press" },
    { ref: "Billing > Continue", action: "press" },
  ] })
  expect(result.steps).toEqual([
    { step: 0, ref: "c1", result: 'Pressed "Start".' },
    { step: 1, ref: "c2", result: 'Pressed "Continue".', gone: ["c2 Continue"] },
  ])
  expect(click).toHaveBeenCalledTimes(1)
})

test("does not resolve a private item as a public component label", async () => {
  html('<select aria-label="Plan" data-agent-secret><option>CANARY-ITEM</option></select>')
  const result = await createAgent().act({ steps: [{ ref: "CANARY-ITEM", action: "expect", args: [true] }] })
  expect(result.error).toEqual({ step: 0, message: 'No component "CANARY-ITEM" on the page. Its labels: Plan.' })
})


test("an exact menu label beats a longer placeholder with native setValue", async () => {
  const change = vi.fn()
  const root = mount(<>
    <Menu.Root modal={false}>
      <Menu.Trigger>Filter</Menu.Trigger>
      <Menu.Portal><Menu.Positioner><Menu.Popup>
        <Menu.RadioGroup defaultValue="closed" onValueChange={change}>
          <Menu.RadioItem value="closed">Closed</Menu.RadioItem><Menu.RadioItem value="open">Open</Menu.RadioItem>
        </Menu.RadioGroup>
      </Menu.Popup></Menu.Positioner></Menu.Portal>
    </Menu.Root>
    <input placeholder="Filter issues…" />
  </>)
  const result = await createAgent().act({ steps: [{ ref: "Filter", action: "setValue", args: ["Open"] }] })
  expect(result.ok).toBe(true)
  expect(change).toHaveBeenCalledTimes(1)
  expect(change.mock.calls[0][0]).toBe("open")
  expect((get(root, "input") as HTMLInputElement).value).toBe("")
})

test("an exact item in an open menu beats a whole-word accordion item", async () => {
  const remove = vi.fn()
  const root = mount(<>
    <Menu.Root defaultOpen modal={false}>
      <Menu.Trigger>Actions</Menu.Trigger>
      <Menu.Portal><Menu.Positioner><Menu.Popup><Menu.Item onClick={remove}>Delete</Menu.Item></Menu.Popup></Menu.Positioner></Menu.Portal>
    </Menu.Root>
    <Accordion.Root aria-label="Settings">
      <Accordion.Item><Accordion.Header><Accordion.Trigger>Delete account</Accordion.Trigger></Accordion.Header>
        <Accordion.Panel>Account controls</Accordion.Panel>
      </Accordion.Item>
    </Accordion.Root>
  </>)
  expect(await until(() => !!document.querySelector('[role=menuitem]'))).toBe(true)
  expect((await createAgent().act({ steps: [{ ref: "Delete", action: "press" }] })).ok).toBe(true)
  expect(remove).toHaveBeenCalledOnce()
  expect(get(root, "[data-index][aria-expanded]").getAttribute("aria-expanded")).toBe("false")
})

test("expect waits for an exact field and prevents saving on a partial item match", async () => {
  const root = mount(<>
    <button>Start</button><button>Save</button>
    <Tabs.Root defaultValue="active"><Tabs.List aria-label="History">
      <Tabs.Tab value="active">Active</Tabs.Tab><Tabs.Tab value="history">Status history</Tabs.Tab>
    </Tabs.List></Tabs.Root>
  </>)
  const save = vi.fn()
  get(root, "button:nth-child(2)").onclick = save
  let arrived: Promise<void> | undefined
  get(root, "button:first-child").onclick = () => {
    arrived = (async () => {
      for (let pair = 0; pair < 6; pair++) await frames()
      const field = document.createElement("input")
      field.setAttribute("aria-label", "Status")
      field.value = "Inactive"
      root.append(field)
    })()
  }
  const result = await createAgent().act({ steps: [
    { ref: "Start", action: "press" }, { ref: "Status", action: "expect", args: ["Active"] }, { ref: "Save", action: "press" },
  ] })
  await arrived
  expect(result.error).toMatchObject({ step: 1, message: expect.stringContaining('is "Inactive", not "Active"') })
  expect(save).not.toHaveBeenCalled()
})

test("expect rejects a whole-word item even when there is no exact field", async () => {
  mount(<Tabs.Root defaultValue="active"><Tabs.List aria-label="History">
    <Tabs.Tab value="active">Active</Tabs.Tab><Tabs.Tab value="history">Status history</Tabs.Tab>
  </Tabs.List></Tabs.Root>)
  const result = await createAgent().act({ steps: [{ ref: "Status", action: "expect", args: ["Active"] }] })
  expect(result.error?.message).toContain('No component "Status"')
})


test("a standalone button with no matching press text leaves setValue to the search field", async () => {
  const button = vi.fn()
  mount(<><button aria-label="Search" onClick={button}>Search ⌘ K</button><input placeholder="Search models..." /></>)
  const result = await createAgent().act({ steps: [{ ref: "Search", action: "setValue", args: ["vision"] }] })
  expect(result.steps[0]?.ref).toBe("c2")
  expect(button).not.toHaveBeenCalled()
})

test.each([false, true])("sets the live search field without entering or leaving a NavigationMenu (active: %s)", async active => {
  const search = vi.fn()
  const navigate = vi.fn()
  const changed = vi.fn()
  function Catalog() {
    const [left, setLeft] = useState(false)
    return <>
      <button aria-label="Search" onClick={search}>Search ⌘ K</button>
      <NavigationMenu.Root defaultValue={active ? "rankings" : null} onValueChange={changed}>
        <NavigationMenu.List style={{ display: "flex", gap: 120 }}>
          <NavigationMenu.Item value="rankings">
            <NavigationMenu.Trigger nativeButton={false} render={<a href="/rankings" onClick={event => {
              event.preventDefault()
              navigate()
              setLeft(true)
            }} />}>Rankings</NavigationMenu.Trigger>
            <NavigationMenu.Content>Ranking links</NavigationMenu.Content>
          </NavigationMenu.Item>
          <NavigationMenu.Item value="docs">
            <NavigationMenu.Trigger>Docs</NavigationMenu.Trigger>
            <NavigationMenu.Content>Documentation links</NavigationMenu.Content>
          </NavigationMenu.Item>
        </NavigationMenu.List>
        <NavigationMenu.Portal><NavigationMenu.Positioner><NavigationMenu.Popup>
          <NavigationMenu.Viewport />
        </NavigationMenu.Popup></NavigationMenu.Positioner></NavigationMenu.Portal>
      </NavigationMenu.Root>
      {!left && <input placeholder="Search models..." />}
    </>
  }
  const root = mount(<Catalog />)
  const result = await createAgent().act({ steps: [{ ref: "Search", action: "setValue", args: ["vision"] }] })
  expect(result.error).toBeUndefined()
  expect(result.ok).toBe(true)
  expect(get(root, "input")).toHaveProperty("value", "vision")
  expect(search).not.toHaveBeenCalled()
  expect(navigate).not.toHaveBeenCalled()
  expect(changed).not.toHaveBeenCalled()
  expect(get(root, "button[data-base-ui-navigation-menu-trigger]").getAttribute("aria-expanded")).toBe("false")
  expect(get(root, 'a[href="/rankings"]').getAttribute("aria-expanded")).toBe(String(active))
})

test("expect resolves whole words of a component label and requires a complete section name", async () => {
  html('<section aria-label="Account settings"><input aria-label="Work email" value="team@example.com"></section>')
  const agent = createAgent()
  for (const ref of ["Account > Work email", "Account Work email"]) {
    const result = await agent.act({ steps: [{ ref, action: "expect", args: ["team@example.com"] }] })
    expect(result.ok).toBe(false)
  }
  for (const ref of ["Work", "Account settings > Work"]) {
    expect((await agent.act({ steps: [{ ref, action: "expect", args: ["team@example.com"] }] })).ok).toBe(true)
  }
})


test("query within retains the exact label when another control shares its row", async () => {
  html('<ul><li>Remove <button>Archive</button><button>Remove</button></li></ul>')
  expect(await createAgent().query({ within: "Remove" })).toMatchObject([{ ref: "c2" }])
})

test.each([
  ["Export guide", true, false],
  ["Export", true, true],
  ["Export guide", false, true],
])("resolves %s relative to a closed tab's Export button (button: %s)", async (label, hasButton, followsLink) => {
  const exported = vi.fn()
  const followed = vi.fn((event: MouseEvent) => event.preventDefault())
  mount(<><Tabs.Root defaultValue="general">
    <Tabs.List aria-label="Sections"><Tabs.Tab value="general">General</Tabs.Tab><Tabs.Tab value="data">Data</Tabs.Tab></Tabs.List>
    <Tabs.Panel value="general">General panel</Tabs.Panel>
    <Tabs.Panel value="data">{hasButton && <button onClick={exported}>Export</button>}</Tabs.Panel>
  </Tabs.Root><a href="#export-guide" onClick={followed}>{label}</a></>)
  await expect(createAgent().act({ steps: [{ ref: "Export", action: "press" }] })).resolves.toMatchObject({ ok: true })
  expect(followed).toHaveBeenCalledTimes(Number(followsLink))
  expect(exported).toHaveBeenCalledTimes(Number(!followsLink))
})

test.each([false, true])("prefers a revealed tab item to an exact link in another panel (control: %s)", async hasControl => {
  const followed = vi.fn((event: MouseEvent) => event.preventDefault())
  const selected = vi.fn()
  mount(<Tabs.Root defaultValue="general">
    <Tabs.List aria-label="Sections">
      <Tabs.Tab value="general">General</Tabs.Tab><Tabs.Tab value="link">Guide</Tabs.Tab><Tabs.Tab value="controls">Controls</Tabs.Tab>
    </Tabs.List>
    <Tabs.Panel value="general">General panel</Tabs.Panel>
    <Tabs.Panel value="link"><a href="#export-guide" onClick={followed}>Export</a></Tabs.Panel>
    <Tabs.Panel value="controls">{hasControl && <Tabs.Root defaultValue="import" onValueChange={selected}>
      <Tabs.List aria-label="Data"><Tabs.Tab value="import">Import</Tabs.Tab><Tabs.Tab value="export">Export data</Tabs.Tab></Tabs.List>
    </Tabs.Root>}</Tabs.Panel>
  </Tabs.Root>)
  await expect(createAgent().act({ steps: [{ ref: "Export", action: "press" }] })).resolves.toMatchObject({ ok: true })
  expect(followed).toHaveBeenCalledTimes(Number(!hasControl))
  if (hasControl) expect(selected).toHaveBeenLastCalledWith("export", expect.any(Object))
})

test("prefers an exact revealed popup button to a revealed link", async () => {
  const exported = vi.fn()
  const followed = vi.fn((event: MouseEvent) => event.preventDefault())
  mount(<Tabs.Root defaultValue="general">
    <Tabs.List aria-label="Sections"><Tabs.Tab value="general">General</Tabs.Tab><Tabs.Tab value="data">Data</Tabs.Tab></Tabs.List>
    <Tabs.Panel value="general">General panel</Tabs.Panel>
    <Tabs.Panel value="data">
      <div role="dialog" aria-label="Tools"><button onClick={exported}>Export</button></div>
      <a href="#export" onClick={followed}>Export</a>
    </Tabs.Panel>
  </Tabs.Root>)
  await expect(createAgent().act({ steps: [{ ref: "Export", action: "press" }] })).resolves.toMatchObject({ ok: true })
  expect(exported).toHaveBeenCalledOnce()
  expect(followed).not.toHaveBeenCalled()
})

test.each(["Settings advanced guide", "Settings"])("finishes a named tab's item lookup before considering %s", async label => {
  const follow = vi.fn((event: MouseEvent) => event.preventDefault())
  const selected = vi.fn()
  mount(<Tabs.Root defaultValue="settings">
    <Tabs.List aria-label="Main"><Tabs.Tab value="settings">Settings</Tabs.Tab></Tabs.List>
    <Tabs.Panel value="settings"><Tabs.Root defaultValue="basic" onValueChange={selected}>
      <Tabs.List aria-label="Detail tabs"><Tabs.Tab value="basic">Basic</Tabs.Tab><Tabs.Tab value="advanced">Advanced</Tabs.Tab></Tabs.List>
    </Tabs.Root></Tabs.Panel>
    <a href="#settings-guide" onClick={follow}>{label}</a>
  </Tabs.Root>)
  await expect(createAgent().act({ steps: [{ ref: "Settings", action: "press", args: ["Advanced"] }] })).resolves.toMatchObject({ ok: true })
  expect(selected).toHaveBeenLastCalledWith("advanced", expect.any(Object))
  expect(follow).not.toHaveBeenCalled()
})

test("refuses a partial link match when another matching link is behind a tab", async () => {
  const followed = vi.fn((event: MouseEvent) => event.preventDefault())
  mount(<Tabs.Root defaultValue="general">
    <Tabs.List aria-label="Sections"><Tabs.Tab value="general">General</Tabs.Tab><Tabs.Tab value="data">Data</Tabs.Tab></Tabs.List>
    <Tabs.Panel value="general" aria-label="General"><a href="#summary" onClick={followed}>Export summary</a></Tabs.Panel>
    <Tabs.Panel value="data" aria-label="Data"><a href="#guide" onClick={followed}>Export guide</a></Tabs.Panel>
  </Tabs.Root>)
  const agent = createAgent()
  await expect(agent.act({ steps: [{ ref: "Export", action: "press" }] })).resolves.toMatchObject({
    ok: false, error: { message: expect.stringContaining("names 2 components") },
  })
  expect(followed).not.toHaveBeenCalled()
  await expect(agent.act({ steps: [{ ref: "Data > Export", action: "press" }] })).resolves.toMatchObject({ ok: true })
  expect(followed).toHaveBeenCalledOnce()
})

test("resolves a live link ref before a control with that label", async () => {
  const root = html('<a href="#guide">Guide</a><button>L1</button>')
  const followed = vi.fn((event: Event) => event.preventDefault())
  const pressed = vi.fn()
  get(root, "a").onclick = followed
  get(root, "button").onclick = pressed
  const agent = createAgent()
  expect(await agent.query({ kind: "link" })).toMatchObject([{ ref: "l1" }])
  await expect(agent.act({ steps: [{ ref: "l1", action: "press" }] })).resolves.toMatchObject({ ok: true, steps: [{ ref: "l1" }] })
  expect(followed).toHaveBeenCalledOnce()
  expect(pressed).not.toHaveBeenCalled()
})

test("ignores same-named links when resolving a closed popup owner", async () => {
  const saved = vi.fn()
  mount(<>
    <Menu.Root><Menu.Trigger>Account</Menu.Trigger>
      <Menu.Portal><Menu.Positioner><Menu.Popup><Menu.Item onClick={saved}>Save</Menu.Item></Menu.Popup></Menu.Positioner></Menu.Portal>
    </Menu.Root>
    <a href="#first">Account</a><a href="#second">Account</a>
  </>)
  await expect(createAgent().act({ steps: [{ ref: "Account > Save", action: "press" }] })).resolves.toMatchObject({ ok: true })
  expect(saved).toHaveBeenCalledOnce()
})


test("scoped lookup uses whole words of a component label inside an exact owner", async () => {
  html('<div role="dialog" aria-label="Details"><input aria-label="Work email" value="old"></div>')
  const agent = createAgent()
  expect(await agent.query({ within: "Details > Work email" })).toMatchObject([{ label: "Work email" }])
  expect(await agent.query({ within: "Details > Missing" })).toMatchObject({ error: expect.stringContaining("No component") })
  const check = { action: "expect", args: ["old"] }
  expect((await agent.act({ steps: [{ ...check, ref: "Details > Email" }] })).ok).toBe(true)
  expect((await agent.act({ steps: [{ ...check, ref: "Details > Work email" }] })).ok).toBe(true)
  expect((await agent.act({ steps: [{ ref: "Details > Email", action: "setValue", args: ["new"] }] })).ok).toBe(true)
})

test("presses a link that a closed tab reveals inside an open dialog that already has a button", async () => {
  const followed = vi.fn((event: { preventDefault(): void }) => event.preventDefault())
  const closed = vi.fn()
  mount(<div role="dialog" aria-label="Help">
    <button onClick={closed}>Close</button>
    <Tabs.Root defaultValue="general">
      <Tabs.List aria-label="Topics"><Tabs.Tab value="general">General</Tabs.Tab><Tabs.Tab value="more">More</Tabs.Tab></Tabs.List>
      <Tabs.Panel value="general">General help</Tabs.Panel>
      <Tabs.Panel value="more"><a href="#guide" onClick={followed}>Guide</a></Tabs.Panel>
    </Tabs.Root>
  </div>)
  const result = await createAgent().act({ steps: [{ ref: "Guide", action: "press" }] })
  expect(result).toMatchObject({ ok: true, steps: [{ result: expect.stringContaining('Pressed "Guide"') }] })
  expect(followed).toHaveBeenCalledOnce()
  expect(closed).not.toHaveBeenCalled()
})
