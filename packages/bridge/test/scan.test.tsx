import { expect, test, vi } from "vitest"
import { createAgent } from "../src"
import { text } from "../src/drivers/text"
import { get, html } from "./fixtures/dom"

test("claims control parts before popup buttons and numbers the remaining entries in document order", () => {
  html(`
    <button>First</button>
    <div role="dialog" aria-label="Settings">
      <button role="combobox" aria-haspopup="listbox" aria-label="Choice">Current</button>
      <label>Flag <span role="switch" aria-checked="true" style="display:inline-block;width:10px;height:10px"></span><input type="checkbox" aria-hidden="true"></label>
      <button aria-expanded="true">Details</button>
      <button>Confirm</button><span role="button">Cancel</span>
      <div role="dialog" aria-label="Nested"><button>Nested confirm</button></div>
    </div>
    <button>Last</button>`)
  expect(createAgent().snapshot()).toMatchObject([
    { ref: "c1", component: "button", label: "First" },
    { ref: "c2", component: "dialog", label: "Settings", buttons: ["Confirm", "Cancel"] },
    { ref: "c3", component: "select", label: "Choice" },
    { ref: "c4", component: "switch", label: "Flag", checked: true },
    { ref: "c5", component: "collapsible", open: true },
    { ref: "c6", component: "dialog", label: "Nested", buttons: ["Nested confirm"] },
    { ref: "c7", component: "button", label: "Last" },
  ])
})

test("claims a toggle companion before the native checkbox pass", () => {
  html('<span role="checkbox" aria-label="Mixed" aria-checked="mixed" aria-required="true" style="display:inline-block;width:10px;height:10px"></span><input type="checkbox" aria-hidden="true" disabled>')
  expect(createAgent().snapshot()).toEqual([
    { ref: "c1", component: "checkbox", label: "Mixed", checked: "mixed", required: true, disabled: true, actions: [] },
  ])
})

test("excludes hidden, file, color, reset and image inputs from text fields", () => {
  const root = html(`<input type="text" aria-label="Text">
    ${["hidden", "file", "color", "reset", "image"].map(type =>
      `<input type="${type}" aria-label="${type}" width="20" height="20">`).join("")}`)
  const fields = createAgent().snapshot().filter(entry => entry.component === "input")
  expect(fields.map(entry => entry.label)).toEqual(["Text"])
  // Chromium never lays out hidden inputs, so check the driver's type filter directly.
  expect(text.group(get(root, '[type="hidden"]'), new Set())).toBeUndefined()
})

test("lists a native single select but omits a native multiple select", () => {
  html(`<select aria-label="Single"><option>First</option></select>
    <select multiple aria-label="Multiple"><option>First</option><option>Second</option></select>`)
  expect(createAgent().snapshot()).toEqual([{
    ref: "c1", component: "select", label: "Single", value: "First",
    actions: ["setValue"], items: [{ value: "First", label: "First" }],
  }])
})

test("lists a group with a shown member and assigns refs only on first sighting", () => {
  const root = html(`
    <button id="delayed" style="visibility:hidden">Delayed</button>
    <button aria-hidden="true">Self hidden</button>
    <div data-ending-style><button>Exiting</button></div>
    <div role="radiogroup" style="display:contents" aria-label="Group">
      <button role="radio" aria-label="Member">Member</button>
    </div>`)
  const agent = createAgent()
  expect(agent.snapshot()).toMatchObject([{ ref: "c1", component: "radio", label: "Group" }])
  get(root, "#delayed").style.visibility = "visible"
  expect(agent.snapshot().map(({ ref, label }) => ({ ref, label }))).toEqual([
    { ref: "c2", label: "Delayed" }, { ref: "c1", label: "Group" },
  ])
  get(root, '[role=radio]').setAttribute("data-agent-hidden", "")
  expect(agent.snapshot().map(({ label }) => label)).toEqual(["Delayed"])
})

