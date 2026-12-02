import { Accordion } from "@base-ui/react/accordion"
import { Menu } from "@base-ui/react/menu"
import { expect, test, vi } from "vitest"
import { createAgent } from "../src"
import { escape, frames, until } from "../src/dom"
import { get, html, mount } from "./fixtures/dom"

function openMenu(labels: string[]) {
  const root = html('<button aria-haspopup="menu" aria-controls="actions">Actions</button><div role="menu" id="actions"></div>')
  const popup = get(root, "[role=menu]")
  const callbacks = labels.map(label => {
    const item = document.createElement("button")
    item.setAttribute("role", "menuitem")
    item.textContent = label
    const call = vi.fn(() => popup.remove())
    item.onclick = call
    popup.append(item)
    return call
  })
  return { root, popup, callbacks }
}

test.each([
  {
    rule: "the folded button text beats a longer whole-word match",
    labels: ["Reconcile invoices", "Réconcile"], text: "RECONCILE", winner: "Réconcile",
  },
  {
    rule: "a contiguous match beats a button with only ordered words",
    labels: ["Mark paid", "Please mark as paid today"], text: "Mark as paid today", winner: "Please mark as paid today",
  },
  {
    rule: "ordered words match only after the same first word",
    labels: ["Please mark paid", "Mark today paid"], text: "Mark as today fully paid", winner: "Mark today paid",
  },
])("$rule", async ({ labels, text, winner }) => {
  const { popup, callbacks } = openMenu(labels)
  const result = await createAgent().act({ steps: [{ ref: "Actions", action: "press", args: [text] }] })
  expect(result.steps).toMatchObject([{ ref: "c1", result: `Pressed "${winner}". c1 is closed now.` }])
  expect(callbacks[0]).not.toHaveBeenCalled()
  expect(callbacks[1]).toHaveBeenCalledTimes(1)
  expect(popup.isConnected).toBe(false)
})

test.each([
  ["the exact tier", ["Remove", "Remove", "Remove member"], "Remove"],
  ["the whole-word tier", ["Remove member", "Remove account", "Remove yourself now"], "Remove"],
  ["the ordered tier", ["Mark paid", "Mark now"], "Mark as paid right now"],
] as const)("fails without clicking if two buttons tie in %s", async (tier, labels, text) => {
  const { callbacks, popup } = openMenu([...labels])
  const count = tier === "the whole-word tier" ? 3 : 2
  const result = await createAgent().act({ steps: [{ ref: "Actions", action: "press", args: [text] }] })
  expect(result.error).toEqual({ step: 0, message: `"${text}" names ${count} buttons in c1. Use the whole text of one.` })
  for (const call of callbacks) expect(call).not.toHaveBeenCalled()
  expect(popup.isConnected).toBe(true)
  popup.remove()
})

test.each(["click", "setValue"])("%s with the trigger text clicks the component's own button", async action => {
  const root = html('<button aria-label="Actions" aria-haspopup="menu">Open actions</button>')
  const trigger = vi.fn()
  get(root, "button").onclick = trigger
  const result = await createAgent().act({ steps: [{ ref: "Actions", action, args: ["Open actions"] }] })
  expect(result.steps).toMatchObject([{ ref: "c1", result: 'Pressed "Open actions". c1 is closed now.' }])
  expect(trigger).toHaveBeenCalledTimes(1)
})

test("a named owner presses its popup button even when a page button has the same text", async () => {
  const { root, callbacks, popup } = openMenu(["Remove"])
  const page = document.createElement("button")
  page.textContent = "Remove"
  const click = vi.fn()
  page.onclick = click
  root.prepend(page)
  const agent = createAgent()
  const direct = await agent.act({ steps: [{ ref: "Remove", action: "press" }] })
  expect(direct.steps).toEqual([{ step: 0, ref: "c1", result: 'Pressed "Remove".' }])
  expect(click).toHaveBeenCalledTimes(1)
  expect(callbacks[0]).not.toHaveBeenCalled()
  const owned = await agent.act({ steps: [{ ref: "Actions", action: "press", args: ["Remove"] }] })
  expect(owned.steps).toMatchObject([{ ref: "c2", result: 'Pressed "Remove". c2 is closed now.' }])
  expect(callbacks[0]).toHaveBeenCalledTimes(1)
  expect(click).toHaveBeenCalledTimes(1)
  expect(popup.isConnected).toBe(false)
})

