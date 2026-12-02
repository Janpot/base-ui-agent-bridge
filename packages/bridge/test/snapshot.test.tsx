import { expect, test, vi } from "vitest"
import { createAgent } from "../src"
import { benchmark } from "./fixtures/benchmark"
import { get, html } from "./fixtures/dom"

vi.mock("react-dom/client", { spy: true })



test("reads General on the benchmark screen in document order", async () => {
  await benchmark()
  expect(createAgent().snapshot()).toMatchObject([
    { ref: "c1", component: "tabs", label: "Settings", value: "General" },
    { ref: "c2", component: "input", label: "Project name", value: "Apollo" },
    { ref: "c3", component: "select", label: "Visibility", value: "Private", open: false },
    { ref: "c4", component: "button", label: "Save settings" },
    { component: "closed", closed: ["Members", "Notifications"] },
  ])
})

test("reads native controls and omits marked and hidden subtrees", () => {
  html(`
    <label>Notes<textarea>Text</textarea></label>
    <label>Subscribe<input type="checkbox" checked></label>
    <label>Code<input type="password" value="secret"></label>
    <div aria-hidden="true"><button>Hidden</button></div>
    <div data-agent-hidden><button>Private</button></div>`)
  expect(createAgent().snapshot()).toMatchObject([
    { component: "textarea", label: "Notes", value: "Text" },
    { component: "checkbox", label: "Subscribe", checked: true },
    { component: "input", label: "Code", value: "[redacted]" },
  ])
})

test("reads field requirements, placeholders, and nonempty descriptions in link order", () => {
  html(`
    <p id="one">Second <span>instruction</span></p><p id="two">First instruction</p>
    <p id="empty"> </p><p id="hidden" data-agent-hidden>Hidden text</p>
    <input aria-label="Name" value="Ada" required placeholder="Full name" aria-describedby="two missing empty hidden one">
    <textarea aria-label="Notes" aria-required="true" placeholder="Optional notes"></textarea>
    <input aria-label="Optional">
  `)
  expect(createAgent().snapshot()).toEqual([
    { ref: "c1", component: "input", label: "Name", value: "Ada", required: true, placeholder: "Full name",
      text: ["First instruction", "Second instruction"], actions: ["setValue", "clear"] },
    { ref: "c2", component: "textarea", label: "Notes", value: "", required: true, placeholder: "Optional notes", actions: ["setValue", "clear"] },
    { ref: "c3", component: "input", label: "Optional", value: "", actions: ["setValue", "clear"] },
  ])
})

test.each(["new-password", "section-auth ONE-TIME-CODE", "billing cc-csc"])("detects private fields from autocomplete %s without masking an empty value", autocomplete => {
  html(`<input autocomplete="${autocomplete}" aria-label="Token" value="Private" placeholder="Private hint">
    <input autocomplete="${autocomplete}" aria-label="Empty token" placeholder="Private hint">
    <input autocomplete="email" aria-label="Public" value="Public">`)
  expect(createAgent().snapshot()).toEqual([
    { ref: "c1", component: "input", label: "Token", value: "[redacted]", actions: ["setValue", "clear"] },
    { ref: "c2", component: "input", label: "Empty token", value: "", actions: ["setValue", "clear"] },
    { ref: "c3", component: "input", label: "Public", value: "Public", actions: ["setValue", "clear"] },
  ])
})

test("reads the displayed Select value and linked options only while the listbox is shown", () => {
  const root = html(`
    <button role="combobox" aria-haspopup="listbox" aria-label="Country" aria-expanded="true" aria-controls="countries" aria-required="true">
      Displayed value <span aria-hidden="true">Icon</span>
    </button>
    <div role="listbox" id="countries">
      <div role="option" aria-selected="true">United States</div><div role="option">Germany</div>
      <div role="option" data-agent-hidden>Hidden</div><div role="option" data-agent-secret>Secret</div>
      <div role="option" aria-disabled="true">France</div>
    </div>`)
  const agent = createAgent()
  expect(agent.snapshot()).toEqual([{
    ref: "c1", component: "select", label: "Country", value: "Displayed value", open: true, required: true,
    items: [{ value: "United States", label: "United States" }, { value: "Germany", label: "Germany" }, { value: "France", label: "France" }],
    actions: ["setValue", "setOpen"],
  }])
  get(root, "#countries").setAttribute("aria-multiselectable", "true")
  expect(agent.snapshot()[0].actions).toEqual(["setOpen"])
  get(root, "#countries").hidden = true
  get(root, "button").setAttribute("aria-expanded", "false")
  expect(agent.snapshot()[0]).toMatchObject({ open: false, value: "Displayed value", actions: ["setValue", "setOpen"] })
  expect(agent.snapshot()[0].items).toBeUndefined()
})

