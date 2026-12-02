import { Dialog } from "@base-ui/react/dialog"
import { Input } from "@base-ui/react/input"
import { expect, test } from "vitest"
import { createAgent } from "../src"
import { until } from "../src/dom"
import { get, html, mount } from "./fixtures/dom"

test("uses linked labels in ID order before aria-label, native labels, and title", () => {
  const root = html(`
    <span id="last" aria-label="Last name">Ignored text</span><span id="first">  First   name </span>
    <label for="field">Native one</label><label>Native two
      <input id="field" aria-labelledby="missing first last" aria-label="  Explicit name  " title="Title name">
    </label>`)
  const agent = createAgent()
  const field = get(root, "input")
  expect(agent.snapshot()[0].label).toBe("First name Last name")
  field.removeAttribute("aria-labelledby")
  expect(agent.snapshot()[0].label).toBe("Explicit name")
  field.removeAttribute("aria-label")
  expect(agent.snapshot()[0].label).toBe("Native one Native two")
  get(root, "label[for]").remove()
  root.append(field)
  expect(agent.snapshot()[0].label).toBe("Title name")
})

test("uses legend before title, content before title, and native button value before title", () => {
  html(`
    <fieldset title="Fallback group"><legend>Shipping</legend><label>Air<input type="radio" value="fast"></label></fieldset>
    <button title="Fallback control">  Save <span>draft</span> </button>
    <input type="submit" value="Submit form" title="Fallback submit">
    <button title="Title only"></button>
    <button></button>`)
  expect(createAgent().snapshot().map(({ label }) => label)).toEqual(["Shipping", "Save draft", "Submit form", "Title only", undefined])
})

test("names text fields by placeholder last and reports colliding placeholders", async () => {
  const root = mount(<>
    <button>Search</button>
    <Input placeholder="  Search models...  " />
    <textarea placeholder="Search archive" />
    <Input placeholder="Other name" title="Title name" />
    <button />
  </>)
  get(root, "button:last-child").setAttribute("placeholder", "Ignored")
  const agent = createAgent()
  expect(agent.snapshot().map(entry => entry.label)).toEqual(["Search", "Search models...", "Search archive", "Title name", undefined])
  const step = { ref: "Search", action: "setValue", args: ["vision"] }
  expect((await agent.act({ steps: [step] })).error?.message).toContain("c2 Search models..., c3 Search archive")
  expect((await agent.act({ steps: [{ ...step, ref: "Search models" }] })).ok).toBe(true)
  expect((get(root, "input") as HTMLInputElement).value).toBe("vision")
})

test("a secret field never publishes or resolves its placeholder", async () => {
  mount(<Input type="password" placeholder="CANARY-PLACEHOLDER" defaultValue="CANARY-OLD" />)
  const agent = createAgent()
  const snapshot = agent.snapshot()
  expect(snapshot[0].label).toBeUndefined()
  expect(snapshot[0].value).toBe("[redacted]")
  const miss = await agent.act({ steps: [{ ref: "CANARY", action: "setValue", args: ["CANARY-NEW"] }] })
  expect(miss.ok).toBe(false)
  const result = await agent.act({ steps: [{ ref: snapshot[0].ref, action: "setValue", args: ["CANARY-NEW"] }] })
  expect(result.ok).toBe(true)
  expect(JSON.stringify({ miss, result, snapshot: agent.snapshot() })).not.toContain("CANARY-")
})

test.each(["switch", "checkbox", "radio"])("uses a wrapping label for an unnamed role %s", role => {
  const wrapped = `<label>Wrapped label <span role="${role}" aria-checked="true" style="display:inline-block;width:10px;height:10px"></span></label>`
  const root = html(role === "radio" ? `<div role="radiogroup">${wrapped}</div>` : wrapped)
  const agent = createAgent()
  expect(role === "radio" ? agent.snapshot()[0].items : agent.snapshot()[0].label).toEqual(
    role === "radio" ? [{ label: "Wrapped label", value: "Wrapped label" }] : "Wrapped label",
  )
  get(root, "label").id = "linked"
  get(root, `[role=${role}]`).setAttribute("aria-labelledby", "linked")
  expect(role === "radio" ? agent.snapshot()[0].items?.[0].label : agent.snapshot()[0].label).toBe("Wrapped label")
})

