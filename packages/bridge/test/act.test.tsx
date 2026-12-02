import { afterEach, expect, test, vi } from "vitest"
import { createAgent } from "../src"
import { get, html } from "./fixtures/dom"

const container = document.createElement("div")
afterEach(() => container.remove())

test("verifies input and checkbox changes before pressing Save", async () => {
  document.body.append(container)
  container.innerHTML = '<label>Name<input></label><label>Enabled<input type="checkbox"></label><button>Save</button>'
  const save = vi.fn()
  container.querySelector("button")!.addEventListener("click", save)
  const result = await createAgent().act({ steps: [
    { ref: "Name", action: "setValue", args: ["Atlas"] },
    { ref: "Enabled", action: "setChecked", args: [true] },
    { ref: "Save", action: "press" },
  ] })
  expect(result).toMatchObject({
    ok: true, steps: [
      { changes: [{ key: "value", value: "Atlas" }] },
      { changes: [{ key: "checked", value: true }] },
      { result: 'Pressed "Save".' },
    ],
    values: { "c1 Name": "Atlas", "c2 Enabled": true },
  })
  expect(save).toHaveBeenCalledTimes(1)
})

test("refuses a read-only control and leaves subsequent steps alone", async () => {
  document.body.append(container)
  container.innerHTML = '<label>Name<input readonly></label><button>Save</button>'
  const save = vi.fn()
  const changed = vi.fn()
  container.querySelector("button")!.addEventListener("click", save)
  container.querySelector("input")!.addEventListener("input", changed)
  const result = await createAgent().act({ steps: [
    { ref: "Name", action: "setValue", args: ["Atlas"] },
    { ref: "Save", action: "press" },
  ] })
  expect(result).toMatchObject({ ok: false, error: {
    step: 0, message: "input c1 takes no setValue now. It takes: nothing. Send it again with the step after it, 2 steps in one call.",
  } })
  expect(changed).not.toHaveBeenCalled()
  expect(save).not.toHaveBeenCalled()
})

test.each([
  ["input", "<input>", "setValue, clear"],
  ["textarea", "<textarea></textarea>", "setValue, clear"],
  ["select", "<select><option>One</option></select>", "setValue"],
  ["switch", '<input type="checkbox" role="switch">', "setChecked"],
  ["checkbox", '<input type="checkbox">', "setChecked"],
  ["radio", '<input type="radio">', "setValue"],
  ["tabs", '<div role="tablist"><button role="tab">One</button></div>', "setValue"],
  ["accordion", '<div><div data-index="0"><button data-index="0" aria-expanded="false">More</button></div></div>', "open, close, toggle"],
  ["collapsible", '<button aria-expanded="false">More</button>', "setOpen, press"],
  ["menu", '<button aria-haspopup="menu">Actions</button>', "press, setOpen"],
  ["dialog", '<button aria-haspopup="dialog">Open</button>', "press, setOpen"],
  ["alert-dialog", '<div role="alertdialog"><button>Close</button></div>', "press, setOpen"],
  ["button", "<button>Save</button>", "press"],
] as const)("lists the actions a %s takes when an action is unknown", async (kind, markup, actions) => {
  const root = html(markup)
  const dispatch = vi.fn()
  root.addEventListener("click", dispatch)
  root.addEventListener("input", dispatch)
  root.addEventListener("change", dispatch)
  const result = await createAgent().act({ steps: [{ ref: "c1", action: "invent", args: ["One"] }] })
  expect(result.error).toEqual({ step: 0, message: `${kind} c1 takes no invent now. It takes: ${actions}.` })
  expect(result.steps).toEqual([])
  expect(dispatch).not.toHaveBeenCalled()
})

test("reports how many steps follow a failure after successful steps", async () => {
  const root = html('<input aria-label="Name"><button>Save</button>')
  const save = vi.fn()
  get(root, "button").onclick = save
  const result = await createAgent().act({ steps: [
    { ref: "Name", action: "setValue", args: ["Before"] },
    { ref: "Name", action: "expect", args: ["Before"] },
    { ref: "Name", action: "setValue", args: [true] },
    { ref: "Name", action: "setValue", args: ["After"] },
    { ref: "Save", action: "press" },
  ] })
  expect(result.error).toEqual({ step: 2, message:
    'setValue on Name (c1) takes text, not true. The steps before this one stay done. ' +
    'Send it again with the 2 steps after it, 3 steps in one call.',
  })
  expect(result.steps).toMatchObject([{ step: 0, ref: "c1" }, { step: 1, ref: "c1" }])
  expect(result.values).toEqual({ "c1 Name": "Before" })
  expect(save).not.toHaveBeenCalled()
})

test("a failing final step says only that the earlier steps stay done", async () => {
  html('<input aria-label="Name" value="Before">')
  const result = await createAgent().act({ steps: [
    { ref: "Name", action: "expect", args: ["Before"] },
    { ref: "Name", action: "expect", args: ["After"] },
  ] })
  expect(result.error).toEqual({ step: 1, message: 'Name (c1) is "Before", not "After". The steps before this one stay done.' })
  expect(result.steps).toEqual([{ step: 0, ref: "c1" }])
})

