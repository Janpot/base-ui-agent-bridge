import { Tabs } from "@base-ui/react/tabs"
import { expect, test, vi } from "vitest"
import { createAgent } from "../src"
import { get, html, mount } from "./fixtures/dom"

const run = (ref: string, action: string, ...args: unknown[]) => createAgent().act({ steps: [{ ref, action, args }] })

test.each([
  ["wrong text type", '<input aria-label="Name">', "Name", "setValue", [{ name: "Atlas" }],
    'setValue on Name (c1) takes text, not {"name":"Atlas"}.'],
  ["private text type", '<input type="password" aria-label="Password" value="CANARY-OLD">', "Password", "setValue", [{ value: "CANARY-NEW" }],
    'setValue on Password (c1) takes text, not "[redacted]".'],
  ["text too long", '<textarea aria-label="Notes" maxlength="3"></textarea>', "Notes", "setValue", ["four"],
    "setValue on Notes (c1) takes at most 3 characters, not 4."],
  ["wrong checked type", '<input type="checkbox" aria-label="Active">', "Active", "setChecked", ["true"],
    'setChecked on Active (c1) takes true or false, not "true".'],
  ["private open type", '<button aria-expanded="false" aria-label="More" data-agent-secret>CANARY-TRIGGER</button>', "More", "setOpen", ["CANARY-ARG"],
    'setOpen on More (c1) takes true or false, not "[redacted]".'],
  ["private expect", '<input type="password" aria-label="Password" value="CANARY-OLD">', "Password", "expect", ["CANARY-ARG"],
    "Password (c1) is private, so expect can't check it."],
  ["unset expect", "<button>Save</button>", "Save", "expect", [true],
    "Save (c1) is null, not true."],
  ["item list", '<select aria-label="Plan"><option>Basic</option></select>', "Plan", "setValue", [["Basic"]],
    "setValue on Plan (c1) takes one item, not a list."],
  ["accordion item required", '<div aria-label="Sections"><div data-index="0"><button data-index="0" aria-expanded="false">Notes</button></div>' +
    '<div data-index="1"><button data-index="1" aria-expanded="false">Details</button></div></div>',
    "Sections", "open", [], "open on Sections (c1) takes one of its items: Notes, Details."],
  ["private accordion item required", '<div aria-label="Sections" data-agent-secret><div data-index="0"><button data-index="0" aria-expanded="false">CANARY-ITEM</button></div>' +
    '<div data-index="1"><button data-index="1" aria-expanded="false">CANARY-OTHER</button></div></div>',
    "Sections", "close", [], "close on Sections (c1) takes one of its items."],
  ["no available item", '<select aria-label="Plan"></select>', "Plan", "setValue", ["Missing"],
    'No item "Missing" in Plan (c1). Its items: none.'],
  ["the listbox has not arrived", '<button role="combobox" aria-haspopup="listbox" aria-expanded="true" aria-label="Plan">Choose</button>',
    "Plan", "setValue", ["Missing"], 'No item "Missing" in Plan (c1). Its items: none.'],
  ["an unknown item in a short list", '<select aria-label="Plan"><option>Basic</option><option>Premium</option></select>',
    "Plan", "setValue", ["Missing"], 'No item "Missing" in Plan (c1). Its items: Basic, Premium.'],
  ["no matching private item", '<select aria-label="Plan" data-agent-secret><option>CANARY-ITEM</option></select>', "Plan", "setValue", ["CANARY-ARG"],
    "No matching item in Plan (c1)."],
  ["duplicated item label", '<select aria-label="Plan"><option value="basic-a">Résumé</option><option value="basic-b">Resume</option></select>', "Plan", "setValue", ["RESUME"],
    '"RESUME" names 2 items in Plan (c1): basic-a, basic-b. Use a value.'],
  ["duplicated private item value", '<select aria-label="Plan" data-agent-secret><option value="CANARY-ARG">CANARY-A</option><option value="CANARY-ARG">CANARY-B</option></select>',
    "Plan", "setValue", ["CANARY-ARG"], '"[redacted]" names 2 items in Plan (c1). Use a value.'],
  ["disabled item", '<select aria-label="Plan"><option>Basic</option><option disabled>Premium</option></select>', "Plan", "setValue", ["Premium"],
    '"Premium" in Plan (c1) is disabled now.'],
  ["disabled private item", '<select aria-label="Plan" data-agent-secret><option>Basic</option><option disabled>CANARY-ITEM</option></select>', "Plan", "setValue", ["CANARY-ITEM"],
    '"[redacted]" in Plan (c1) is disabled now.'],
  ["no matching button", "<button>Save</button>", "Save", "press", ["Submit"],
    'No button "Submit" in c1. Buttons: Save.'],
  ["no available buttons", '<div role="dialog" aria-label="Details"><p>Open details</p></div>', "Details", "press", ["Submit"],
    'No button "Submit" in c1. Buttons: none.'],
  ["no matching private button", '<div role="dialog" aria-label="Details" data-agent-secret><button>CANARY-ITEM</button></div>', "Details", "press", ["CANARY-ARG"],
    "No matching button in c1."],
  ["disabled button", '<div role="dialog" aria-label="Details"><button disabled>Close</button></div>', "Details", "press", ["Close"],
    '"Close" in c1 is disabled now.'],
  ["ambiguous private button", '<div role="dialog" aria-label="Details" autocomplete="cc-name"><button>CANARY-ITEM</button><button>CANARY-ITEM</button></div>',
    "Details", "press", ["CANARY-ITEM"], '"[redacted]" names 2 buttons in c1. Use the whole text of one.'],
] as const)("gives the exact error for %s", async (_, markup, ref, action, args, message) => {
  const root = html(markup)
  expect((await run(ref, action, ...args)).error).toEqual({ step: 0, message })
  root.querySelector('[role="dialog"]')?.remove()
})

