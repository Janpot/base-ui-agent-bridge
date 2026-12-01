import { afterEach, expect, test, vi } from "vitest"
import type { Allow } from "../src"
import { createAgent, currentAgentStep } from "../src"

const container = document.createElement("div")
afterEach(() => container.remove())

test("asks for confirmation before dispatch and attributes the approved click", async () => {
  document.body.append(container)
  container.innerHTML = '<button data-agent-confirm=" Delete it. ">Delete</button>'
  const button = container.querySelector("button")!
  const calls = vi.fn(currentAgentStep)
  button.addEventListener("click", calls)
  const input = { steps: [{ ref: "Delete", action: "press" }] }
  expect(await createAgent().act(input)).toMatchObject({
    ok: false, error: { step: 0, message: 'Needs a person: "Delete it.". Ask them to make this change themselves.' },
  })
  expect(calls).not.toHaveBeenCalled()
  const allow = vi.fn<Allow>(() => true)
  expect((await createAgent({ allow }).act(input)).ok).toBe(true)
  expect(allow).toHaveBeenCalledExactlyOnceWith(
    { ref: "c1", component: "button", label: "Delete", action: "press", args: [], confirm: "Delete it." },
    { signal: expect.any(AbortSignal) },
  )
  expect(calls.mock.results[0].value).toEqual(allow.mock.calls[0][0])
  button.click()
  expect(calls.mock.results[1].value).toBeUndefined()
})