test("reuses a clean settle across read-only steps and disconnects while idle", async () => {
  html('<input aria-label="Name" value="Atlas">')
  const frames = vi.spyOn(window, "requestAnimationFrame")
  const observe = vi.spyOn(MutationObserver.prototype, "observe")
  const disconnect = vi.spyOn(MutationObserver.prototype, "disconnect")
  try {
    const agent = createAgent()
    expect(observe).not.toHaveBeenCalled()
    const result = await agent.act({ steps: [
      { ref: "Name", action: "expect", args: ["Atlas"] },
      { ref: "Name", action: "expect", args: ["Atlas"] },
    ] })
    expect(result.ok).toBe(true)
    expect(frames.mock.calls.length).toBeLessThanOrEqual(2)
    expect(observe).toHaveBeenCalledTimes(1)
    expect(disconnect.mock.contexts).toEqual(observe.mock.contexts)
  } finally {
    disconnect.mockRestore()
    observe.mockRestore()
    frames.mockRestore()
  }
})

test("reports the next step as cancelled when a successful press aborts the call", async () => {
  const root = html("<button>First</button><button>Second</button><button>Third</button>")
  const [first, second, third] = root.querySelectorAll("button")
  const controller = new AbortController()
  first.onclick = () => controller.abort()
  const clicked = vi.fn()
  second.onclick = third.onclick = clicked
  const result = await createAgent().act({ steps: [
    { ref: "First", action: "press" },
    { ref: "Second", action: "press" },
    { ref: "Third", action: "press" },
  ] }, { signal: controller.signal })
  expect(result.error).toEqual({ step: 1, message: "press on Second was cancelled. The steps before this one stay done." })
  expect(result.steps).toEqual([{ step: 0, ref: "c1", result: 'Pressed "First".' }])
  expect(clicked).not.toHaveBeenCalled()
})

test("a check does not extend an earlier press's late-arrival window", async () => {
  const root = html('<button>Start</button><input aria-label="Name" value="Atlas">')
  const clicked = vi.fn()
  get(root, "button").onclick = () => {
    let remaining = 26
    const reveal = () => {
      if (--remaining > 0) requestAnimationFrame(reveal)
      else if (root.isConnected) {
        const late = document.createElement("button")
        late.textContent = "Continue"
        late.onclick = clicked
        root.append(late)
      }
    }
    requestAnimationFrame(reveal)
  }
  const result = await createAgent().act({ steps: [
    { ref: "Start", action: "press" },
    { ref: "Name", action: "expect", args: ["Atlas"] },
    { ref: "Continue", action: "press" },
  ] })
  expect({ error: result.error, steps: result.steps.length, clicks: clicked.mock.calls.length }).toEqual({
    error: { step: 2, message: 'No component "Continue" on the page. Its labels: Start, Name. The steps before this one stay done.' },
    steps: 2,
    clicks: 0,
  })
})

test("retries an expect after a press until an existing field changes", async () => {
  const root = html('<button>Refresh</button><input aria-label="Status" value="Loading">')
  const field = root.querySelector("input")!
  get(root, "button").onclick = () => {
    requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => { field.value = "Ready" })))
  }
  const result = await createAgent().act({ steps: [
    { ref: "Refresh", action: "press" }, { ref: "Status", action: "expect", args: ["Ready"] },
  ] })
  expect(field.value).toBe("Ready")
  expect(result).toMatchObject({ ok: true, steps: [{ step: 0 }, { step: 1 }] })
})

test("cancels a late expectation while waiting for the field to change", async () => {
  const root = html('<button>Refresh</button><input aria-label="Status" value="Loading">')
  const controller = new AbortController()
  get(root, "button").onclick = () => {
    let remaining = 6
    const abort = () => {
      if (--remaining) requestAnimationFrame(abort)
      else controller.abort()
    }
    requestAnimationFrame(abort)
  }
  const result = await createAgent().act({ steps: [
    { ref: "Refresh", action: "press" }, { ref: "Status", action: "expect", args: ["Ready"] },
  ] }, { signal: controller.signal })
  expect(result).toMatchObject({ ok: false, steps: [{ step: 0 }],
    error: { step: 1, message: "expect on Status was cancelled. The steps before this one stay done." },
  })
})

test.each([
  { action: "press", ref: "Start", args: [], expected: true },
  { action: "setChecked", ref: "Enabled", args: [true], expected: false },
])("handles a target arriving 455 ms after $action", async ({ action, ref, args, expected }) => {
  const root = html('<button>Start</button><label>Enabled<input type="checkbox"></label>')
  const clicked = vi.fn()
  let timer: ReturnType<typeof setTimeout> | undefined
  const reveal = () => {
    timer = setTimeout(() => {
      const late = document.createElement("button")
      late.textContent = "Continue"
      late.onclick = clicked
      root.append(late)
    }, 455)
  }
  get(root, "button").onclick = reveal
  get(root, "input").onchange = reveal
  try {
    const result = await createAgent().act({ steps: [
      { ref, action, args },
      { ref: "Continue", action: "press" },
    ] })
    expect(timer).toBeDefined()
    expect(result.ok).toBe(expected)
    expect(clicked).toHaveBeenCalledTimes(expected ? 1 : 0)
    if (!expected) expect(result.error).toMatchObject({ step: 1, message: expect.stringContaining('No component "Continue"') })
  } finally {
    clearTimeout(timer)
  }
})