test("press without text clicks the trigger of a closed popup", async () => {
  const changed = vi.fn()
  mount(<Menu.Root onOpenChange={changed}><Menu.Trigger>Actions</Menu.Trigger>
    <Menu.Portal><Menu.Positioner><Menu.Popup><Menu.Item>Remove</Menu.Item></Menu.Popup></Menu.Positioner></Menu.Portal>
  </Menu.Root>)
  const result = await createAgent().act({ steps: [{ ref: "Actions", action: "press" }] })
  expect(result.steps).toMatchObject([{ ref: "c1", result: 'Pressed "Actions".' }])
  expect(changed.mock.calls.map(call => call[0])).toEqual([true])
  escape(get(document, "[role=menu]"))
  expect(await until(() => !document.querySelector("[role=menu]"))).toBe(true)
})

test("presses a menu item when its popup becomes visible in the first frame pair", async () => {
  const { root, popup } = openMenu(["Remove"])
  popup.hidden = true
  popup.style.opacity = "0"
  get(root, "[aria-haspopup=menu]").onclick = () => { popup.hidden = false }
  const clicked = vi.fn()
  let nextFrame = false
  get(popup, "button").onclick = () => clicked(nextFrame)
  let scheduled = false
  const checkVisibility = Element.prototype.checkVisibility
  const visibility = vi.spyOn(Element.prototype, "checkVisibility").mockImplementation(function (this: Element, options) {
    const ready = checkVisibility.call(this, options)
    if (this === popup && options?.opacityProperty && !ready && !scheduled) {
      scheduled = true
      requestAnimationFrame(() => {
        popup.style.opacity = "1"
        requestAnimationFrame(() => { nextFrame = true })
      })
    }
    return ready
  })
  try {
    const result = await createAgent().act({ steps: [{ ref: "Actions", action: "press", args: ["Remove"] }] })
    expect(result.ok).toBe(true)
    expect(clicked).toHaveBeenCalledExactlyOnceWith(false)
  } finally {
    visibility.mockRestore()
  }
})

test.each([true, false])("reports a press that opens a menu and %s closes it", async closeOnClick => {
  const changed = vi.fn()
  const pressed = vi.fn()
  mount(<Menu.Root onOpenChange={changed}><Menu.Trigger>Actions</Menu.Trigger>
    <Menu.Portal><Menu.Positioner><Menu.Popup>
      <Menu.Item closeOnClick={closeOnClick} onClick={pressed}>Remove</Menu.Item>
    </Menu.Popup></Menu.Positioner></Menu.Portal>
  </Menu.Root>)
  const result = await createAgent().act({ steps: [{ ref: "Actions", action: "press", args: ["Remove"] }] })
  expect(result.steps).toMatchObject([{
    ref: "c1", result: closeOnClick ? 'Pressed "Remove", after opening c1. c1 is closed now.' : 'Pressed "Remove", after opening c1.',
  }])
  expect(pressed).toHaveBeenCalledTimes(1)
  expect(changed.mock.calls.map(call => call[0])).toEqual(closeOnClick ? [true, false] : [true])
  if (!closeOnClick) {
    escape(get(document, "[role=menu]"))
    expect(await until(() => !document.querySelector("[role=menu]"))).toBe(true)
  }
})