test("uses native option values and labels and returns null for an absent or hidden selection", () => {
  const root = html(`<label>Region<select required><optgroup label="Regions" disabled>
    <option value="us" label="United States" selected>US</option></optgroup>
    <option value="de">Germany</option><option value="private" data-agent-hidden>Hidden option</option>
  </select></label>`)
  const agent = createAgent()
  expect(agent.snapshot()).toEqual([{
    ref: "c1", component: "select", label: "Region", value: "United States", required: true, actions: ["setValue"],
    items: [{ value: "us", label: "United States" }, { value: "de", label: "Germany" }],
  }])
  const select = get(root, "select") as HTMLSelectElement
  select.selectedIndex = -1
  expect(agent.snapshot()[0].value).toBeNull()
  select.value = "private"
  expect(agent.snapshot()[0].value).toBeNull()
})

test("reads group radio values from companion inputs, falling back to labels and then null when unchecked", () => {
  const root = html(`
    <div role="radiogroup" aria-label="Shipping" aria-required="true">
      <span role="radio" aria-label="Air" aria-checked="true" style="display:inline-block;width:10px;height:10px"></span><input type="radio" aria-hidden="true" value="fast">
      <span role="radio" aria-label="Ground" aria-checked="false" style="display:inline-block;width:10px;height:10px"></span>
      <div role="radiogroup" aria-label="Nested"><span role="radio" aria-label="Sea" aria-checked="true" style="display:inline-block;width:10px;height:10px"></span></div>
    </div>`)
  const agent = createAgent()
  expect(agent.snapshot()).toEqual([
    { ref: "c1", component: "radio", label: "Shipping", value: "fast", required: true,
      items: [{ value: "fast", label: "Air" }, { value: "Ground", label: "Ground" }], actions: ["setValue"] },
    { ref: "c2", component: "radio", label: "Nested", value: "Sea", items: [{ value: "Sea", label: "Sea" }], actions: ["setValue"] },
  ])
  get(root, '[aria-label="Air"]').setAttribute("aria-checked", "false")
  expect(agent.snapshot()[0].value).toBeNull()
})

test("reads native radios by form, follows an explicit form owner, and keeps unnamed radios separate", () => {
  html(`
    <form id="first"><fieldset><legend>First group</legend>
      <fieldset><legend>Inner group</legend><fieldset>
        <label>Air<input type="radio" name="ship" value="air" required></label>
      </fieldset></fieldset>
      <label>Ground<input type="radio" name="ship" value="ground" checked></label>
    </fieldset></form>
    <form id="second"><fieldset><legend>Incomplete group</legend>
      <label>Sea<input type="radio" name="ship" value="sea"></label>
    </fieldset></form>
    <label>Rail<input form="second" type="radio" name="ship" value="rail"></label>
    <label>A<input type="radio" checked value="a"></label><label>B<input type="radio" value="b"></label>`)
  expect(createAgent().snapshot()).toEqual([
    { ref: "c1", component: "radio", label: "First group", value: "ground", required: true,
      items: [{ value: "air", label: "Air" }, { value: "ground", label: "Ground" }], actions: ["setValue"] },
    { ref: "c2", component: "radio", value: null, section: "Incomplete group",
      items: [{ value: "sea", label: "Sea" }, { value: "rail", label: "Rail" }], actions: ["setValue"] },
    { ref: "c3", component: "radio", value: "a", items: [{ value: "a", label: "A" }], actions: ["setValue"] },
    { ref: "c4", component: "radio", value: null, items: [{ value: "b", label: "B" }], actions: ["setValue"] },
  ])
})

test("lists only tabs of the owning tablist and uses null when none is selected", () => {
  html(`
    <div role="tablist" aria-label="Outer">
      <button role="tab" aria-selected="false">General</button>
      <div role="tablist" aria-label="Inner"><button role="tab" aria-selected="true">Nested</button></div>
      <button role="tab" aria-selected="false">Details</button>
    </div>`)
  expect(createAgent().snapshot().slice(0, 2)).toEqual([
    { ref: "c1", component: "tabs", label: "Outer", value: null, items: [{ value: "General", label: "General" }, { value: "Details", label: "Details" }], actions: ["setValue"] },
    { ref: "c2", component: "tabs", label: "Inner", value: "Nested", items: [{ value: "Nested", label: "Nested" }], actions: ["setValue"] },
  ])
})