test("claims a button with switch semantics before the disclosure pass", () => {
  html('<button role="switch" aria-label="Live" aria-expanded="true" aria-checked="true"></button>')
  expect(createAgent().snapshot()).toEqual([
    { ref: "c1", component: "switch", label: "Live", checked: true, actions: ["setChecked"] },
  ])
})

test("keeps an unowned alert and its controls visible when possible triggers do not qualify", () => {
  html(`
    <div data-agent-hidden><button aria-haspopup="dialog" aria-controls="not-popup">Invalid link</button>
      <button role="tab" aria-controls="alert">Not a popup trigger</button></div>
    <div data-base-ui-portal>
      <div id="not-popup"><input aria-label="Unowned sibling"></div>
      <div role="alertdialog" id="alert" aria-labelledby="alert-title">
        <h2 id="alert-title">Warning</h2><input aria-label="Message">
        <button data-agent-hidden role="combobox" aria-haspopup="listbox" aria-controls="alert">Inside the portal</button>
      </div>
    </div>`)
  expect(createAgent().snapshot()).toMatchObject([
    { component: "input", label: "Unowned sibling" },
    { component: "alert-dialog", label: "Warning", open: true, text: ["Warning"] },
    { component: "input", label: "Message", value: "" },
  ])
})

test("inherits a menu trigger's confirmation through a backlink with duplicate owner evidence", () => {
  html(`
    <div data-agent-confirm="  Check the selection  ">
      <button id="actions" aria-haspopup="menu" aria-controls="action-list">Actions</button>
    </div>
    <div data-base-ui-portal>
      <input aria-label="Filter">
      <div role="menu" aria-labelledby="actions"><div id="action-list">
        <span role="menuitem">Edit</span><button aria-label="Dismiss"></button>
        <span role="menuitem" aria-haspopup="menu">Unsupported submenu</span>
        <span role="menuitem" data-agent-hidden>Hidden command</span>
        <span role="menuitem" data-agent-secret>Secret command</span>
        <span role="menuitem"></span>
      </div></div>
    </div>`)
  expect(createAgent().snapshot()).toMatchObject([
    { component: "menu", label: "Actions", confirm: "Check the selection", open: true, buttons: ["Edit", "Dismiss"] },
    { component: "input", label: "Filter", confirm: "Check the selection" },
  ])
})

test("resolves menu portal ownership from aria-labelledby without aria-controls", () => {
  html(`
    <div data-agent-hidden><button aria-haspopup="menu" id="trigger">Menu</button></div>
    <div data-base-ui-portal><div role="menu" aria-labelledby="trigger"><div role="menuitem">Action</div></div>
      <input aria-label="Owned sibling">
    </div><button>Visible</button>`)
  expect(createAgent().snapshot().map(({ label }) => label)).toEqual(["Visible"])
})

test("redacts state and description through nested portal owners", async () => {
  html(`
    <div data-agent-secret>
      <button aria-haspopup="dialog" aria-controls="dialog">Open</button>
    </div>
    <div data-base-ui-portal>
      <div role="dialog" id="dialog" aria-label="Details">
        <input aria-label="Message" value="Private message" placeholder="Private hint" aria-describedby="hint">
        <p id="hint">Private explanation</p><button>Private close</button>
        <button role="combobox" aria-haspopup="listbox" aria-controls="options" aria-expanded="true">Private selection</button>
        <div data-base-ui-portal>
          <div role="listbox" id="options"><div role="option">Private selection</div></div>
          <input aria-label="Nested" value="Private nested value">
        </div>
      </div>
    </div>`)
  const agent = createAgent()
  const entries = agent.snapshot()
  expect(entries).toMatchObject([
    { component: "dialog", label: "Details", open: true },
    { component: "input", label: "Message", value: "[redacted]", text: ["[redacted]"] },
    { component: "select", value: "[redacted]" },
    { component: "input", label: "Nested", value: "[redacted]" },
  ])
  expect(entries[0].buttons).toBeUndefined()
  expect(entries[1].placeholder).toBeUndefined()
  expect(entries[2].items).toBeUndefined()
  expect(entries[2].label).toBeUndefined()
  expect(await agent.query({ text: "Private" })).toEqual([])
})

