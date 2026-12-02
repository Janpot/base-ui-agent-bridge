import { Accordion } from "@base-ui/react/accordion"
import { Dialog } from "@base-ui/react/dialog"
import { Menu } from "@base-ui/react/menu"
import { NavigationMenu } from "@base-ui/react/navigation-menu"
import { Select } from "@base-ui/react/select"
import { Tabs } from "@base-ui/react/tabs"
import { useState } from "react"
import { expect, test, vi } from "vitest"
import { createAgent } from "../src"
import { escape, frames, until } from "../src/dom"
import { get, html, mount } from "./fixtures/dom"
import { components } from "./fixtures/components"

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

test("a scoped checkbox sets the state through its closed menu and asks for the actual press", async () => {
  const changed = vi.fn()
  function DisplayOptions() {
    const [checked, setChecked] = useState(true)
    return <Menu.Root>
      <Menu.Trigger>Display options</Menu.Trigger>
      <Menu.Portal><Menu.Positioner><Menu.Popup>
        <Menu.CheckboxItem checked={checked} closeOnClick onCheckedChange={next => {
          changed(next)
          setChecked(next)
        }}>Vendor shipments</Menu.CheckboxItem>
      </Menu.Popup></Menu.Positioner></Menu.Portal>
    </Menu.Root>
  }
  mount(<DisplayOptions />)
  const allow = vi.fn(() => true)
  const agent = createAgent({ allow })
  const step = { ref: "Display options > Vendor", action: "setChecked", args: [false] }
  const result = await agent.act({ steps: [step] })
  expect(result.error).toBeUndefined()
  expect(result.steps[0]?.result).toBe('Pressed "Vendor shipments", after opening c1. c1 is closed now.')
  expect(allow).toHaveBeenLastCalledWith({
    ref: "c1", component: "menu", label: "Display options", action: "press", args: ["Vendor shipments"],
  }, expect.anything())
  expect((await agent.act({ steps: [step] })).ok).toBe(true)
  expect(changed).toHaveBeenCalledTimes(1)
  expect(changed.mock.calls[0][0]).toBe(false)
  expect(agent.snapshot()[0].open).toBe(false)
})

test.each(["setValue", "setChecked"])("a scoped radio accepts %s and stays open when designed to", async action => {
  const changed = vi.fn()
  mount(<Menu.Root>
    <Menu.Trigger>Colors</Menu.Trigger>
    <Menu.Portal><Menu.Positioner><Menu.Popup>
      <Menu.RadioGroup defaultValue="blue" onValueChange={changed}>
        <Menu.RadioItem value="blue">Blue</Menu.RadioItem>
        <Menu.RadioItem value="red" closeOnClick={false}>Red</Menu.RadioItem>
      </Menu.RadioGroup>
    </Menu.Popup></Menu.Positioner></Menu.Portal>
  </Menu.Root>)
  const agent = createAgent()
  const args = action === "setChecked" ? [true] : ["rÉd"]
  expect((await agent.act({ steps: [{ ref: "Colors > Red", action, args }] })).ok).toBe(true)
  expect((await agent.act({ steps: [{ ref: "Colors > Red", action: "setChecked", args: [false] }] })).ok).toBe(false)
  expect(changed).toHaveBeenCalledTimes(1)
  expect(changed.mock.calls[0][0]).toBe("red")
  expect(agent.snapshot()[0].open).toBe(true)
})

test("a scoped dialog opens only when no live section resolves the button", async () => {
  const closed = vi.fn()
  const live = vi.fn()
  const root = mount(<>
    <section aria-label="Settings"><button onClick={live}>Done</button></section>
    <Dialog.Root><Dialog.Trigger>Settings</Dialog.Trigger>
      <Dialog.Portal><Dialog.Popup style={{ position: "fixed", left: 20, top: 20 }}>
        <Dialog.Title>Details</Dialog.Title><Dialog.Close onClick={closed}>Done</Dialog.Close>
      </Dialog.Popup></Dialog.Portal>
    </Dialog.Root>
  </>)
  const agent = createAgent()
  const step = { ref: "Settings > Done", action: "press" }
  expect((await agent.act({ steps: [step] })).ok).toBe(true)
  expect(live).toHaveBeenCalledTimes(1)
  expect(closed).not.toHaveBeenCalled()
  get(root, "section").hidden = true
  expect((await agent.act({ steps: [step] })).steps[0]?.result).toBe('Pressed "Done", after opening c2. c2 is closed now.')
  expect(closed).toHaveBeenCalledTimes(1)
})

test("a scoped popup names both matching owners before opening either", async () => {
  const changed = vi.fn()
  mount(<>
    {["Account options", "Display options"].map(label => <Menu.Root key={label} onOpenChange={changed}>
      <Menu.Trigger>{label}</Menu.Trigger>
      <Menu.Portal><Menu.Positioner><Menu.Popup><Menu.Item>Run</Menu.Item></Menu.Popup></Menu.Positioner></Menu.Portal>
    </Menu.Root>)}
  </>)
  const result = await createAgent().act({ steps: [{ ref: "options > Run", action: "press" }] })
  expect(result.error?.message).toContain("c1 Account options, c2 Display options")
  expect(changed).not.toHaveBeenCalled()
})

test("a scoped popup names both matching buttons and cleans up its own opening", async () => {
  const changed = vi.fn()
  mount(<Menu.Root onOpenChange={changed}>
    <Menu.Trigger>Display</Menu.Trigger>
    <Menu.Portal><Menu.Positioner><Menu.Popup>
      <Menu.Item>Vendor shipments</Menu.Item><Menu.Item>Vendor orders</Menu.Item>
    </Menu.Popup></Menu.Positioner></Menu.Portal>
  </Menu.Root>)
  const agent = createAgent()
  const result = await agent.act({ steps: [{ ref: "Display > Vendor", action: "press" }] })
  expect(result.error?.message).toContain("Vendor shipments, Vendor orders")
  expect(changed.mock.calls.map(([open]) => open)).toEqual([true, false])
  expect(agent.snapshot()[0].open).toBe(false)
})

