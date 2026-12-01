import { afterEach, expect, test, vi } from "vitest"
import { createAgent } from "../src"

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
