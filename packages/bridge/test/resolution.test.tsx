import { expect, test, vi } from "vitest"
import { Menu } from "@base-ui/react/menu"
import { Tabs } from "@base-ui/react/tabs"
import { createAgent } from "../src"
import { until } from "../src/dom"
import { benchmark } from "./fixtures/benchmark"
import { get, html, mount } from "./fixtures/dom"

vi.mock("react-dom/client", { spy: true })

test("matches contiguous whole words and folds case and accents", async () => {
  const root = html("<button>Pay Łódź invoice</button><button>Unpaid</button>")
  const called = vi.fn()
  get(root, "button").onclick = called
  const agent = createAgent()
  expect((await agent.act({ steps: [{ ref: "LODZ", action: "press" }] })).ok).toBe(true)
  expect((await agent.act({ steps: [{ ref: "Paid", action: "press" }] })).ok).toBe(false)
  expect(called).toHaveBeenCalledTimes(1)
})

test("reports both refs on a label collision and uses action capability to break a tie", async () => {
  const root = html('<button>Admin</button><ul><li>Admin <button>Remove</button></li></ul>')
  const agent = createAgent()
  expect((await agent.act({ steps: [{ ref: "Admin", action: "press" }] })).error?.message)
    .toMatch(/"Admin" names 2 components: c1 Admin, c2 Remove \(Admin\)/)
  root.innerHTML = '<button>Admin</button><label>Admin<input type="checkbox"></label>'
  expect((await agent.act({ steps: [{ ref: "Admin", action: "setChecked", args: [true] }] })).ok).toBe(true)
  expect((get(root, "input") as HTMLInputElement).checked).toBe(true)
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