test("a scoped secret popup requires the exact button label and redacts its result", async () => {
  const click = vi.fn()
  const root = mount(<Menu.Root>
    <Menu.Trigger>Display</Menu.Trigger>
    <Menu.Portal><Menu.Positioner><Menu.Popup>
      <Menu.Item onClick={click}>Vendor CANARY-ITEM</Menu.Item>
    </Menu.Popup></Menu.Positioner></Menu.Portal>
  </Menu.Root>)
  get(root, "button").setAttribute("autocomplete", "cc-name")
  const agent = createAgent()
  const press = (name: string) => agent.act({ steps: [{ ref: `Display > ${name}`, action: "press" }] })
  const miss = await press("Vendor")
  expect(miss.error?.message).toBe("No matching button in c1.")
  expect(click).not.toHaveBeenCalled()
  const result = await press("Vendor CANARY-ITEM")
  expect(result.ok).toBe(true)
  expect(click).toHaveBeenCalledTimes(1)
  expect(JSON.stringify({ miss, result })).not.toContain("CANARY")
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


test("a scoped setValue rejects an argument that differs from the named radio item", async () => {
  const changed = vi.fn()
  mount(<Menu.Root>
    <Menu.Trigger>View</Menu.Trigger>
    <Menu.Portal><Menu.Positioner><Menu.Popup>
      <Menu.RadioGroup defaultValue="old" onValueChange={changed}>
        <Menu.RadioItem value="new">Sort newest first</Menu.RadioItem>
        <Menu.RadioItem value="old">Oldest first</Menu.RadioItem>
      </Menu.RadioGroup>
    </Menu.Popup></Menu.Positioner></Menu.Portal>
  </Menu.Root>)
  const agent = createAgent()
  const result = await agent.act({ steps: [{ ref: "View > Sort", action: "setValue", args: ["Oldest first"] }] })
  expect(result.error?.message).toBe('No item "Oldest first" in View (c1). Its items: Sort newest first, Oldest first.')
  const missing = await agent.act({ steps: [{ ref: "View > Random", action: "setValue", args: ["Random"] }] })
  expect(missing.error?.message).toBe('No item "Random" in View (c1). Its items: Sort newest first, Oldest first.')
  expect(changed).not.toHaveBeenCalled()
  expect(agent.snapshot()[0].open).toBe(false)
})

test("a scoped setValue can select a radio item without an argument", async () => {
  const changed = vi.fn()
  mount(<Menu.Root>
    <Menu.Trigger>View</Menu.Trigger>
    <Menu.Portal><Menu.Positioner><Menu.Popup>
      <Menu.RadioGroup defaultValue="old" onValueChange={changed}>
        <Menu.RadioItem value="new">Newest first</Menu.RadioItem><Menu.RadioItem value="old">Oldest first</Menu.RadioItem>
      </Menu.RadioGroup>
    </Menu.Popup></Menu.Positioner></Menu.Portal>
  </Menu.Root>)
  expect((await createAgent().act({ steps: [{ ref: "View > Newest first", action: "setValue" }] })).ok).toBe(true)
  expect(changed).toHaveBeenCalledOnce()
})

test.each(["setChecked", "setValue", "press", "click"])("tracks earlier writes through a scoped menu %s only when setting an item", async action => {
  const save = vi.fn()
  let field: HTMLInputElement
  const undo = () => {
    field.value = ""
  }
  const root = mount(<>
    <input aria-label="Display name" /><button onClick={save}>Save</button>
    <Menu.Root modal={false}>
      <Menu.Trigger>View</Menu.Trigger>
      <Menu.Portal><Menu.Positioner><Menu.Popup>
        <Menu.CheckboxItem onCheckedChange={undo}>Compact</Menu.CheckboxItem>
        <Menu.RadioGroup defaultValue="grid" onValueChange={undo}>
          <Menu.RadioItem value="grid">Grid</Menu.RadioItem><Menu.RadioItem value="list">List</Menu.RadioItem>
        </Menu.RadioGroup>
      </Menu.Popup></Menu.Positioner></Menu.Portal>
    </Menu.Root>
  </>)
  field = get(root, "input") as HTMLInputElement
  const set = action === "setChecked" || action === "setValue"
  const result = await createAgent().act({ steps: [
    { ref: "Display name", action: "setValue", args: ["Acme"] },
    { ref: action === "setValue" ? "View > List" : "View > Compact", action,
      args: action === "setValue" ? ["List"] : action === "setChecked" ? [true] : [] },
    { ref: "Save", action: "press" },
  ] })
  if (set) {
    expect(result.error).toMatchObject({ step: 0, message: expect.stringContaining("The change to Display name") })
    expect(save).not.toHaveBeenCalled()
  } else {
    expect(result.ok).toBe(true)
    expect(save).toHaveBeenCalledOnce()
  }
})


test.each([["View >", "press"], ["> Item", "press"], ["View > Item", "clear"]])(
  "does not open a scoped owner for %s with %s", async (ref, action) => {
    const opened = vi.fn()
    mount(<Menu.Root onOpenChange={opened}>
      <Menu.Trigger>View</Menu.Trigger>
      <Menu.Portal><Menu.Positioner><Menu.Popup><Menu.Item>Item</Menu.Item></Menu.Popup></Menu.Positioner></Menu.Portal>
    </Menu.Root>)
    expect((await createAgent().act({ steps: [{ ref, action }] })).ok).toBe(false)
    expect(opened).not.toHaveBeenCalled()
  },
)

test.each([
  "plain link", "current URL", "location.assign in a handler", "location.replace in a handler",
  "location.assign from a 50 ms timer", "async preventDefault", "stopPropagation", "stopImmediatePropagation",
])("cancels cross-document navigation from a %s", async kind => {
  const before = location.href
  const root = html('<form><a>Read guide</a></form>')
  const link = get(root, "a") as HTMLAnchorElement
  const elsewhere = new URL("/bridge-link-canary", before).href
  link.href = kind === "current URL" ? before : elsewhere
  const stop = (event: Event) => event.stopImmediatePropagation()
  if (kind === "stopImmediatePropagation") window.addEventListener("click", stop)
  const listen = vi.fn<(event: NavigateEvent) => void>()
  navigation.addEventListener("navigate", listen)
  switch (kind) {
    case "location.assign in a handler":
      link.onclick = event => { event.preventDefault(); location.assign(elsewhere) }
      break
    case "location.replace in a handler":
      link.onclick = event => { event.preventDefault(); location.replace(elsewhere) }
      break
    case "location.assign from a 50 ms timer":
      link.onclick = event => { event.preventDefault(); setTimeout(() => location.assign(elsewhere), 50) }
      break
    case "async preventDefault":
      link.onclick = event => { setTimeout(() => event.preventDefault(), 0) }
      break
    case "stopPropagation":
      link.onclick = event => event.stopPropagation()
      break
  }
  try {
    const agent = createAgent()
    const result = await agent.act({ steps: [{ ref: "Read guide", action: "press" }] })
    expect(result).toMatchObject({
      ok: false, error: { step: 0, message: '"Read guide" leaves this page. Ask the person to open it.' }, steps: [],
    })
    expect(location.href).toBe(before)
    expect(root.isConnected).toBe(true)
    expect(listen).toHaveBeenCalledTimes(1)
    expect(listen.mock.calls[0][0]).toMatchObject({ destination: { sameDocument: false }, cancelable: true, defaultPrevented: true })
    expect(JSON.stringify([agent.snapshot(), await agent.query({ kind: "link" }), await agent.query({ text: "guide" }),
      await agent.query({ closed: true }), result])).not.toContain("bridge-link-canary")
  } finally {
    navigation.removeEventListener("navigate", listen)
    window.removeEventListener("click", stop)
  }
})

test.each([
  'href="#guide" target="_blank"', 'href="#guide" target="_top"', 'href="#guide" download',
  'href="javascript:void(0)"', 'href="mailto:help@example.test"', 'href="tel:123"', 'href="https://["',
])("refuses a link before its click for %s", async attributes => {
  const root = html(`<a ${attributes}>Read guide</a>`)
  const click = vi.fn((event: Event) => event.preventDefault())
  get(root, "a").addEventListener("click", click)
  const result = await createAgent().act({ steps: [{ ref: "Read guide", action: "press" }] })
  expect(result.error?.message).toBe('"Read guide" leaves this page. Ask the person to open it.')
  expect(click).not.toHaveBeenCalled()
})

test.each([
  ["", 'target="_blank"'], ["", "download"], ['target="_top"', 'target="_self"'], ["download", ""],
])("checks both the matched role link and its backing anchor (%s, %s)", async (anchor, link) => {
  const root = html(`<a href="#guide" aria-label="Guide index" ${anchor}><span role="link" ${link}>Read guide</span></a>`)
  const clicked = vi.fn((event: Event) => event.preventDefault())
  get(root, "[role=link]").addEventListener("click", clicked)
  await expect(createAgent().act({ steps: [{ ref: "Read guide", action: "press" }] })).resolves.toMatchObject({
    ok: false, error: { message: '"Read guide" leaves this page. Ask the person to open it.' },
  })
  expect(clicked).not.toHaveBeenCalled()
})

test("refuses an inherited base target before clicking a link", async () => {
  const base = document.createElement("base")
  base.target = "_blank"
  document.head.append(base)
  const root = html('<a href="#guide">Read guide</a> <a href="#guide" target="_self" aria-label="Open guide here"><span role="link">Nested guide</span></a>')
  const click = vi.fn((event: Event) => event.preventDefault())
  root.addEventListener("click", click)
  const agent = createAgent()
  try {
    expect(await agent.act({ steps: [{ ref: "Read guide", action: "press" }] })).toMatchObject({ ok: false })
    expect(click).not.toHaveBeenCalled()
    expect(await agent.act({ steps: [{ ref: "Open guide here", action: "press" }] })).toMatchObject({ ok: true })
    expect(await agent.act({ steps: [{ ref: "Nested guide", action: "press" }] })).toMatchObject({ ok: true })
    expect(click).toHaveBeenCalledTimes(2)
  } finally {
    base.remove()
  }
})

test("allows a bare fragment inside a form without submitting or firing beforeunload", async () => {
  const root = html('<form><a href="#">Read guide</a></form>')
  const submit = vi.fn((event: Event) => event.preventDefault())
  const unload = vi.fn((event: Event) => event.preventDefault())
  const listened = vi.fn<(event: NavigateEvent) => void>()
  const clicked = vi.fn()
  get(root, "form").addEventListener("submit", submit)
  get(root, "a").addEventListener("click", clicked)
  window.addEventListener("beforeunload", unload)
  navigation.addEventListener("navigate", listened)
  const before = location.href
  try {
    await expect(createAgent().act({ steps: [{ ref: "Read guide", action: "press" }] })).resolves.toMatchObject({ ok: true })
    expect(location.href).toBe(before.split("#")[0] + "#")
    expect(listened.mock.calls[0][0]).toMatchObject({ destination: { sameDocument: true }, cancelable: true, defaultPrevented: false })
    expect(clicked).toHaveBeenCalledTimes(1)
    expect(submit).not.toHaveBeenCalled()
    expect(unload).not.toHaveBeenCalled()
  } finally {
    navigation.removeEventListener("navigate", listened)
    window.removeEventListener("beforeunload", unload)
    history.replaceState(null, "", before)
  }
})

test("follows a pushState router link then presses a control mounted by that route", async () => {
  const before = location.href
  const saved = vi.fn()
  const listen = vi.fn<(event: NavigateEvent) => void>()
  mount(<a href="#billing" onClick={event => {
    event.preventDefault()
    history.pushState(null, "", "#billing")
    setTimeout(() => get(document, "#new-route").append(Object.assign(document.createElement("button"), {
      textContent: "Save billing", onclick: saved,
    })), 550)
  }}>Billing</a>)
  html('<div id="new-route"></div>')
  navigation.addEventListener("navigate", listen)
  try {
    await expect(createAgent().act({ steps: [{ ref: "Billing", action: "press" }, { ref: "Save billing", action: "press" }] }))
      .resolves.toMatchObject({ ok: true })
    expect(saved).toHaveBeenCalledTimes(1)
    expect(location.hash).toBe("#billing")
    expect(listen.mock.calls[0][0]).toMatchObject({ destination: { sameDocument: true }, cancelable: true, defaultPrevented: false })
  } finally {
    navigation.removeEventListener("navigate", listen)
    history.replaceState(null, "", before)
  }
})

test("allows a same-document history traversal from a link handler", async () => {
  const before = location.href
  const root = html('<a href="#ignored">Previous section</a>')
  history.pushState(null, "", "#old-section")
  history.pushState(null, "", "#new-section")
  get(root, "a").onclick = event => { event.preventDefault(); history.back() }
  const listen = vi.fn<(event: NavigateEvent) => void>()
  navigation.addEventListener("navigate", listen)
  try {
    await expect(createAgent().act({ steps: [{ ref: "Previous section", action: "press" }] })).resolves.toMatchObject({ ok: true })
    expect(location.hash).toBe("#old-section")
    expect(listen.mock.calls[0][0]).toMatchObject({ navigationType: "traverse", destination: { sameDocument: true }, defaultPrevented: false })
  } finally {
    navigation.removeEventListener("navigate", listen)
    history.replaceState(null, "", before)
  }
})

test("presses only hash-only links when the Navigation API is unavailable", async () => {
  const before = location.href
  const root = html('<a href="/bridge-other">Other page</a> <a href="#local-guide">Local guide</a>')
  const click = vi.fn()
  get(root, "a").onclick = event => { event.preventDefault(); click() }
  vi.stubGlobal("navigation", undefined)
  try {
    const agent = createAgent()
    await expect(agent.act({ steps: [{ ref: "Other page", action: "press" }] })).resolves.toMatchObject({
      ok: false, error: { message: '"Other page" leaves this page. Ask the person to open it.' },
    })
    expect(click).not.toHaveBeenCalled()
    await expect(agent.act({ steps: [{ ref: "Local guide", action: "press" }] })).resolves.toMatchObject({ ok: true })
    expect(location.hash).toBe("#local-guide")
  } finally {
    vi.unstubAllGlobals()
    history.replaceState(null, "", before)
  }
})

test.each(["throwing", "dispatching no event"])("removes the link navigation listener after a click %s", async outcome => {
  html('<a href="#local-guide">Local guide</a>')
  const add = vi.spyOn(navigation, "addEventListener")
  const remove = vi.spyOn(navigation, "removeEventListener")
  const click = vi.spyOn(HTMLElement.prototype, "click").mockImplementation(() => {
    if (outcome === "throwing") throw new Error("Click failed")
  })
  try {
    const result = await createAgent().act({ steps: [{ ref: "Local guide", action: "press" }] })
    if (outcome === "throwing") expect(result.error?.message).toBe("Click failed")
    else expect(result.ok).toBe(true)
    expect(click).toHaveBeenCalledTimes(1)
    const listener = add.mock.calls.find(([type]) => type === "navigate")
    expect(listener).toBeDefined()
    expect(remove).toHaveBeenCalledWith(...listener!)
  } finally {
    click.mockRestore()
    add.mockRestore()
    remove.mockRestore()
  }
})

test("tries every live control tier before links and prefers exact link names", async () => {
  const root = html('<a href="#one">Apply</a> <button>Apply changes</button> <a href="#two">Guide index</a> <span role="link">Guide</span>')
  const clicked = vi.fn((event: Event) => event.preventDefault())
  root.addEventListener("click", clicked)
  const agent = createAgent()
  await expect(agent.act({ steps: [{ ref: "Apply", action: "press" }, { ref: "Guide", action: "press" },
    { ref: "index", action: "press" }] })).resolves.toMatchObject({ ok: true })
  expect(clicked.mock.calls.map(([event]) => (event.target as Element).textContent)).toEqual(["Apply changes", "Guide", "Guide index"])
  get(root, '[role="link"]').textContent = "Guide index"
  await expect(agent.act({ steps: [{ ref: "Guide index", action: "press" }] })).resolves.toMatchObject({
    ok: false, error: { message: expect.stringMatching(/names 2 components: .*l2.*l3/) },
  })
})

test("retires prior writes after pressing a link", async () => {
  const root = html('<input aria-label="Draft"><a href="#review">Review</a>')
  const field = get(root, "input") as HTMLInputElement
  get(root, "a").onclick = event => {
    event.preventDefault()
    field.value = ""
  }
  await expect(createAgent().act({ steps: [
    { ref: "Draft", action: "setValue", args: ["Text"] }, { ref: "Review", action: "press" },
  ] })).resolves.toMatchObject({ ok: true, values: { "c1 Draft": "" } })
})

test("guards links pressed through an open popup's buttons", async () => {
  const root = html('<div role="dialog" aria-label="Help"><a href="/bridge-link-canary">Read guide</a></div>')
  const linkPress = vi.fn()
  get(root, "a").addEventListener("click", linkPress)
  const agent = createAgent()
  expect(agent.snapshot()).toMatchObject([{ component: "dialog", buttons: ["Read guide"] }])
  await expect(agent.act({ steps: [{ ref: "Help", action: "press", args: ["Read guide"] }] })).resolves.toMatchObject({
    ok: false, error: { message: '"Read guide" leaves this page. Ask the person to open it.' },
  })
  expect(linkPress).toHaveBeenCalledTimes(1)
  expect(root.isConnected).toBe(true)
})

test("keeps an existing popup button ahead of a same-name link", async () => {
  const root = html('<div role="dialog" aria-label="Help"><button>Read guide</button> <a href="#guide">Read guide</a></div>')
  const pressed = vi.fn()
  const followed = vi.fn((event: Event) => event.preventDefault())
  get(root, "button").addEventListener("click", pressed)
  get(root, "a").addEventListener("click", followed)
  const agent = createAgent()
  await expect(agent.act({ steps: [{ ref: "Read guide", action: "press" }] })).resolves.toMatchObject({ ok: true })
  expect(pressed).toHaveBeenCalledOnce()
  expect(followed).not.toHaveBeenCalled()
})

test("a section-scoped link press retains the matched link", async () => {
  const root = html('<div role="dialog" aria-label="Settings"><section aria-label="Docs"><a href="#help">Help</a></section><section aria-label="Actions"><button>Help</button></section></div>')
  const followed = vi.fn((event: Event) => event.preventDefault())
  const pressed = vi.fn()
  get(root, "a").onclick = followed
  get(root, "button").onclick = pressed
  const result = await createAgent().act({ steps: [{ ref: "Docs > Help", action: "press" }] })
  expect(result.ok).toBe(true)
  expect(followed).toHaveBeenCalledOnce()
  expect(pressed).not.toHaveBeenCalled()
})

test.each([false, true])("a button revealed inside an open dialog beats a partial link match (tab stays open: %s)", async keepOpen => {
  const followed = vi.fn((event: { preventDefault(): void }) => event.preventDefault())
  const pressed = vi.fn()
  const root = mount(<div role="dialog" aria-label="Tools"><a href="#guide" onClick={followed}>Export guide</a>
    <Tabs.Root defaultValue="general" onValueChange={value => {
      if (keepOpen && value === "data") get(root, "#tools-general").setAttribute("data-agent-confirm", "Stay on Data")
    }}>
      <Tabs.List aria-label="Topics"><Tabs.Tab value="general" id="tools-general">General</Tabs.Tab><Tabs.Tab value="data">Data</Tabs.Tab></Tabs.List>
      <Tabs.Panel value="general">Summary</Tabs.Panel>
      <Tabs.Panel value="data"><button onClick={pressed}>Export</button></Tabs.Panel>
    </Tabs.Root>
  </div>)
  const result = await createAgent().act({ steps: [{ ref: "Export", action: "press" }] })
  expect(result.ok).toBe(true)
  expect(pressed).toHaveBeenCalledOnce()
  expect(followed).not.toHaveBeenCalled()
})

test.each(["present", "missing at replay", "hidden at approval"])("replays the scoped Guide link and restores on a miss (%s)", async mode => {
  const other = vi.fn((event: { preventDefault(): void }) => event.preventDefault())
  const followed = vi.fn((event: { preventDefault(): void }) => event.preventDefault())
  const allow = vi.fn()
  function Help() {
    const [tab, setTab] = useState("general")
    return <div role="dialog" aria-label="Help"><a href="#main" onClick={other}>Guide</a>
      <Tabs.Root value={tab} onValueChange={setTab}>
        <Tabs.List aria-label="Topics"><Tabs.Tab value="general">General</Tabs.Tab><Tabs.Tab value="more">More</Tabs.Tab></Tabs.List>
        <Tabs.Panel value="general">Summary</Tabs.Panel>
        <Tabs.Panel value="more">{mode !== "missing at replay" || allow.mock.calls.length < 2
          ? <a href="#other" onClick={followed}>Guide</a> : "Unavailable"}</Tabs.Panel>
      </Tabs.Root>
    </div>
  }
  const root = mount(<Help />)
  const result = await createAgent({ allow: step => {
    allow()
    if (mode === "hidden at approval" && step.action === "press") get(root, 'a[href="#other"]').setAttribute("data-agent-hidden", "")
    return true
  } }).act({ steps: [{ ref: "More > Guide", action: "press" }] })
  const present = mode === "present"
  expect(result.ok).toBe(present)
  expect(get(root, '[role=tab][aria-selected=true]').textContent).toBe(present ? "More" : "General")
  expect(followed).toHaveBeenCalledTimes(present ? 1 : 0)
  expect(other).not.toHaveBeenCalled()
})

test.each([false, true])("re-resolves a link that moves out of scope during approval (replacement: %s)", async replacement => {
  const wrong = vi.fn(), right = vi.fn()
  const root = mount(<Dialog.Root defaultOpen modal={false}>
    <Dialog.Portal><Dialog.Popup aria-label="Pages">
      <section aria-label="Docs"><a href="#help" onClick={event => {
        event.preventDefault()
        wrong()
      }}>Help</a></section>
      <section aria-label="Billing" />
    </Dialog.Popup></Dialog.Portal>
  </Dialog.Root>)
  const link = get(root.ownerDocument, 'a[href="#help"]')
  const allow = vi.fn(() => true).mockImplementationOnce(() => {
    const docs = get(root.ownerDocument, '[aria-label="Docs"]')
    get(root.ownerDocument, '[aria-label="Billing"]').append(link)
    link.setAttribute("href", "#billing")
    if (replacement) {
      const help = document.createElement("a")
      help.href = "#help"
      help.textContent = "Help"
      help.onclick = event => {
        event.preventDefault()
        right()
      }
      docs.append(help)
    }
    return true
  })
  const result = await createAgent({ allow }).act({ steps: [{ ref: "Docs > Help", action: "press" }] })
  expect(result.ok).toBe(replacement)
  expect(wrong).not.toHaveBeenCalled()
  expect(right).toHaveBeenCalledTimes(replacement ? 1 : 0)
  expect(allow).toHaveBeenCalledTimes(replacement ? 2 : 1)
})

test("re-resolves scope when a link's popup owner changes name during approval", async () => {
  const followed = vi.fn((event: { preventDefault(): void }) => event.preventDefault())
  mount(<Dialog.Root defaultOpen modal={false}>
    <Dialog.Portal><Dialog.Popup aria-label="Docs"><a href="#help" onClick={followed}>Help</a></Dialog.Popup></Dialog.Portal>
  </Dialog.Root>)
  const result = await createAgent({ allow: () => {
    get(document, '[role="dialog"]').setAttribute("aria-label", "Billing")
    return true
  } }).act({ steps: [{ ref: "Docs > Help", action: "press" }] })
  expect(result).toMatchObject({ ok: false, steps: [], error: { message: expect.stringContaining('No "Help" in a section or tab named like "Docs".') } })
  expect(followed).not.toHaveBeenCalled()
})

test("refuses a matched scoped link removed while waiting for approval", async () => {
  const root = html('<div role="dialog" aria-label="Settings"><section aria-label="Docs"><a href="#help">Help</a></section><button>Help</button></div>')
  const pressed = vi.fn()
  get(root, "button").onclick = pressed
  const allow = () => {
    const link = root.querySelector("a")
    link?.replaceWith(link.cloneNode(true))
    return true
  }
  const result = await createAgent({ allow }).act({ steps: [{ ref: "Docs > Help", action: "press" }] })
  expect(result.ok).toBe(false)
  expect(pressed).not.toHaveBeenCalled()
})

test("refuses a standalone link that becomes a button while waiting for approval", async () => {
  const root = html('<a href="#help">Help</a>')
  const link = get(root, "a")
  const clicked = vi.fn((event: Event) => event.preventDefault())
  link.onclick = clicked
  const allow = () => {
    link.setAttribute("role", "button")
    return true
  }
  const result = await createAgent({ allow }).act({ steps: [{ ref: "Help", action: "press" }] })
  expect(result.ok).toBe(false)
  expect(clicked).not.toHaveBeenCalled()
})

test("presses a link named exactly ahead of a popup button that only contains the words", async () => {
  const root = html('<div role="dialog" aria-label="Help"><button>Read guide</button> <a href="#guide">Guide</a></div>')
  const pressed = vi.fn()
  const followed = vi.fn((event: Event) => event.preventDefault())
  get(root, "button").addEventListener("click", pressed)
  get(root, "a").addEventListener("click", followed)
  await expect(createAgent().act({ steps: [{ ref: "Help", action: "press", args: ["Guide"] }] })).resolves.toMatchObject({ ok: true })
  expect(followed).toHaveBeenCalledOnce()
  expect(pressed).not.toHaveBeenCalled()
})

// Records whether the bridge cancelled the navigation before the test prevents it.
async function leaving(run: () => Promise<unknown>) {
  const before = location.href
  const cancelled: boolean[] = []
  const listen = (event: NavigateEvent) => {
    if (event.destination.sameDocument) return
    cancelled.push(event.defaultPrevented)
    if (event.cancelable) event.preventDefault()
  }
  const watch = () => {
    navigation.removeEventListener("navigate", listen)
    navigation.addEventListener("navigate", listen)
  }
  document.addEventListener("click", watch, true)
  try {
    const result = await run()
    return { result, cancelled }
  } finally {
    document.removeEventListener("click", watch, true)
    navigation.removeEventListener("navigate", listen)
    history.replaceState(null, "", before)
  }
}

test.each([
  { ref: "Rankings", action: "press", args: [] },
  { ref: "Site navigation", action: "setValue", args: ["Rankings"] },
])("cancels the navigation of a NavigationMenu trigger rendered as a link for $action", async step => {
  mount(<NavigationMenu.Root aria-label="Site navigation">
    <NavigationMenu.List>
      <NavigationMenu.Item value="rankings">
        <NavigationMenu.Trigger nativeButton={false} render={<a href="/bridge-link-canary" />}>Rankings</NavigationMenu.Trigger>
        <NavigationMenu.Content>Ranking links</NavigationMenu.Content>
      </NavigationMenu.Item>
    </NavigationMenu.List>
    <NavigationMenu.Portal><NavigationMenu.Positioner><NavigationMenu.Popup>
      <NavigationMenu.Viewport />
    </NavigationMenu.Popup></NavigationMenu.Positioner></NavigationMenu.Portal>
  </NavigationMenu.Root>)
  const { result, cancelled } = await leaving(() => createAgent().act({ steps: [step] }))
  expect(result).toMatchObject({
    ok: false, open: [{ label: "Site navigation", value: "Rankings", open: true }],
    error: { message: '"Rankings" leaves this page. Ask the person to open it. Part of this step already ran and was left in place.' },
  })
  expect(cancelled).toEqual([true])
  expect(JSON.stringify(result)).not.toContain("bridge-link-canary")
})

test.each([
  ["a button rendered as a link", '<a href="/bridge-link-canary" role="button">Open billing</a>', { ref: "Open billing", action: "press" }],
  ["a tab rendered as a link that never selects",
    '<div role="tablist" aria-label="Sections"><a role="tab" href="/bridge-link-canary" aria-selected="false">Billing</a></div>',
    { ref: "Sections", action: "setValue", args: ["Billing"] }],
])("cancels the navigation of %s and names it", async (_, markup, step) => {
  html(markup)
  const { result, cancelled } = await leaving(() => createAgent().act({ steps: [step] }))
  expect(result).toMatchObject({ ok: false, error: { message: expect.stringMatching(/^"(Open billing|Billing)" leaves this page\. Ask the person to open it\.$/) } })
  expect(cancelled).toEqual([true])
})

test("presses a button on a link that stays in the document, whatever its URL scheme", async () => {
  const root = html('<a href="javascript:void(0)" role="button">Expand</a> <a href="#details" role="button">Details</a>')
  const clicked = vi.fn()
  root.addEventListener("click", clicked)
  const { result, cancelled } = await leaving(() => createAgent().act({
    steps: [{ ref: "Expand", action: "press" }, { ref: "Details", action: "press" }],
  }))
  expect(result).toMatchObject({ ok: true })
  expect(clicked).toHaveBeenCalledTimes(2)
  expect(cancelled).toEqual([])
})

test("currently cancels a link that a Navigation API router would have handled in place", async () => {
  html('<a href="/bridge-app-route">Billing</a>')
  const handled = vi.fn()
  const route = (event: NavigateEvent) => {
    if (!event.destination.sameDocument) event.intercept({ handler: async () => handled() })
  }
  navigation.addEventListener("navigate", route)
  try {
    const { result, cancelled } = await leaving(() => createAgent().act({ steps: [{ ref: "Billing", action: "press" }] }))
    expect(result).toMatchObject({ ok: false, error: { message: '"Billing" leaves this page. Ask the person to open it.' } })
    expect(cancelled).toEqual([true])
    expect(handled).not.toHaveBeenCalled()
  } finally {
    navigation.removeEventListener("navigate", route)
  }
})

test("presses a NavigationMenu link in the item named by the ref", async () => {
  const changed = vi.fn(), docs = vi.fn(), products = vi.fn()
  mount(<NavigationMenu.Root aria-label="Site navigation" onValueChange={changed}>
    <NavigationMenu.List>
      <NavigationMenu.Item value="docs"><NavigationMenu.Trigger>Documentation</NavigationMenu.Trigger>
        <NavigationMenu.Content><NavigationMenu.Link href="#doc-overview" onClick={event => {
          event.preventDefault()
          docs()
        }}>Overview</NavigationMenu.Link></NavigationMenu.Content>
      </NavigationMenu.Item>
      <NavigationMenu.Item value="products"><NavigationMenu.Trigger>Products</NavigationMenu.Trigger>
        <NavigationMenu.Content><NavigationMenu.Link href="#prod-overview" onClick={event => {
          event.preventDefault()
          products()
        }}>Overview</NavigationMenu.Link></NavigationMenu.Content>
      </NavigationMenu.Item>
    </NavigationMenu.List>
    <NavigationMenu.Portal><NavigationMenu.Positioner><NavigationMenu.Popup>
      <NavigationMenu.Viewport />
    </NavigationMenu.Popup></NavigationMenu.Positioner></NavigationMenu.Portal>
  </NavigationMenu.Root>)
  const result = await createAgent().act({ steps: [{ ref: "Products", action: "press", args: ["Overview"] }] })
  expect(result).toMatchObject({ ok: true, steps: [{ result: 'Pressed "Overview", after opening c1.' }] })
  expect(changed.mock.calls.map(([value]) => value)).toEqual(["products"])
  expect(products).toHaveBeenCalledOnce()
  expect(docs).not.toHaveBeenCalled()
})

test("closes a NavigationMenu item it opened when the requested link is absent there", async () => {
  const changed = vi.fn()
  mount(components.navigationMenu(changed))
  const result = await createAgent().act({ steps: [{ ref: "Products", action: "press", args: ["API reference"] }] })
  expect(result).toMatchObject({ ok: false, error: { message: 'No button "API reference" in c1. Buttons: Product guide.' } })
  expect(result.open).toBeUndefined()
  expect(changed.mock.calls.map(([value]) => value)).toEqual(["products", null])
})

test("lists items when a press with text names a closed NavigationMenu itself", async () => {
  const changed = vi.fn()
  mount(components.navigationMenu(changed))
  const result = await createAgent().act({ steps: [{ ref: "Site navigation", action: "press", args: ["API reference"] }] })
  expect(result).toMatchObject({ ok: false, steps: [], error: { message: expect.stringContaining("Documentation, Products") } })
  expect(changed).not.toHaveBeenCalled()
})

test.each([false, true])("a NavigationMenu miss never opens an unrequested item (named item: %s)", async named => {
  const changed = vi.fn()
  function Site() {
    const [value, setValue] = useState<string | null>(null)
    return <NavigationMenu.Root aria-label="Site" value={value} onValueChange={(next, details) => {
      changed(next)
      if (next === null) details.cancel()
      else setValue(next)
    }}>
      <NavigationMenu.List>
        <NavigationMenu.Item value="docs"><NavigationMenu.Trigger>Documentation</NavigationMenu.Trigger>
          <NavigationMenu.Content><NavigationMenu.Link href="#guide">Guide</NavigationMenu.Link></NavigationMenu.Content>
        </NavigationMenu.Item>
        <NavigationMenu.Item value="billing"><NavigationMenu.Trigger>Billing</NavigationMenu.Trigger>
          <NavigationMenu.Content><NavigationMenu.Link href="#invoice">Invoices</NavigationMenu.Link></NavigationMenu.Content>
        </NavigationMenu.Item>
      </NavigationMenu.List>
      <NavigationMenu.Portal><NavigationMenu.Positioner><NavigationMenu.Popup>
        <NavigationMenu.Viewport />
      </NavigationMenu.Popup></NavigationMenu.Positioner></NavigationMenu.Portal>
    </NavigationMenu.Root>
  }
  mount(<Site />)
  const agent = createAgent()
  const step = named ? { ref: "Billing", action: "press", args: ["Missing"] } : { ref: "Site > Missing", action: "press" }
  const result = await agent.act({ steps: [step] })
  expect(result).toMatchObject({ ok: false, steps: [] })
  expect(changed.mock.calls.map(([value]) => value)).toEqual(named ? ["billing", null] : [])
  expect(agent.snapshot()[0]).toMatchObject({ open: named, value: named ? "Billing" : null })
  if (named) {
    expect(result.open).toMatchObject([{ label: "Site", value: "Billing", open: true }])
    expect(result.error?.message).toContain('"Billing" is still open.')
  } else {
    expect(result.open).toBeUndefined()
    expect(result.error?.message).toContain('No "Missing" in a section or tab named like "Site".')
  }
})

test("guards the link trigger while opening a NavigationMenu to press a content link", async () => {
  mount(<NavigationMenu.Root aria-label="Site navigation">
    <NavigationMenu.List><NavigationMenu.Item value="rankings">
      <NavigationMenu.Trigger nativeButton={false} render={<a href="/bridge-link-canary" />}>Rankings</NavigationMenu.Trigger>
      <NavigationMenu.Content><a href="#pricing">Pricing</a></NavigationMenu.Content>
    </NavigationMenu.Item></NavigationMenu.List>
    <NavigationMenu.Portal><NavigationMenu.Positioner><NavigationMenu.Popup>
      <NavigationMenu.Viewport />
    </NavigationMenu.Popup></NavigationMenu.Positioner></NavigationMenu.Portal>
  </NavigationMenu.Root>)
  const { result, cancelled } = await leaving(() =>
    createAgent().act({ steps: [{ ref: "Rankings", action: "press", args: ["Pricing"] }] }))
  expect(result).toMatchObject({
    ok: false, error: { message: '"Rankings" leaves this page. Ask the person to open it. Part of this step already ran and was left in place.' },
  })
  expect(cancelled).toEqual([true])
})

test.each([
  { ref: "Account", action: "press", args: ["Sign out"] },
  { ref: "Account", action: "setOpen", args: [true] },
  { ref: "Account > Sign out", action: "press" },
])("guards a popup trigger rendered as a link for $action on $ref", async step => {
  const signedOut = vi.fn()
  mount(<Menu.Root><Menu.Trigger nativeButton={false} render={<a href="/bridge-link-canary" />}>Account</Menu.Trigger>
    <Menu.Portal><Menu.Positioner><Menu.Popup><Menu.Item onClick={signedOut}>Sign out</Menu.Item></Menu.Popup></Menu.Positioner></Menu.Portal>
  </Menu.Root>)
  const { result, cancelled } = await leaving(() => createAgent().act({ steps: [step] }))
  expect(result).toMatchObject({
    ok: false, steps: [], open: [{ label: "Account", open: true }],
    error: { message: '"Account" leaves this page. Ask the person to open it. Part of this step already ran and was left in place.' },
  })
  expect(cancelled).toEqual([true])
  expect(signedOut).not.toHaveBeenCalled()
})

test("reports the menu left open when its setOpen trigger tries to navigate", async () => {
  let cancelled = false
  mount(<Menu.Root><Menu.Trigger nativeButton={false} render={<a href="#account" onClick={event => {
    event.preventDefault()
    const navigate = new Event("navigate", { cancelable: true })
    Object.defineProperty(navigate, "destination", { value: { sameDocument: false } })
    navigation.dispatchEvent(navigate)
    cancelled = navigate.defaultPrevented
  }} />}>Account</Menu.Trigger>
    <Menu.Portal><Menu.Positioner><Menu.Popup><Menu.Item>Archive</Menu.Item></Menu.Popup></Menu.Positioner></Menu.Portal>
  </Menu.Root>)
  const result = await createAgent().act({ steps: [{ ref: "Account", action: "setOpen", args: [true] }] })
  expect(cancelled).toBe(true)
  expect(result).toMatchObject({
    ok: false, steps: [], open: [{ label: "Account", open: true }],
    error: { message: expect.stringContaining("Part of this step already ran and was left in place.") },
  })
})

test("reports the tab left selected when a revealed link tries to navigate", async () => {
  const root = mount(<Tabs.Root defaultValue="general">
    <Tabs.List aria-label="Topics"><Tabs.Tab value="general">General</Tabs.Tab><Tabs.Tab value="more">More</Tabs.Tab></Tabs.List>
    <Tabs.Panel value="general">Summary</Tabs.Panel>
    <Tabs.Panel value="more"><a href="/bridge-link-canary">Pricing page</a></Tabs.Panel>
  </Tabs.Root>)
  const { result, cancelled } = await leaving(() =>
    createAgent().act({ steps: [{ ref: "Pricing page", action: "press" }] }))
  expect(cancelled).toEqual([true])
  expect(get(root, '[role=tab][aria-selected=true]').textContent).toBe("More")
  expect(result).toMatchObject({
    ok: false, steps: [], values: { "c1 Topics": "More" },
    error: { message: expect.stringContaining("Part of this step already ran and was left in place.") },
  })
})

test("stops a menu item press after the opener's navigation is cancelled", async () => {
  const root = html('<a role="button" href="#account" aria-haspopup="menu" aria-expanded="false" aria-controls="account">Account</a><div role="menu" id="account" hidden><button role="menuitem">Archive</button></div>')
  const archive = vi.fn()
  const opener = get(root, "a")
  const menu = get(root, "[role=menu]")
  opener.onclick = event => {
    event.preventDefault()
    opener.setAttribute("aria-expanded", "true")
    menu.hidden = false
    location.assign("/bridge-link-canary")
  }
  get(menu, "button").onclick = archive
  const { result, cancelled } = await leaving(() =>
    createAgent().act({ steps: [{ ref: "Account", action: "press", args: ["Archive"] }] }))
  expect(cancelled).toEqual([true])
  expect(archive).not.toHaveBeenCalled()
  expect(menu.hidden).toBe(false)
  expect(result).toMatchObject({
    ok: false, steps: [], error: { message: '"Account" leaves this page. Ask the person to open it. Part of this step already ran and was left in place.' },
  })
})

test("stops an accordion list write after the first item's navigation is cancelled", async () => {
  const second = vi.fn()
  mount(<Accordion.Root multiple aria-label="Settings">
    <Accordion.Item value="first">
      <Accordion.Header><a href="/bridge-link-canary"><Accordion.Trigger>First</Accordion.Trigger></a></Accordion.Header>
      <Accordion.Panel>First panel</Accordion.Panel>
    </Accordion.Item>
    <Accordion.Item value="second">
      <Accordion.Header><Accordion.Trigger onClick={second}>Second</Accordion.Trigger></Accordion.Header>
      <Accordion.Panel>Second panel</Accordion.Panel>
    </Accordion.Item>
  </Accordion.Root>)
  const agent = createAgent()
  const { result, cancelled } = await leaving(() =>
    agent.act({ steps: [{ ref: "Settings", action: "setValue", args: [["First", "Second"]] }] }))
  expect(cancelled).toEqual([true])
  expect(second).not.toHaveBeenCalled()
  expect(agent.snapshot()[0].value).toEqual(["First"])
  expect(result).toMatchObject({
    ok: false, steps: [], error: { message: '"First" leaves this page. Ask the person to open it. Part of this step already ran and was left in place.' },
  })
})

test("guards a link used as a Select option", async () => {
  mount(<Select.Root items={[{ value: "Pear", label: "Pear" }]}>
    <Select.Trigger aria-label="Fruit"><Select.Value /></Select.Trigger>
    <Select.Portal><Select.Positioner><Select.Popup><Select.List>
      <Select.Item value="Pear" render={<a href="/bridge-link-canary" />}>Pear</Select.Item>
    </Select.List></Select.Popup></Select.Positioner></Select.Portal>
  </Select.Root>)
  const { result, cancelled } = await leaving(() =>
    createAgent().act({ steps: [{ ref: "Fruit", action: "setValue", args: ["Pear"] }] }))
  expect(result).toMatchObject({
    ok: false, error: { message: '"Pear" leaves this page. Ask the person to open it. Part of this step already ran and was left in place.' },
  })
  expect(cancelled).toEqual([true])
})

test.each([
  ['<span role="checkbox" aria-checked="false" aria-label="Setting">Setting</span>', "setChecked", "aria-checked"],
  ['<button aria-expanded="false">Setting</button>', "setOpen", "aria-expanded"],
])("guards a control inside an anchor for %s", async (markup, action, state) => {
  const root = html(`<a href="/bridge-link-canary">${markup}</a>`)
  const target = get(root, "span,button")
  target.onclick = event => {
    event.preventDefault()
    target.setAttribute(state, "true")
    location.assign("/bridge-link-canary")
  }
  const { result, cancelled } = await leaving(() => createAgent().act({ steps: [{ ref: "Setting", action, args: [true] }] }))
  expect(result).toMatchObject({
    ok: false,
    error: { message: '"Setting" leaves this page. Ask the person to open it. Part of this step already ran and was left in place.' },
  })
  if (action === "setChecked") expect(result).toMatchObject({ values: { "c1 Setting": true } })
  else expect(result).toMatchObject({ open: [{ label: "Setting", open: true }] })
  expect(cancelled).toEqual([true])
})

test("reuses and removes the guard when opening two linked accordion items", async () => {
  mount(<Accordion.Root multiple aria-label="Sections">
    {["Alpha", "Beta"].map(name => <Accordion.Item key={name} value={name}>
      <Accordion.Header><a href="#section"><Accordion.Trigger>{name}</Accordion.Trigger></a></Accordion.Header>
      <Accordion.Panel>{name} panel</Accordion.Panel>
    </Accordion.Item>)}
  </Accordion.Root>)
  const add = vi.spyOn(navigation, "addEventListener")
  const remove = vi.spyOn(navigation, "removeEventListener")
  try {
    const agent = createAgent()
    await expect(agent.act({ steps: [{ ref: "Sections", action: "setValue", args: [["Alpha", "Beta"]] }] }))
      .resolves.toMatchObject({ ok: true })
    expect(agent.snapshot()[0].value).toEqual(["Alpha", "Beta"])
    const listeners = add.mock.calls.filter(([type]) => type === "navigate")
    const removed = remove.mock.calls.filter(([type]) => type === "navigate")
    expect(removed).toEqual(listeners)
    expect(listeners).toHaveLength(1)
  } finally {
    for (const [type, listener, options] of add.mock.calls) navigation.removeEventListener(type, listener, options)
    add.mockRestore()
    remove.mockRestore()
  }
})

test("reports delayed navigation at step level after two guarded clicks", async () => {
  let secondClicked = () => {}
  const secondClick = new Promise<void>(resolve => { secondClicked = resolve })
  mount(<Accordion.Root multiple aria-label="Settings">
    <Accordion.Item value="first">
      <Accordion.Header><a href="#first"><Accordion.Trigger onClick={async event => {
        event.preventDefault()
        await secondClick
        location.assign("/bridge-link-canary")
      }}>First</Accordion.Trigger></a></Accordion.Header>
      <Accordion.Panel>First panel</Accordion.Panel>
    </Accordion.Item>
    <Accordion.Item value="second">
      <Accordion.Header><a href="#second"><Accordion.Trigger onClick={event => {
        event.preventDefault()
        secondClicked()
      }}>Second</Accordion.Trigger></a></Accordion.Header>
      <Accordion.Panel>Second panel</Accordion.Panel>
    </Accordion.Item>
  </Accordion.Root>)
  const { result, cancelled } = await leaving(() =>
    createAgent().act({ steps: [{ ref: "Settings", action: "setValue", args: [["First", "Second"]] }] }))
  expect(cancelled).toEqual([true])
  expect(result).toMatchObject({ ok: false, steps: [], error: {
    message: "This step tried to leave the page. Ask the person to open the destination. Part of this step already ran and was left in place.",
  } })
})

test.each(["/bridge-link-canary", "#billing"])("walks a link-backed tab only for a same-document fragment (%s)", async href => {
  const changed = vi.fn()
  mount(<Tabs.Root defaultValue="general" onValueChange={changed}>
    <Tabs.List aria-label="Sections">
      <Tabs.Tab value="general">General</Tabs.Tab>
      <Tabs.Tab value="billing" nativeButton={false} render={<a href={href} />}>Billing</Tabs.Tab>
    </Tabs.List>
    <Tabs.Panel value="general">General panel</Tabs.Panel>
    <Tabs.Panel value="billing">Billing panel</Tabs.Panel>
  </Tabs.Root>)
  const { result, cancelled } = await leaving(() => createAgent().act({ steps: [{ ref: "Export", action: "press" }] }))
  expect(cancelled).toEqual([])
  if (href.startsWith("#")) expect(changed.mock.calls.map(([value]) => value)).toEqual(["billing", "general"])
  else {
    expect(changed).not.toHaveBeenCalled()
    expect(result).toMatchObject({ ok: false, error: { message: expect.stringContaining("Billing") } })
  }
})

test("does not enter another tab if restoring the current selection would click a link", async () => {
  const changed = vi.fn()
  mount(<Tabs.Root defaultValue="billing" onValueChange={changed}>
    <Tabs.List aria-label="Sections">
      <Tabs.Tab value="billing" nativeButton={false} render={<a href="/bridge-link-canary" />}>Billing</Tabs.Tab>
      <Tabs.Tab value="general">General</Tabs.Tab>
    </Tabs.List>
    <Tabs.Panel value="general"><button>Export</button></Tabs.Panel>
    <Tabs.Panel value="billing">Billing panel</Tabs.Panel>
  </Tabs.Root>)
  const { result, cancelled } = await leaving(() => createAgent().act({ steps: [{ ref: "Export", action: "press" }] }))
  expect(cancelled).toEqual([])
  expect(changed).not.toHaveBeenCalled()
  expect(result).toMatchObject({ ok: false, error: { message: expect.stringMatching(/General.*Billing/) } })
})

test("skips a restore when a tab's fragment link changes during look-behind", async () => {
  const root = mount(<Tabs.Root defaultValue="general" onValueChange={value => {
    if (value === "billing") get(document, 'a[href="#general"]').setAttribute("href", "/bridge-link-canary")
  }}>
    <Tabs.List aria-label="Sections">
      <Tabs.Tab value="general" nativeButton={false} render={<a href="#general" />}>General</Tabs.Tab>
      <Tabs.Tab value="billing">Billing</Tabs.Tab>
    </Tabs.List>
    <Tabs.Panel value="general">General panel</Tabs.Panel>
    <Tabs.Panel value="billing">Billing panel</Tabs.Panel>
  </Tabs.Root>)
  const { result, cancelled } = await leaving(() => createAgent().act({ steps: [{ ref: "Export", action: "press" }] }))
  expect(cancelled).toEqual([])
  expect(get(root, "a").getAttribute("aria-selected")).toBe("false")
  expect(result).toMatchObject({ ok: false, error: { message: expect.stringContaining("Not restored: General") } })
})