test("a missing item names one other listed owner and keeps the remaining-step instruction", async () => {
  const root = html('<select aria-label="Plan"><option>Basic</option></select>' +
    '<select aria-label="Billing"><option>Annual</option></select>' +
    '<select aria-label="Private CANARY-OWNER" data-agent-secret><option>Annual</option></select><button>Save</button>')
  const agent = createAgent()
  const steps = [{ ref: "Plan", action: "setValue", args: ["Annual"] }, { ref: "Save", action: "press" }]
  const miss = 'No item "Annual" in Plan (c1). Its items: Basic.'
  const retry = " Send it again with the step after it, 2 steps in one call."
  expect((await agent.act({ steps })).error?.message).toBe(miss + " It is in Billing (c2)." + retry)
  root.insertAdjacentHTML("beforeend", '<select aria-label="Reports"><option>Annual</option></select>')
  expect((await agent.act({ steps })).error?.message).toBe(miss + retry)
  get(root, '[aria-label="Billing"]').remove()
  get(root, '[aria-label="Reports"]').remove()
  expect((await agent.act({ steps })).error?.message).toBe(miss + retry)
})

test.each([20, 21, 22])("lists at most 20 items in an error for %s choices", async count => {
  const items = Array.from({ length: count }, (_, i) => `Plan ${i + 1}`)
  html(`<select aria-label="Plan">${items.map(label => `<option>${label}</option>`).join("")}</select>`)
  expect((await run("Plan", "setValue", "Missing")).error).toEqual({ step: 0, message:
    'No item "Missing" in Plan (c1). Its items: Plan 1, Plan 2, Plan 3, Plan 4, Plan 5, Plan 6, Plan 7, Plan 8, Plan 9, Plan 10, ' +
    'Plan 11, Plan 12, Plan 13, Plan 14, Plan 15, Plan 16, Plan 17, Plan 18, Plan 19, Plan 20' + (count > 20 ? ', ….' : '.'),
  })
})

test("names the different value the page actually accepted", async () => {
  const root = html('<input aria-label="Name" value="Old">')
  const input = get(root, "input") as HTMLInputElement
  input.oninput = () => { input.value = "Different" }
  expect((await run("Name", "setValue", "Wanted")).error).toEqual({ step: 0, message:
    'setValue on Name (c1) took "Different", not "Wanted". It is "Different" now.',
  })
})