test.each([
  ["the remaining words are out of order", ["Mark today paid"], "Mark as paid today"],
  ["the button has only one word", ["Mark"], "Mark as paid"],
] as const)("does not take an ordered-word match when %s", async (_, labels, text) => {
  const { popup, callbacks } = openMenu([...labels])
  const result = await createAgent().act({ steps: [{ ref: "Actions", action: "press", args: [text] }] })
  expect(result.error).toEqual({ step: 0, message: `No button "${text}" in c1. Buttons: ${labels[0]}.` })
  expect(callbacks[0]).not.toHaveBeenCalled()
  popup.remove()
})

test("lists the open menu's buttons and closes it when none match", async () => {
  const changed = vi.fn()
  const called = vi.fn()
  mount(<Menu.Root onOpenChange={changed}><Menu.Trigger>Actions</Menu.Trigger>
    <Menu.Portal><Menu.Positioner><Menu.Popup>
      <Menu.Item onClick={called}>Archive</Menu.Item><Menu.Item onClick={called}>Remove</Menu.Item>
    </Menu.Popup></Menu.Positioner></Menu.Portal>
  </Menu.Root>)
  const result = await createAgent().act({ steps: [{ ref: "Actions", action: "press", args: ["Missing"] }] })
  expect(result.error).toEqual({ step: 0, message: 'No button "Missing" in c1. Buttons: Archive, Remove.' })
  expect(changed.mock.calls.map(call => call[0])).toEqual([true, false])
  expect(called).not.toHaveBeenCalled()
  expect(document.querySelector("[role=menu]")).toBeNull()
})

test("closes a menu opened to find its already-selected radio item", async () => {
  const changed = vi.fn()
  const selected = vi.fn()
  mount(<Menu.Root onOpenChange={changed}><Menu.Trigger>Actions</Menu.Trigger>
    <Menu.Portal><Menu.Positioner><Menu.Popup>
      <Menu.RadioGroup value="one" onValueChange={selected}>
        <Menu.RadioItem value="one">One</Menu.RadioItem><Menu.RadioItem value="two">Two</Menu.RadioItem>
      </Menu.RadioGroup>
    </Menu.Popup></Menu.Positioner></Menu.Portal>
  </Menu.Root>)
  const result = await createAgent().act({ steps: [{ ref: "Actions", action: "press", args: ["One"] }] })
  expect(result.steps).toEqual([{ ref: "c1", step: 0 }])
  expect(changed.mock.calls.map(call => call[0])).toEqual([true, false])
  expect(selected).not.toHaveBeenCalled()
  expect(document.querySelector("[role=menu]")).toBeNull()
})

test("refuses a matched button that disappears while the request is approved", async () => {
  const { popup, callbacks } = openMenu(["Remove"])
  const allow = vi.fn(() => { get(popup, "button").remove(); return true })
  const result = await createAgent({ allow }).act({ steps: [{ ref: "Actions", action: "press", args: ["Remove"] }] })
  expect(result.error).toEqual({ step: 0, message: "c1 isn't available to agents now." })
  expect(allow).toHaveBeenCalledTimes(1)
  expect(callbacks[0]).not.toHaveBeenCalled()
  popup.remove()
})

test("pressing an accordion item's scoped label opens it on its holder", async () => {
  const root = mount(<section aria-label="Settings">
    <Accordion.Root><Accordion.Item value="notes">
      <Accordion.Header><Accordion.Trigger>Notes</Accordion.Trigger></Accordion.Header>
      <Accordion.Panel>More information</Accordion.Panel>
    </Accordion.Item></Accordion.Root>
  </section>)
  const agent = createAgent()
  const result = await agent.act({ steps: [{ ref: "Settings > Notes", action: "press" }] })
  expect(result.steps).toMatchObject([{ ref: "c1", changes: [{ component: "accordion", key: "value", value: ["Notes"] }] }])
  expect(get(root, "button").getAttribute("aria-expanded")).toBe("true")
  expect((await agent.act({ steps: [{ ref: "Notes", action: "close" }] })).ok).toBe(true)
})