test("lists accordion trigger labels and every open item while leaving a standalone disclosure separate", () => {
  html(`
    <div>
      <div data-index="0"><h2 data-index="0"><button data-index="0" aria-expanded="true">Email</button></h2></div>
      <div data-index="1"><h2 data-index="1"><button data-index="1" aria-expanded="false">SMS</button></h2></div>
      <div data-index="2"><h2 data-index="2"><button data-index="2" aria-expanded="true">Push</button></h2></div>
    </div>
    <div data-index="wrong"><button data-index="99" aria-expanded="true">Standalone</button></div>`)
  expect(createAgent().snapshot().slice(0, 2)).toEqual([
    { ref: "c1", component: "accordion", value: ["Email", "Push"],
      items: [{ value: "Email", label: "Email" }, { value: "SMS", label: "SMS" }, { value: "Push", label: "Push" }], actions: ["open", "close", "toggle"] },
    { ref: "c2", component: "collapsible", label: "Standalone", open: true, actions: ["setOpen", "press"] },
  ])
})

test.each([20, 21])("shows a total in place of %s snapshot choices only above the item limit", count => {
  const items = Array.from({ length: count }, (_, index) => ({ value: `v${index}`, label: `Choice ${index}` }))
  html(`<select aria-label="Choices">${items.map(({ value, label }) => `<option value="${value}">${label}</option>`).join("")}</select>`)
  expect(createAgent().snapshot()).toEqual([{
    ref: "c1", component: "select", label: "Choices", value: "Choice 0", actions: ["setValue"],
    ...(count === 20 ? { items } : { more: count }),
  }])
})

test.each([1500, 1501])("reads dialog title and description before a body of %s characters", length => {
  html(`
    <button aria-haspopup="dialog" aria-controls="details">Open details</button>
    <div id="details" role="dialog" aria-labelledby="heading" aria-describedby="subheading">
      <p id="subheading">Please read</p><p>${"x".repeat(length)}</p><h2 id="heading">Details</h2>
      <p aria-hidden="true">Hidden</p>
    </div>`)
  expect(createAgent().snapshot()).toEqual([{
    ref: "c1", component: "dialog", label: "Details", open: true, actions: ["press", "setOpen"],
    text: ["Details", "Please read", "x".repeat(1500) + (length === 1501 ? "…" : "")],
  }])
})

test("reads a closed dialog by its trigger and uses the popup title when it opens", () => {
  const root = html(`
    <button aria-haspopup="dialog" aria-controls="warning">Open warning</button>
    <div role="alertdialog" id="warning" hidden aria-labelledby="heading"><h2 id="heading">Warning</h2></div>
  `)
  const agent = createAgent()
  expect(agent.snapshot()).toEqual([{ ref: "c1", component: "dialog", label: "Open warning", open: false, actions: ["press", "setOpen"] }])
  get(root, "#warning").hidden = false
  expect(agent.snapshot()).toEqual([{ ref: "c1", component: "alert-dialog", label: "Warning", open: true, text: ["Warning"], actions: ["press", "setOpen"] }])
})

test.each([100, 101])("keeps open entries within a snapshot cap of 100 among %s entries", count => {
  html(`
    <div role="tablist" aria-label="Pages"><button role="tab" aria-selected="true">Home</button><button role="tab">Away</button></div>
    ${Array.from({ length: count - 2 }, (_, index) => `<button>Command ${index}</button>`).join("")}
    <div role="dialog" aria-label="Open popup"></div>`)
  const result = createAgent().snapshot()
  expect(result.map(({ ref }) => ref)).toEqual([
    ...Array.from({ length: 99 }, (_, index) => `c${index + 1}`), `c${count}`,
    ...(count === 101 ? ["more"] : []), "closed",
  ])
  if (count === 101) {
    expect(result.at(-2)).toEqual({ ref: "more", component: "more", more: 1, use: "query", actions: [] })
  }
  expect(result.at(-1)).toEqual({
    ref: "closed", component: "closed", closed: ["Away"], actions: [],
    note: "act finds a component in these by its label and opens the tab or section itself, so one act can hold every step. query with closed: true lists what they hold.",
  })
})