test("omits a private value that changed to something unexpected", async () => {
  const root = html('<div role="radiogroup" aria-label="Plan" data-agent-secret>' +
    '<button role="radio" aria-label="CANARY-OLD" aria-checked="true">Old</button>' +
    '<button role="radio" aria-label="CANARY-WANTED" aria-checked="false">Wanted</button>' +
    '<button role="radio" aria-label="CANARY-DIFFERENT" aria-checked="false">Different</button></div>')
  const [before, target, after] = root.querySelectorAll("button")
  target.onclick = () => {
    before.setAttribute("aria-checked", "false")
    after.setAttribute("aria-checked", "true")
  }
  expect((await run("Plan", "setValue", "CANARY-WANTED")).error).toEqual({ step: 0, message:
    'setValue on Plan (c1) didn\'t take: it is still "[redacted]".',
  })
})

test("reports an unchanged input value after the page vetoes a change", async () => {
  const root = html('<input aria-label="Name" value="Before">')
  const input = get(root, "input") as HTMLInputElement
  input.oninput = () => { input.value = "Before" }
  expect((await run("Name", "setValue", "Wanted")).error).toEqual({ step: 0, message:
    'setValue on Name (c1) didn\'t take: it is still "Before".',
  })
})

test("reports null when a radio group still has no choice", async () => {
  html('<div role="radiogroup" aria-label="Plan"><button role="radio" aria-checked="false" aria-label="Basic">Basic</button></div>')
  expect((await run("Plan", "setValue", "Basic")).error).toEqual({ step: 0, message:
    "setValue on Plan (c1) didn't take: it is still null.",
  })
})

test("says that pressing a menu checkbox changed nothing when it stays unchecked", async () => {
  const root = html('<button aria-haspopup="menu" aria-controls="actions">Actions</button>' +
    '<div role="menu" id="actions"><button role="menuitemcheckbox" aria-checked="false">Flag</button></div>')
  expect((await run("Actions", "press", "Flag")).error).toEqual({ step: 0, message:
    "press on Actions (c1) changed nothing: it is still false.",
  })
  get(root, "[role=menu]").remove()
})

test.each(["label", "reference"])("says a marked component is hidden when named by %s", async by => {
  const root = html('<button>Save</button>')
  const agent = createAgent()
  const [{ ref }] = agent.snapshot()
  get(root, "button").setAttribute("data-agent-hidden", "")
  const named = by === "label" ? "Save" : ref
  expect((await agent.act({ steps: [{ ref: named, action: "press" }] })).error).toEqual({ step: 0, message:
    `"${named}" isn't available to agents here. Ask the person.`,
  })
})

test.each([
  ["aria-label", '<button data-agent-hidden aria-label="Save">Submit</button>'],
  ["aria-labelledby", '<span id="save-label">Save</span><button data-agent-hidden aria-labelledby="save-label">Submit</button>'],
  ["a wrapping label", '<label>Save<input data-agent-hidden></label>'],
  ["title", '<input data-agent-hidden title="Save">'],
  ["placeholder", '<input data-agent-hidden placeholder="Save">'],
] as const)("recognizes a hidden control by %s", async (_, markup) => {
  html(markup)
  expect((await run("Save", "press")).error).toEqual({ step: 0, message: '"Save" isn\'t available to agents here. Ask the person.' })
})

test("says a previously listed ref is unavailable when its control is no longer visible", async () => {
  const root = html("<button>Save</button>")
  const agent = createAgent()
  const [{ ref }] = agent.snapshot()
  get(root, "button").hidden = true
  expect((await agent.act({ steps: [{ ref, action: "press" }] })).error).toEqual({ step: 0, message:
    "c1 isn't available to agents now.",
  })
})

test.each([
  ["hidden", "data-agent-hidden", "c1 isn't available to agents now."],
  ["disabled", "disabled", "button c1 is disabled now."],
] as const)("uses the generic error when a private button becomes %s during approval", async (_, mark, message) => {
  const root = html('<button data-agent-secret aria-label="Save">CANARY</button>')
  const button = get(root, "button")
  const click = vi.fn()
  button.onclick = click
  const agent = createAgent({ allow: () => { button.setAttribute(mark, ""); return true } })
  expect((await agent.act({ steps: [{ ref: "Save", action: "press" }] })).error).toEqual({ step: 0, message })
  expect(click).not.toHaveBeenCalled()
})