test("keeps refs through same-node edits and reclaims equal identities in FIFO order after remounts", () => {
  const root = html('<button>Old</button><button>Equal</button>')
  const agent = createAgent()
  expect(agent.snapshot().map(({ ref }) => ref)).toEqual(["c1", "c2"])
  get(root, "button").textContent = "Equal"
  expect(agent.snapshot().map(({ ref, label }) => [ref, label])).toEqual([["c1", "Equal"], ["c2", "Equal"]])
  root.replaceChildren()
  expect(agent.snapshot()).toEqual([])
  root.innerHTML = "<button>Equal</button><button>Equal</button><button>Equal</button>"
  expect(agent.snapshot().map(({ ref }) => ref)).toEqual(["c1", "c2", "c3"])
})

test("does not reserve a ref on the old detached node after a remount reclaims it", () => {
  const root = html("<button>Save</button>")
  const detached = get(root, "button")
  const agent = createAgent()
  expect(agent.snapshot()[0].ref).toBe("c1")
  root.innerHTML = "<button>Save</button>"
  expect(agent.snapshot()[0].ref).toBe("c1")
  root.append(detached)
  expect(agent.snapshot().map(({ ref }) => ref)).toEqual(["c1", "c2"])
})

test("terminates a circular portal owner chain and inherits confirmation along it", () => {
  html(`
    <div data-base-ui-portal><div role="dialog" id="first" aria-label="First">
      <button aria-haspopup="dialog" aria-controls="second" data-agent-confirm="Check the link">Open second</button>
      <input aria-label="One">
    </div></div>
    <div data-base-ui-portal><div role="dialog" id="second" aria-label="Second">
      <button aria-haspopup="dialog" aria-controls="first">Open first</button>
      <input aria-label="Two">
    </div></div>`)
  expect(createAgent().snapshot().filter(({ component }) => component === "input")).toMatchObject([
    { label: "One", confirm: "Check the link" }, { label: "Two", confirm: "Check the link" },
  ])
})

test.each([
  ["kind", '<li>Member<input aria-label="Save"></li>'],
  ["row", "<li>Other member<button>Save</button></li>"],
  ["sections", '<section aria-label="Elsewhere"><li>Member<button>Save</button></li></section>'],
  ["label", "<li>Member<button>Cancel</button></li>"],
])("does not reclaim a ref when a remount changes its %s", (_key, markup) => {
  const root = html("<li>Member<button>Save</button></li>")
  const agent = createAgent()
  expect(agent.snapshot()[0].ref).toBe("c1")
  root.innerHTML = markup
  expect(agent.snapshot()[0].ref).toBe("c2")
})

test.each([500, 501])("keeps at most 500 retired identity keys after retiring %s distinct controls", count => {
  const root = html(Array.from({ length: count }, (_, index) => `<button>Command ${index}</button>`).join(""))
  const agent = createAgent()
  expect(agent.snapshot()[0].ref).toBe("c1")
  root.innerHTML = `<button>Command 0</button><button>Command 1</button><button>Command ${count - 1}</button>`
  expect(agent.snapshot().map(({ ref }) => ref)).toEqual([count === 500 ? "c1" : "c502", "c2", `c${count}`])
})

test("refreshes the eviction order when another ref retires under the same key", () => {
  const root = html("<button>Repeated</button><button>Repeated</button>" +
    Array.from({ length: 499 }, (_, index) => `<button>Command ${index}</button>`).join(""))
  const agent = createAgent()
  agent.snapshot()
  get(root, "button").remove()
  agent.snapshot()
  root.replaceChildren(get(root, "button"))
  agent.snapshot()
  root.replaceChildren()
  expect(agent.snapshot()).toEqual([])
  root.innerHTML = "<button>New identity</button>"
  agent.snapshot()
  root.replaceChildren()
  expect(agent.snapshot()).toEqual([])
  root.innerHTML = "<button>Repeated</button><button>Repeated</button><button>Command 0</button><button>Command 1</button>"
  expect(agent.snapshot().map(({ ref }) => ref)).toEqual(["c1", "c2", "c503", "c4"])
})

