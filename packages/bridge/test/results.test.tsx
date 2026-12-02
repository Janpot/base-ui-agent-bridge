import { expect, test, vi } from "vitest"
import { Select } from "@base-ui/react/select"
import { Dialog } from "@base-ui/react/dialog"
import { Tabs } from "@base-ui/react/tabs"
import { useState } from "react"
import { createAgent } from "../src"
import { escape, until } from "../src/dom"
import { get, html, mount } from "./fixtures/dom"

test("reports changes, gone and appeared for a removed row", async () => {
  const root = html('<ul><li>Alma <button>Remove</button></li><li>Ben <button>Keep</button></li></ul>')
  get(root, "button").onclick = () => {
    get(root, "li").remove()
    get(root, "li").prepend("Retained ")
    root.insertAdjacentHTML("beforeend", "<button>Undo</button>")
  }
  const result = await createAgent().act({ steps: [{ ref: "Alma", action: "press" }] })
  expect(result).toEqual({
    ok: true, steps: [{ step: 0, ref: "c1", result: 'Pressed "Remove".', gone: ["c1 Remove, Alma"],
      changes: [{ component: "button", label: "Keep", key: "row", value: "Retained Ben" }] }],
    appeared: [{ ref: "c3", component: "button", label: "Undo", actions: ["press"] }], values: {},
  })
})

test("paginates 60 native options and leaves a closed Base UI list closed", async () => {
  html(`<label>Countries<select>${Array.from({ length: 60 }, (_, i) => `<option value="${i}">Choice ${i}</option>`).join("")}</select></label>`)
  mount(<Select.Root><Select.Trigger aria-label="Visibility">Choose</Select.Trigger></Select.Root>)
  const agent = createAgent()
  expect(await agent.query({ within: "Countries" })).toMatchObject([{
    items: Array.from({ length: 50 }, (_, i) => ({ value: String(i), label: `Choice ${i}` })),
    more: 10,
  }])
  expect(await agent.query({ within: "Countries", from: 50 })).toMatchObject([{
    items: Array.from({ length: 10 }, (_, i) => ({ value: String(i + 50), label: `Choice ${i + 50}` })),
  }])
  expect(await agent.query({ within: "Visibility" })).toMatchObject([{
    open: false, items: [], note: "Its items show while it's open. act's setValue takes an item's label and opens c2 to find it.",
  }])
})

test("keeps an open dialog beyond the snapshot cap", () => {
  html(Array.from({ length: 105 }, (_, i) => `<button>Button ${i}</button>`).join(""))
  const agent = createAgent()
  expect(agent.snapshot()).toHaveLength(101)
  mount(<Dialog.Root defaultOpen modal={false}>
    <Dialog.Portal><Dialog.Popup><Dialog.Title>Details</Dialog.Title><Dialog.Close>Close</Dialog.Close></Dialog.Popup></Dialog.Portal>
  </Dialog.Root>)
  const listing = agent.snapshot()
  expect(listing).toHaveLength(101)
  expect(listing.slice(-2)).toMatchObject([{ component: "dialog", label: "Details", open: true }, { ref: "more", more: 6 }])
  get(document, "[role=dialog] button").click()
})

test("joins adjacent row text and omits the control's linked name", async () => {
  html('<ul><li><span>Jamie</span><span>Doe</span><span id="linked">Action</span><button aria-labelledby="linked">…</button></li></ul>')
  const agent = createAgent()
  expect(await agent.query({ text: "Jamie Doe" })).toMatchObject([{ label: "Action", row: "Jamie Doe" }])
})

test("returns only acted-on open popups and keys colliding field labels by section", async () => {
  const agent = createAgent()
  const background = html(`
    <section aria-label="Profile"><input aria-label="Name" value="Old"></section>
    <section aria-label="Billing"><input aria-label="Name" value="Invoice"></section>
    <input type="checkbox" aria-label="Ready">
    <select aria-label="Empty"><option></option></select>
    <div role="dialog" aria-labelledby="unrelated"><h2 id="unrelated">Unrelated</h2></div>`)
  mount(<>
    <Select.Root items={[{ value: "eu", label: "Europe" }]} defaultValue="eu" modal={false}>
      <Select.Trigger aria-label="Region"><Select.Value /></Select.Trigger>
      <Select.Portal><Select.Positioner alignItemWithTrigger={false}>
        <Select.Popup><Select.Item value="eu">Europe</Select.Item></Select.Popup>
      </Select.Positioner></Select.Portal>
    </Select.Root>
  </>)
  const initial = agent.snapshot()
  const ref = (label: string) => initial.find(entry => entry.label === label)!.ref
  const names = initial.filter(entry => entry.label === "Name").map(entry => entry.ref)
  try {
    expect(await agent.act({ steps: [
      { ref: names[0], action: "setValue", args: ["New"] },
      { ref: "Ready", action: "setChecked", args: [true] },
      { ref: "Region", action: "setOpen", args: [true] },
    ] })).toEqual({
      ok: true,
      steps: [
        { step: 0, ref: names[0], changes: [{ component: "input", label: "Name", key: "value", value: "New" }] },
        { step: 1, ref: ref("Ready"), changes: [{ component: "checkbox", label: "Ready", key: "checked", value: true }] },
        { step: 2, ref: ref("Region"), changes: [{ component: "select", label: "Region", key: "open", value: true }] },
      ],
      open: [expect.objectContaining({ ref: ref("Region"), open: true })],
      appeared: [],
      values: { [names[0] + " Profile > Name"]: "New", [names[1] + " Billing > Name"]: "Invoice",
        [ref("Ready") + " Ready"]: true, [ref("Empty") + " Empty"]: "" },
    })
  } finally {
    const list = document.querySelector<HTMLElement>('[role=listbox]')
    if (list) escape(list)
    get(background, "[role=dialog]").remove()
    expect(await until(() => !document.querySelector("[role=listbox]:not([data-closed])"))).toBe(true)
  }
})