test("skips inaccessible naming sources and their marked descendants", () => {
  html(`
    <div data-agent-secret><span id="foreign">Private label</span></div>
    <div data-agent-hidden><span id="hidden">Hidden label</span></div>
    <span id="label">Public <span hidden>hidden</span><span aria-hidden="true">aria hidden</span>
      <span data-ending-style>exiting</span><span data-agent-hidden>marked hidden</span>
      <span data-agent-secret>marked secret</span><input value="input"><select><option>select</option></select>
      <textarea>textarea</textarea><script type="text/plain">script</script><style>/* style */</style><span>label</span>
    </span>
    <input aria-labelledby="foreign hidden label">
    <div data-agent-secret><span id="shared">Allowed within region</span>
      <input aria-labelledby="shared" value="private">
    </div>`)
  const entries = createAgent().snapshot()
  expect(entries.at(-2)).toMatchObject({ label: "Public label" })
  expect(entries.at(-1)).toMatchObject({ label: "Allowed within region", value: "[redacted]" })
})

test("uses the nearest row and omits the control and its native and linked labels", () => {
  html(`
    <div role="listitem">Outer text
      <div role="row"> First<span>second</span><div> third </div>
        <label id="field-label">Linked label <input aria-labelledby="field-label"></label>
        <label for="field">Native label</label><input id="field">
      </div>
    </div>
    <table><thead><tr><td>Header <button>Head</button></td></tr></thead>
      <tbody><tr><th>Title <button>Column</button></th></tr>
      <tr><th>Mixed <button>Data</button></th><td>Content</td></tr></tbody>
    </table>
    <div role="row"><div role="columnheader">Header <button>ARIA column</button></div></div>
    <li><button>No row text</button></li>`)
  const entries = createAgent().snapshot()
  expect(entries.map(({ label, row }) => [label, row])).toEqual([
    ["Linked label", "First second third Native label"],
    ["Native label", "First second third Linked label"],
    ["Head", undefined], ["Column", undefined], ["Data", "Mixed Content"], ["ARIA column", undefined], ["No row text", undefined],
  ])
})

test("drops a row contained by the popup of the component it describes", () => {
  html(`
    <div role="dialog" id="details" aria-label="Details">
      <li>Nested row <button aria-haspopup="dialog" aria-controls="details">Open</button></li>
    </div>`)
  const [dialog] = createAgent().snapshot()
  expect(dialog).toMatchObject({ component: "dialog", label: "Details" })
  expect(dialog.row).toBeUndefined()
})

test.each([80, 81, 200, 201])("caps full and consecutive shared rows when the source has %s characters", length => {
  const row = "a".repeat(length)
  html(`<li>${row}<button aria-label="First"></button><button aria-label="Second"></button></li><button>Outside</button>
    <li>${row}<button aria-label="Third"></button></li>`)
  expect(createAgent().snapshot().map(({ row }) => row)).toEqual([
    "a".repeat(Math.min(length, 200)), "a".repeat(Math.min(length, 80)), undefined, "a".repeat(Math.min(length, 200)),
  ])
})

test.each([80, 81])("caps labels and each section name independently at %s source characters", length => {
  const name = "L".repeat(length)
  const outer = "S".repeat(length)
  const inner = "T".repeat(length)
  html(`
    <button aria-label="${name}"></button>
    <section aria-label="${outer}">
      <div aria-label="Not a section"><div role="tabpanel" aria-labelledby="selected-tab">
        <div role="region" aria-label="${inner}"><fieldset><legend>Options</legend><div role="group" aria-label="Group">
          <button aria-label="${name}"></button><button aria-label="Unique"></button>
        </div></fieldset></div>
      </div></div>
    </section>
    <span id="selected-tab">Selected tab</span>`)
  expect(createAgent().snapshot().map(({ label, section }) => [label, section])).toEqual([
    [name.slice(0, 80), undefined],
    [name.slice(0, 80), [outer.slice(0, 80), "Selected tab", inner.slice(0, 80), "Options", "Group"].join(" > ")],
    ["Unique", undefined],
  ])
})