test("keeps a field secret after its mark is removed and never queues its ref", () => {
  const root = html('<input aria-label="Token" value="Visible">')
  const agent = createAgent()
  expect(agent.snapshot()[0]).toMatchObject({ ref: "c1", value: "Visible" })
  const field = get(root, "input")
  field.setAttribute("data-agent-secret", "")
  expect(agent.snapshot()[0]).toMatchObject({ ref: "c1", value: "[redacted]" })
  field.removeAttribute("data-agent-secret")
  expect(agent.snapshot()[0]).toMatchObject({ ref: "c1", value: "[redacted]" })
  root.innerHTML = '<input aria-label="Token" value="New">'
  expect(agent.snapshot()[0]).toMatchObject({ ref: "c2", value: "New" })
})

test("does not give a new secret field a ref retired by a public field", () => {
  const root = html('<input aria-label="Token" value="Before">')
  const agent = createAgent()
  expect(agent.snapshot()[0].ref).toBe("c1")
  root.innerHTML = '<input aria-label="Token" data-agent-secret value="Private">'
  expect(agent.snapshot()[0]).toMatchObject({ ref: "c2", value: "[redacted]" })
  root.innerHTML = '<input aria-label="Token" value="After">'
  expect(agent.snapshot()[0]).toMatchObject({ ref: "c1", value: "After" })
})

test("keeps a hidden node's ref while connected and discards its reclaim identity", () => {
  const root = html("<button>Save</button>")
  const agent = createAgent()
  const button = get(root, "button")
  expect(agent.snapshot()[0].ref).toBe("c1")
  button.setAttribute("data-agent-hidden", "")
  expect(agent.snapshot()).toEqual([])
  button.removeAttribute("data-agent-hidden")
  expect(agent.snapshot()[0].ref).toBe("c1")
  button.setAttribute("data-agent-hidden", "")
  expect(agent.snapshot()).toEqual([])
  root.innerHTML = "<button>Save</button>"
  expect(agent.snapshot()[0].ref).toBe("c2")
})

test("reuses a scan in the same turn and reads fresh state after an await", async () => {
  const root = html('<input aria-label="Name" value="Before">')
  const original = document.querySelectorAll.bind(document)
  const scans: symbol[] = []
  let turn = Symbol()
  const spy = vi.spyOn(document, "querySelectorAll").mockImplementation(selector => {
    if (selector === "input:not([role=combobox],[aria-roledescription]),textarea") {
      scans.push(turn)
      queueMicrotask(() => { turn = Symbol() })
    }
    return original(selector)
  })
  try {
    const agent = createAgent()
    const result = await agent.act({ steps: [{ ref: "Name", action: "setValue", args: ["After"] }] })
    expect(result).toMatchObject({ ok: true, values: { "c1 Name": "After" } })
    expect(scans.length).toBeGreaterThan(1)
    expect(new Set(scans).size).toBe(scans.length)
    expect((get(root, "input") as HTMLInputElement).value).toBe("After")
  } finally {
    spy.mockRestore()
  }
})

test("claims a Select option rendered as a button before listing standalone buttons", () => {
  html(`
    <button role="combobox" aria-haspopup="listbox" aria-label="Choice" aria-expanded="true" aria-controls="choices">First</button>
    <div role="listbox" id="choices"><button role="option" aria-selected="true">First</button></div>`)
  expect(createAgent().snapshot().map(({ component }) => component)).toEqual(["select"])
})