test("retries a button that arrives in an open popup without clicking the owner", async () => {
  const { root, popup } = openMenu([])
  const trigger = vi.fn()
  get(root, "[aria-haspopup=menu]").onclick = trigger
  const start = document.createElement("button")
  start.textContent = "Start"
  root.prepend(start)
  const click = vi.fn()
  start.onclick = async () => {
    for (let pair = 0; pair < 8; pair++) await frames()
    const item = document.createElement("button")
    item.textContent = "Continue"
    item.onclick = () => { click(); popup.remove() }
    popup.append(item)
  }
  const result = await createAgent().act({ steps: [
    { ref: "Start", action: "press" },
    { ref: "Actions", action: "press", args: ["Continue"] },
  ] })
  expect(result.steps).toMatchObject([
    { ref: "c1", result: 'Pressed "Start".' },
    { ref: "c2", result: 'Pressed "Continue". c2 is closed now.' },
  ])
  expect(trigger).not.toHaveBeenCalled()
  expect(click).toHaveBeenCalledTimes(1)
  expect(popup.isConnected).toBe(false)
})

test("redacts the button text in a successful press of a private owner", async () => {
  const root = html('<div role="dialog" aria-label="Details" autocomplete="cc-name"><button>CANARY-ITEM</button></div>')
  const popup = get(root, "[role=dialog]")
  get(popup, "button").onclick = () => popup.remove()
  const result = await createAgent().act({ steps: [{ ref: "Details", action: "press", args: ["CANARY-ITEM"] }] })
  expect(result.steps).toMatchObject([{ ref: "c1", result: 'Pressed "[redacted]". c1 is closed now.' }])
})

test("reports that a missing popup cannot be closed", async () => {
  const { root, popup } = openMenu([])
  get(root, "[aria-haspopup=menu]").setAttribute("aria-expanded", "true")
  popup.remove()
  const result = await createAgent().act({ steps: [{ ref: "Actions", action: "setOpen", args: [false] }] })
  expect(result.error).toEqual({ step: 0, message: "c1 isn't available to agents now." })
})

test("reports an owner removed while waiting for a late button", async () => {
  const { root } = openMenu([])
  const start = document.createElement("button")
  start.textContent = "Start"
  root.prepend(start)
  start.onclick = async () => {
    for (let pair = 0; pair < 8; pair++) await frames()
    get(root, "[role=menu]").remove()
    get(root, "[aria-haspopup=menu]").remove()
  }
  const result = await createAgent().act({ steps: [
    { ref: "Start", action: "press" },
    { ref: "Actions", action: "press", args: ["Continue"] },
  ] })
  expect(result.error).toEqual({ step: 1, message: "c2 isn't available to agents now. The steps before this one stay done." })
  expect(result.steps).toEqual([{ ref: "c1", step: 0, result: 'Pressed "Start".' }])
})

test("reports a remounted radio button as checked and ignores a different group's private confirmation", async () => {
  const { popup } = openMenu([])
  popup.innerHTML = '<button role="menuitemradio" aria-checked="false">New</button>' +
    '<button role="menuitemradio" aria-checked="true" data-agent-confirm="Deselect Old">Old</button>' +
    '<div role="group"><button role="menuitemradio" aria-checked="true" data-agent-confirm="Keep selection">Other</button></div>'
  const old = get(popup, ':scope > button:nth-child(2)')
  const next = get(popup, ':scope > button')
  const replacement = next.cloneNode(true) as HTMLElement
  replacement.setAttribute("aria-checked", "true")
  next.onclick = () => { old.setAttribute("aria-checked", "false"); next.replaceWith(replacement) }
  const allow = vi.fn(() => true)
  const result = await createAgent({ allow }).act({ steps: [{ ref: "Actions", action: "press", args: ["New"] }] })
  expect(result.steps).toMatchObject([{ ref: "c1", result: 'Pressed "New".' }])
  expect(allow).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ confirm: "Deselect Old" }), expect.any(Object))
  expect(next.isConnected).toBe(false)
  expect(replacement.isConnected).toBe(true)
  expect(get(popup, "[role=group] button").getAttribute("aria-checked")).toBe("true")
  popup.remove()
})