test("keeps successful step results and final field values when a later step fails", async () => {
  const root = html(`
    <ul><li>Account <input aria-label="Record" value="Before"><button>Remove</button></li></ul>
    <input aria-label="Permanent" value="Before">
    <button>Continue</button>`)
  const remove = get(root, "button")
  remove.onclick = () => {
    get(root, "li").remove()
    root.insertAdjacentHTML("beforeend", '<input aria-label="Added" value="New"><button disabled>Undo</button>')
  }
  const continued = vi.fn()
  get(root, ":scope > button").onclick = continued
  const agent = createAgent()
  const result = await agent.act({ steps: [
    { ref: "Record", action: "setValue", args: ["Changed"] },
    { ref: "Remove", action: "press" },
    { ref: "Permanent", action: "setValue", args: [false] },
    { ref: "Continue", action: "press" },
  ] })
  expect(result).toEqual({
    ok: false,
    error: { step: 2, message: expect.stringContaining("The steps before this one stay done. Send it again with the step after it, 2 steps in one call.") },
    steps: [
      { step: 0, ref: "c1", changes: [{ component: "input", label: "Record", key: "value", value: "Changed" }] },
      { step: 1, ref: "c2", result: 'Pressed "Remove".', gone: ["c1 Record, Account Remove", "c2 Remove, Account"] },
    ],
    appeared: [expect.objectContaining({ ref: "c5", component: "input", label: "Added", value: "New", actions: ["setValue", "clear"] })],
    values: { "c1 Record": "Changed", "c3 Permanent": "Before", "c5 Added": "New" },
  })
  expect(continued).not.toHaveBeenCalled()
})

test("reports open false for a triggerless dialog that leaves the page", async () => {
  const dismiss = vi.fn()
  mount(<Dialog.Root defaultOpen modal={false}>
    <Dialog.Portal><Dialog.Popup><Dialog.Title>Details</Dialog.Title><Dialog.Close onClick={dismiss}>Close</Dialog.Close></Dialog.Popup></Dialog.Portal>
  </Dialog.Root>)
  const result = await createAgent().act({ steps: [{ ref: "Details", action: "press", args: ["Close"] }] })
  expect(result).toEqual({
    ok: true,
    steps: [{ step: 0, ref: "c1", result: 'Pressed "Close". c1 is closed now.',
      gone: ["c1 Details"], changes: [{ component: "dialog", label: "Details", key: "open", value: false }] }],
    appeared: [],
    values: {},
  })
  expect(dismiss).toHaveBeenCalledTimes(1)
})

test.each([10, 11, 12])("reports %s gone fields with names up to the cap and bare refs above it", async count => {
  const root = html('<button>Remove</button><div>' + Array.from({ length: count }, (_, i) =>
    '<input aria-label="Field ' + i + '" value="' + i + '">').join("") + '</div>')
  get(root, "button").onclick = () => get(root, "div").remove()
  const result = await createAgent().act({ steps: [{ ref: "Remove", action: "press" }] })
  const refs = Array.from({ length: 10 }, (_, i) => `c${i + 2}`)
  expect(result.steps[0].gone).toEqual(count === 10
    ? refs.map((ref, i) => `${ref} Field ${i}`) : [...refs, `and ${count - 10} more`])
  expect(result.values).toEqual(Object.fromEntries(Array.from({ length: count }, (_, i) => [`c${i + 2} Field ${i}`, String(i)])))
})

test.each([100, 101])("reports at most 100 values for %s fields", async count => {
  const fields = Array.from({ length: count }, (_, i) => `<input aria-label="Field ${i}" value="${i}">`)
  html('<button>Run</button>' + fields.join(""))
  const result = await createAgent().act({ steps: [{ ref: "Run", action: "press" }] })
  const values = Object.fromEntries(Array.from({ length: 100 }, (_, i) => [`c${i + 2} Field ${i}`, String(i)]))
  expect(result.ok).toBe(true)
  expect(result.values).toEqual(count === 100 ? values : { ...values, more: 1 })
})