test("shows sections only when the component, label, and row all match", () => {
  html(`
    <section aria-label="North"><li>Shared row <button>Update</button></li></section>
    <section aria-label="South"><li>Shared row <button>Update</button></li></section>
    <section aria-label="East"><li>Another row <button>Update</button></li></section>
    <section aria-label="West"><li>Shared row <input aria-label="Update"></li></section>`)
  expect(createAgent().snapshot().map(({ section }) => section)).toEqual(["North", "South", undefined, undefined])
})

test("uses an owned dialog trigger's section and omits sections on a triggerless dialog", () => {
  html(`
    <section aria-label="Settings"><button aria-haspopup="dialog" aria-controls="owned">Open</button></section>
    <div data-base-ui-portal><div id="owned" role="dialog" aria-labelledby="owned-title"><h2 id="owned-title">Details</h2></div></div>
    <section aria-label="Unrelated DOM section"><div role="dialog" aria-labelledby="unowned-title"><h2 id="unowned-title">Details</h2></div></section>`)
  expect(createAgent().snapshot().map(({ label, section }) => [label, section])).toEqual([
    ["Details", "Settings"], ["Details", undefined],
  ])
})

test("gets a control's section from the owner of its dialog portal", async () => {
  const root = mount(<>
    <Dialog.Root modal={false}>
      <section aria-label="Settings"><Dialog.Trigger>Open</Dialog.Trigger></section>
      <Dialog.Portal><Dialog.Popup>
        <Dialog.Title>Details</Dialog.Title><input aria-label="Name" /><Dialog.Close>Close</Dialog.Close>
      </Dialog.Popup></Dialog.Portal>
    </Dialog.Root>
    <section aria-label="Elsewhere"><input aria-label="Name" /></section>
  </>)
  get(root, "button").click()
  expect(await until(() => !!document.querySelector("[role=dialog] input"))).toBe(true)
  try {
    const fields = createAgent().snapshot().filter(entry => entry.component === "input")
    expect(fields.map(({ section }) => section)).toEqual(["Elsewhere", "Settings"])
  } finally {
    get(document, "[role=dialog] button").click()
    expect(await until(() => !document.querySelector("[role=dialog]"))).toBe(true)
  }
})

test("keeps a private field's linked description and error descendants out of other names and help", () => {
  html(`
    <input type="password" aria-label="Token" aria-describedby="hint" aria-errormessage="error">
    <div id="hint"><span id="hint-leaf">Private description</span></div>
    <div id="error"><span id="error-leaf" aria-label="Private error label">Private error</span></div>
    <input aria-labelledby="error-leaf" title="Public name" aria-describedby="hint-leaf">
  `)
  expect(createAgent().snapshot()).toEqual([
    { ref: "c1", component: "input", label: "Token", value: "", text: ["[redacted]"], actions: ["setValue", "clear"] },
    { ref: "c2", component: "input", label: "Public name", value: "", actions: ["setValue", "clear"] },
  ])
})

test.each([200, 201])("trims and caps confirmation with %s source characters", length => {
  html(`<div data-agent-confirm="  ${"c".repeat(length)}  ">
    <button>Inherits</button><button data-agent-confirm="  ">Default</button>
    <button data-agent-confirm=" Override ">Override</button>
  </div><button>Unmarked</button>`)
  expect(createAgent().snapshot().map(({ confirm }) => confirm)).toEqual([
    "c".repeat(200), "This needs a person.", "Override", undefined,
  ])
})

test("omits a description linked directly to a descendant of a hidden subtree", () => {
  html('<div hidden><span id="hint">Hidden text</span></div><input aria-label="Name" aria-describedby="hint">')
  expect(createAgent().snapshot()[0].text).toBeUndefined()
})

test("omits a description linked directly to a descendant of an aria-hidden subtree", () => {
  html('<div aria-hidden="true"><span id="hint">Hidden text</span></div><input aria-label="Name" aria-describedby="hint">')
  expect(createAgent().snapshot()[0].text).toBeUndefined()
})