test("reads live entries synchronously without retaining detached entries or adding SDK-only fields", async () => {
  const root = html("<button>Before</button>")
  const agent = createAgent()
  expect(agent.snapshot()).toEqual([{ ref: "c1", component: "button", label: "Before", actions: ["press"] }])
  root.replaceChildren()
  expect(agent.snapshot()).toEqual([])
  expect(await agent.query({ kind: "button" })).toEqual([])
})

test("keeps an external name for a secret Select but omits labels linked to its displayed value", () => {
  const root = html(`
    <span id="outside">Region</span>
    <button role="combobox" aria-haspopup="listbox" data-agent-secret aria-labelledby="outside selected">
      <span id="selected">Private selection</span>
    </button>`)
  const agent = createAgent()
  expect(agent.snapshot()[0]).toMatchObject({ label: "Region", value: "[redacted]" })
  get(root, "button").setAttribute("aria-labelledby", "selected")
  expect(agent.snapshot()[0].label).toBeUndefined()
})

test.each([60, 61])("caps a quoted argument whose JSON is %s characters", async length => {
  html("<input aria-label=\"Name\">")
  const arg = ["x".repeat(length - 4)]
  const json = JSON.stringify(arg)
  const shown = length === 60 ? json : json.slice(0, 60) + "…"
  const result = await createAgent().act({ steps: [{ ref: "Name", action: "setValue", args: [arg] }] })
  expect(result.error).toEqual({ step: 0, message: `setValue on Name (c1) takes text, not ${shown}.` })
})

test("reports an unstringifiable quoted argument via its string representation", async () => {
  html("<input aria-label=\"Name\">")
  const arg = { self: {} }
  arg.self = arg
  const result = await createAgent().act({ steps: [{ ref: "Name", action: "setValue", args: [arg] }] })
  expect(result.error).toEqual({ step: 0, message: "setValue on Name (c1) takes text, not [object Object]." })
})

test("describes a quoted argument without a JSON representation as nothing", async () => {
  html("<input aria-label=\"Name\">")
  const result = await createAgent().act({ steps: [{ ref: "Name", action: "setValue", args: [Symbol()] }] })
  expect(result.error).toEqual({ step: 0, message: "setValue on Name (c1) takes text, not nothing." })
})

test("omits marked descendant text from a native option's label and selected display", () => {
  const root = html('<select aria-label="Choice"><option value="public">Public</option></select>')
  const secret = document.createElement("span")
  secret.setAttribute("data-agent-secret", "")
  secret.textContent = " private text"
  get(root, "option").append(secret)
  expect(createAgent().snapshot()).toMatchObject([{
    label: "Choice", value: "Public", items: [{ label: "Public", value: "public" }],
  }])
})

test("omits marked descendant text from the value of a native option that has no value attribute", () => {
  const root = html('<select aria-label="Choice"><option>Public</option></select>')
  const secret = document.createElement("span")
  secret.setAttribute("data-agent-secret", "")
  secret.textContent = " private text"
  get(root, "option").append(secret)
  expect(JSON.stringify(createAgent().snapshot())).not.toContain("private text")
})

test.each(["data-agent-hidden", "data-agent-secret"])("matches only the public text of an implicit native option with %s", async mark => {
  const root = html('<select aria-label="Choice"><option>Start</option><option>Public</option></select>')
  const option = root.querySelectorAll("option")[1]
  const secret = document.createElement("span")
  secret.setAttribute(mark, "")
  secret.textContent = " private text"
  option.append(secret)
  const agent = createAgent()
  expect(await agent.query({ within: "Choice", text: "Public" })).toMatchObject([{
    items: [{ label: "Public", value: "Public" }],
  }])
  for (const guess of [option.value, "Public wrong guess"]) {
    const result = await agent.act({ steps: [{ ref: "Choice", action: "setValue", args: [guess] }] })
    expect(result.ok).toBe(false)
    expect(result.error?.message).toContain("No item")
    expect(root.querySelector("select")!.value).toBe("Start")
  }
  for (const arg of ["Public", "Start", "public"]) {
    const result = await agent.act({ steps: [{ ref: "Choice", action: "setValue", args: [arg] }] })
    expect(result.ok).toBe(true)
    expect(JSON.stringify(result)).not.toContain("private text")
  }
  expect((root.querySelector("select")!).value).toBe("Public private text")
})