test("prioritizes acted-on and changed fields within the value cap", async () => {
  const root = html('<button>Update</button>' + Array.from({ length: 103 }, (_, i) =>
    '<input aria-label="Field ' + i + '" value="' + i + '">').join(""))
  const fields = root.querySelectorAll("input")
  get(root, "button").onclick = () => { fields[102].value = "Changed" }
  const result = await createAgent().act({ steps: [
    { ref: "Field 101", action: "setValue", args: ["101"] },
    { ref: "Update", action: "press" },
  ] })
  expect(result.ok).toBe(true)
  expect(Object.keys(result.values)).toHaveLength(101)
  expect(result.values).toMatchObject({ "c103 Field 101": "101", "c104 Field 102": "Changed", more: 3 })
  expect(result.values["c100 Field 98"]).toBeUndefined()
  expect(result.steps[0]).toEqual({ ref: "c103", step: 0 })
})

test.each([
  [2, "new"], [4, "new"], [6, "new"], [10, "new"], [14, "old"],
] as const)("returns the %s-frame post-press update as %s", async (after, expected) => {
  function Example() {
    const [value, setValue] = useState("old")
    const run = () => {
      let remaining = after
      const update = () => {
        if (--remaining) requestAnimationFrame(update)
        else setValue("new")
      }
      requestAnimationFrame(update)
    }
    return <><input aria-label="Status" value={value} onChange={event => setValue(event.target.value)} />
      <button onClick={run}>Run</button></>
  }
  mount(<Example />)
  const result = await createAgent().act({ steps: [{ ref: "Run", action: "press" }] })
  expect(result).toMatchObject({ ok: true, values: { "c1 Status": expected } })
})

test("diffs and tracks fields first listed during the late-arrival retry", async () => {
  const root = html("<button>Start</button>")
  const start = get(root, "button")
  start.onclick = () => {
    let frame = 0
    const reveal = () => {
      if (!start.isConnected) return
      if (++frame < 14) {
        requestAnimationFrame(reveal)
        return
      }
      root.insertAdjacentHTML("beforeend", '<input aria-label="New" value="Before"><input aria-label="Temporary" value="Saved"><button>Apply</button>')
      get(root, "button:last-child").onclick = () => {
        get(root, '[aria-label="Temporary"]').remove()
        const field = get(root, '[aria-label="New"]') as HTMLInputElement
        field.value = "After"
      }
    }
    requestAnimationFrame(reveal)
  }
  const result = await createAgent().act({ steps: [{ ref: "Start", action: "press" }, { ref: "Apply", action: "press" }] })
  expect(result.ok).toBe(true)
  expect(result.steps[1]).toEqual({
    step: 1, ref: "c4", result: 'Pressed "Apply".', gone: ["c3 Temporary"],
    changes: [{ component: "input", label: "New", key: "value", value: "After" }],
  })
  expect(result.values).toEqual({ "c2 New": "After", "c3 Temporary": "Saved" })
})

test("uses a bare gone ref for an unnamed control", async () => {
  const root = html('<button>Remove</button><input value="Saved">')
  get(root, "button").onclick = () => get(root, "input").remove()
  const result = await createAgent().act({ steps: [{ ref: "Remove", action: "press" }] })
  expect(result.steps[0].gone).toEqual(["c2"])
  expect(result.values).toEqual({ "c2 input": "Saved" })
})

test("removes a step's press result when its target becomes hidden before return", async () => {
  const root = html("<button>Run</button><button>Hide</button>")
  const [run, hide] = root.querySelectorAll("button")
  const clicked = vi.fn()
  run.onclick = clicked
  hide.onclick = () => run.setAttribute("data-agent-hidden", "")
  const result = await createAgent().act({ steps: [{ ref: "Run", action: "press" }, { ref: "Hide", action: "press" }] })
  expect(result.steps).toEqual([{ ref: "c1", step: 0 }, { ref: "c2", step: 1, result: 'Pressed "Hide".' }])
  expect(clicked).toHaveBeenCalledTimes(1)
})

test("omits a field only seen while looking behind and diffs the field the step changes", async () => {
  const root = mount(<Tabs.Root defaultValue="general">
    <Tabs.List aria-label="Settings">
      <Tabs.Tab value="general">General</Tabs.Tab><Tabs.Tab value="preview">Preview</Tabs.Tab><Tabs.Tab value="target">Target</Tabs.Tab>
    </Tabs.List>
    <Tabs.Panel value="general"><input aria-label="Current" defaultValue="Kept" /></Tabs.Panel>
    <Tabs.Panel value="preview"><input aria-label="Preview only" defaultValue="Transient" /></Tabs.Panel>
    <Tabs.Panel value="target"><input aria-label="Editable" defaultValue="Before" /></Tabs.Panel>
  </Tabs.Root>)
  const agent = createAgent()
  try {
    const result = await agent.act({ steps: [{ ref: "Editable", action: "setValue", args: ["After"] }] })
    expect(result.ok).toBe(true)
    expect(result.steps[0].changes).toContainEqual({ component: "input", label: "Editable", key: "value", value: "After" })
    expect(Object.values(result.values)).toEqual(["Target", "After", "Kept"])
    expect(Object.keys(result.values)).not.toContainEqual(expect.stringContaining("Preview only"))
  } finally {
    get(root, "[role=tab]:first-child").click()
    expect(await until(() => !!root.querySelector('[aria-label="Current"]'))).toBe(true)
  }
})