function cover(content: string) {
  return html('<button>Save</button><div data-base-ui-portal>' +
    '<div role="presentation" data-base-ui-inert style="position: fixed; inset: 0; z-index: 1"></div>' +
    content + '</div>')
}

test.each([
  ["an identified dialog", '<div role="dialog" aria-label="Details"><button>Close</button></div>',
    "Save (c1) is behind Details (c2), which is open. Finish that or close it first."],
  ["an unidentified backdrop", "", "Save (c1) is behind what is open. Finish that or close it first."],
] as const)("describes a failed hit test behind %s", async (_, content, message) => {
  const root = cover(content)
  const click = vi.fn()
  get(root, "button").onclick = click
  expect((await run("Save", "press")).error).toEqual({ step: 0, message })
  expect(click).not.toHaveBeenCalled()
  get(root, "[data-base-ui-portal]").remove()
})

test.each([
  ["public buttons", '<div role="dialog" aria-label="Details"><button>Close</button><button>Continue</button></div>',
    'No component "Missing" on the page. Its labels: Save, Details. Details (c2) is open over the rest of the page, with the buttons Close, Continue: finish it or close it before a step on what it covers.'],
  ["private buttons", '<div role="dialog" aria-label="Details" data-agent-secret><button>CANARY-ITEM</button></div>',
    'No component "Missing" on the page. Its labels: Save, Details. Details (c2) is open over the rest of the page: finish it or close it before a step on what it covers.'],
] as const)("describes a miss under a dialog with %s", async (_, content, message) => {
  const root = cover(content)
  expect((await run("Missing", "press")).error).toEqual({ step: 0, message })
  get(root, "[data-base-ui-portal]").remove()
})

test("says there are no labels when the page has no components", async () => {
  expect((await run("Missing", "press")).error).toEqual({ step: 0, message:
    'No component "Missing" on the page. Its labels: none.',
  })
})

test.each([30, 31])("lists at most 30 distinct live labels in a miss with %s labels", async count => {
  const labels = Array.from({ length: count }, (_, i) => String.fromCharCode(65 + i % 26) + (i < 26 ? "" : "2"))
  html(['A', ...labels].map(label => `<button>${label}</button>`).join(""))
  expect((await run("Missing", "press")).error).toEqual({ step: 0, message:
    'No component "Missing" on the page. Its labels: A, B, C, D, E, F, G, H, I, J, K, L, M, N, O, P, Q, R, S, T, U, V, W, X, Y, Z, A2, B2, C2, D2.',
  })
})

test("lists a confirmation-marked tab the walk skips and omits private tab names", async () => {
  const root = html('<div role="tablist" aria-label="Pages"><button role="tab" aria-selected="true">First</button>' +
    '<button role="tab" data-agent-confirm="Open Second">Second</button></div>' +
    '<div role="tablist" aria-label="Private pages" data-agent-secret><button role="tab">CANARY-ITEM</button></div>')
  const clicked = vi.fn()
  get(root, "[data-agent-confirm]").onclick = clicked
  expect((await run("Missing", "press")).error).toEqual({ step: 0, message:
    'No component "Missing" on the page. Its labels: Pages, Private pages. It may be behind one of these, which a step can open first: Pages (c1): Second.',
  })
  expect(clicked).not.toHaveBeenCalled()
})

test.each([8, 9, 10])("lists at most eight labels from a closed place with %s controls", async count => {
  mount(<Tabs.Root defaultValue="general">
    <Tabs.List aria-label="Settings"><Tabs.Tab value="general">General</Tabs.Tab>
      <Tabs.Tab value="billing">Billing</Tabs.Tab><Tabs.Tab value="shipping">Shipping</Tabs.Tab></Tabs.List>
    <Tabs.Panel value="general">General</Tabs.Panel>
    <Tabs.Panel value="billing">{Array.from({ length: count }, (_, i) => <button key={i}>Plan {i + 1}</button>)}</Tabs.Panel>
    <Tabs.Panel value="shipping"><button>Address</button></Tabs.Panel>
  </Tabs.Root>)
  expect((await run("Missing", "press")).error).toEqual({ step: 0, message:
    'No component "Missing" on the page. Its labels: Settings. Behind what is closed: ' +
    'Billing: Plan 1, Plan 2, Plan 3, Plan 4, Plan 5, Plan 6, Plan 7, Plan 8' +
    (count > 8 ? ` and ${count - 8} more` : "") + '. Shipping: Address.',
  })
})