test("skips link names in control scans and counts the trailer without naming links", async () => {
  const links = Array.from({ length: 2000 }, (_, index) =>
    `<li><a href="#page-${index}">Reference page ${index} <span>guide</span></a></li>`).join("")
  const root = html(`<label>Name <input></label><button>Save</button><nav><ul>${links}</ul></nav>`)
  const names = vi.spyOn(Element.prototype, "getAttribute")
  const linksNamed = () => names.mock.calls.filter(([attr], index) =>
    attr === "aria-label" && (names.mock.contexts[index] as Element).matches("nav a")).length
  try {
    const agent = createAgent()
    expect(await agent.query({ kind: "button" })).toMatchObject([{ label: "Save" }])
    expect(await agent.act({ steps: [
      { ref: "Name", action: "setValue", args: ["Ada"] }, { ref: "Save", action: "press" },
    ] })).toMatchObject({ ok: true, values: { "c1 Name": "Ada" } })
    expect(agent.snapshot().at(-1)).toMatchObject({ ref: "links", more: 2000 })
    expect(await agent.query({ closed: true })).toContainEqual({ ref: "links", component: "links", more: 2000, use: "query", actions: [] })
    expect(linksNamed()).toBe(0)
    expect(await agent.query({ text: "Reference page 1999" })).toMatchObject([{ ref: "l2000" }])
    expect(linksNamed()).toBe(2000)
    expect((get(root, "input") as HTMLInputElement).value).toBe("Ada")
  } finally {
    names.mockRestore()
  }
})

test("keeps a link anchor's ref and leaves room for retired control refs", async () => {
  const root = html("<button>Save</button>" + Array.from({ length: 501 }, (_, index) =>
    `<a href="#page-${index}">Reference page ${index}</a>`).join(""))
  const agent = createAgent()
  agent.snapshot()
  const first = get(root, "a")
  expect(await agent.query({ text: "Reference page 0" })).toMatchObject([{ ref: "l1" }])
  root.replaceChildren(first)
  agent.snapshot()
  root.insertAdjacentHTML("afterbegin", '<a href="#new">New link</a><button>Save</button>')
  expect(agent.snapshot()[0]).toMatchObject({ ref: "c1", label: "Save" })
  expect(await agent.query({ text: "Reference page 0" })).toMatchObject([{ ref: "l1" }])
  root.insertAdjacentHTML("beforeend", '<a href="#page-1">Reference page 1</a>')
  expect(await agent.query({ text: "Reference page 1" })).toMatchObject([{ ref: "l503" }])
})

test("excludes guarded, hidden and covered links from the count", async () => {
  const root = html(`
    <a href="#outside">Outside</a>
    <dialog aria-label="Help"><button>Dismiss</button></dialog>
    <a href="#disabled" aria-disabled="true">Disabled</a>
    <a href="#readonly" readonly>Read only</a>
    <a href="#hidden" aria-hidden="true">Aria hidden</a>
    <div style="visibility:hidden"><a href="#invisible">Invisible</a></div>
    <div data-ending-style><a href="#leaving">Leaving</a></div>`)
  const agent = createAgent()
  expect(agent.snapshot().at(-1)).toMatchObject({ ref: "links", more: 1 })
  const modal = root.querySelector("dialog")!
  modal.showModal()
  expect(agent.snapshot()).not.toContainEqual(expect.objectContaining({ ref: "links" }))
  expect(await agent.query({ kind: "link" })).toMatchObject([
    { ref: "l1", disabled: true }, { ref: "l2", disabled: true }, { ref: "l3", disabled: true },
  ])
})

test("keeps a secret standalone link's help out of control names", async () => {
  const root = html(`
    <span id="link-help">Private guidance</span>
    <a href="#guide" data-agent-secret aria-describedby="link-help">Guide</a>
    <button aria-labelledby="link-help">Save</button>`)
  const agent = createAgent()
  expect(await agent.query({ kind: "button" })).toMatchObject([{ label: "Save" }])
  expect(await agent.query({ kind: "link" })).toMatchObject([{ label: "Guide", text: ["[redacted]"] }])
  get(root, "a").removeAttribute("data-agent-secret")
  expect(await agent.query({ kind: "button" })).toMatchObject([{ label: "Save" }])
})

test("mentions a modal cover when only links are behind it", async () => {
  const root = html('<a href="#help">Help</a><dialog aria-label="Settings"><button>Dismiss</button></dialog>')
  root.querySelector("dialog")!.showModal()
  await expect(createAgent().act({ steps: [{ ref: "Name", action: "setValue", args: ["Ada"] }] }))
    .resolves.toMatchObject({ ok: false, error: { message: expect.stringContaining("is open over the rest of the page") } })
})

test("resolves an unread link by ref and suppresses its result when a later step hides it", async () => {
  const root = html('<a href="#help">Help</a><button>Hide</button>')
  const link = get(root, "a")
  const follow = vi.fn((event: Event) => event.preventDefault())
  link.onclick = follow
  get(root, "button").onclick = () => link.setAttribute("data-agent-hidden", "")
  const result = await createAgent().act({ steps: [{ ref: "l1", action: "press" }, { ref: "Hide", action: "press" }] })
  expect(result).toMatchObject({ ok: true, steps: [{ ref: "l1" }, { ref: "c1", result: 'Pressed "Hide".' }] })
  expect(result.steps[0].result).toBeUndefined()
  expect(follow).toHaveBeenCalledOnce()
})

test("can still press a link by its ref after its anchor stops acting as a button", async () => {
  const root = html('<a href="#help" role="button">Help</a>')
  const link = get(root, "a")
  const follow = vi.fn((event: Event) => event.preventDefault())
  link.onclick = follow
  const agent = createAgent()
  expect(agent.snapshot()).toMatchObject([{ ref: "c1", component: "button" }])
  link.removeAttribute("role")
  expect(await agent.query({ kind: "link" })).toMatchObject([{ ref: "c1", component: "link" }])
  expect(await agent.act({ steps: [{ ref: "c1", action: "press" }] }))
    .toMatchObject({ ok: true, steps: [{ ref: "c1", result: 'Pressed "Help".' }] })
  expect(follow).toHaveBeenCalledOnce()
})

test("includes link labels in the error for a missing query owner", async () => {
  html('<a href="#guide">Guide</a><button>Save</button>')
  expect(await createAgent().query({ within: "Missing" })).toEqual({
    error: 'No component "Missing" on the page. Its labels: Guide, Save.',
  })
})

test("keeps a link ref out of the retired queue after its anchor becomes a button", async () => {
  const root = html('<a href="#help">Help</a>')
  const agent = createAgent()
  expect(await agent.query({ kind: "link" })).toMatchObject([{ ref: "l1", component: "link" }])
  get(root, "a").setAttribute("role", "button")
  expect(agent.snapshot()).toMatchObject([{ ref: "l1", component: "button" }])
  root.innerHTML = '<a href="#help" role="button">Help</a>'
  expect(agent.snapshot()).toMatchObject([{ ref: "c1", component: "button" }])
})

test("rechecks a standalone link that moves into a popup while awaiting approval", async () => {
  const root = html('<a href="#help">Help</a><div role="dialog" aria-label="Settings"><button>Dismiss</button></div>')
  const link = get(root, "a")
  const clicked = vi.fn((event: Event) => event.preventDefault())
  link.onclick = clicked
  const agent = createAgent({ allow() {
    get(root, '[role="dialog"]').append(link)
    return true
  } })
  expect(await agent.act({ steps: [{ ref: "Help", action: "press" }] })).toMatchObject({
    ok: false, error: { message: expect.stringContaining("l1 isn't available") },
  })
  expect(clicked).not.toHaveBeenCalled()
  expect(agent.snapshot()).toMatchObject([{ label: "Settings", buttons: ["Dismiss", "Help"] }])
})