test("names every closed section that contains the same component", async () => {
  mount(<Tabs.Root defaultValue="general">
    <Tabs.List aria-label="Settings"><Tabs.Tab value="general">General</Tabs.Tab>
      <Tabs.Tab value="billing">Billing</Tabs.Tab><Tabs.Tab value="shipping">Shipping</Tabs.Tab></Tabs.List>
    <Tabs.Panel value="general">General</Tabs.Panel>
    <Tabs.Panel value="billing"><button>Save</button></Tabs.Panel>
    <Tabs.Panel value="shipping"><button>Save</button></Tabs.Panel>
  </Tabs.Root>)
  expect((await run("Save", "press")).error).toEqual({ step: 0, message:
    '"Save" is in 2 closed sections: Billing, Shipping. Put the one you mean first, like "Billing > Save".',
  })
})

test.each([
  ["app refusal", "", "The app refused press on c1."],
  ["person refusal", 'data-agent-confirm="Delete this record"', 'The person said no to "Delete this record".'],
] as const)("describes %s verbatim", async (_, mark, message) => {
  const root = html(`<button ${mark}>Delete</button>`)
  const click = vi.fn()
  get(root, "button").onclick = click
  const agent = createAgent({ allow: () => false })
  expect((await agent.act({ steps: [{ ref: "Delete", action: "press" }] })).error).toEqual({ step: 0, message })
  expect(click).not.toHaveBeenCalled()
})

test.each([[25, "25 ms"], [1000, "1 seconds"]] as const)("reports a %s ms approval timeout verbatim", async (timeout, duration) => {
  html("<button>Save</button>")
  const agent = createAgent({ timeout, allow: () => new Promise<boolean>(() => {}) })
  const result = await agent.act({ steps: [{ ref: "Save", action: "press" }, { ref: "Save", action: "press" }] })
  expect(result.error).toEqual({ step: 0, message:
    `No answer to press on c1 in ${duration}, so it didn't run. The page asks before an agent's step and nobody answered: tell the person what you could and couldn't do before trying again.`,
  })
  expect(result.steps).toEqual([])
})

test("reports cancellation of a step waiting for approval", async () => {
  html("<button>Save</button>")
  const controller = new AbortController()
  const agent = createAgent({ allow: () => { controller.abort(); return false } })
  const result = await agent.act({ steps: [{ ref: "Save", action: "press" }, { ref: "Save", action: "press" }] }, { signal: controller.signal })
  expect(result.error).toEqual({ step: 0, message: "press on c1 was cancelled." })
  expect(result.steps).toEqual([])
})

test.each([
  ["no query filters", {}, "query takes text, within, kind or closed. snapshot lists what is on the page."],
  ["from without within", { from: 2, kind: "select" }, 'from goes with within and counts the items to skip, like { "within": "Country", "from": 50 }.'],
  ["fractional from", { within: "Country", from: 1.5 }, 'from goes with within and counts the items to skip, like { "within": "Country", "from": 50 }.'],
  ["negative from", { within: "Country", from: -1 }, 'from goes with within and counts the items to skip, like { "within": "Country", "from": 50 }.'],
] as const)("explains %s in query", async (_, input, error) => {
  expect(await createAgent().query(input)).toEqual({ error })
})

test("appends the unread-closed message when a closed query throws a string", async () => {
  mount(<Tabs.Root defaultValue="general">
    <Tabs.List><Tabs.Tab value="general">General</Tabs.Tab><Tabs.Tab value="billing">Billing</Tabs.Tab></Tabs.List>
    <Tabs.Panel value="general">General</Tabs.Panel><Tabs.Panel value="billing">Billing</Tabs.Panel>
  </Tabs.Root>)
  const agent = createAgent({ allow: () => { throw "Unavailable" } })
  expect(await agent.query({ closed: true })).toEqual({ error: "Unavailable What is closed wasn't read." })
})
