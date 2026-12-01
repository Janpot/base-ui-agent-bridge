import { expect, test, vi } from "vitest"
import golden from "../../../docs/research/golden-act-call.json"
import { createAgent } from "../src"
import type { AgentStep } from "../src"
import { get, html } from "./fixtures/dom"

const shape = '{ "ref": "…", "action": "…", "args": […] }'
const press = { ref: "Save", action: "press" }
test.each([
  [[press], 0, `act takes { "steps": [${shape}] }, not a list on its own.`],
  [press, 0, `act takes { "steps": [${shape}] }, not a step on its own.`],
  [{ steps: [] }, 0, `act takes { "steps": [${shape}] }, not {"steps":[] }.`.replace("[] }", "[]}")],
  [{ steps: [press], tool: "act" }, 0, 'act takes "steps" and nothing else, not "tool".'],
  [{ steps: [press, null] }, 1, `steps[1] is null, not ${shape}.`],
  [{ steps: [press, { ...press, value: true }] }, 1, `steps[1] has "value", which a step doesn't take: a step is ${shape}. A value goes in "args", like "args": [true].`],
  [{ steps: [press, { ...press, args: [], value: true }] }, 1, `steps[1] has "value", which a step doesn't take: a step is ${shape}.`],
  [{ steps: [press, { ...press, ref: " " }] }, 1, "steps[1] needs a ref: a component's ref from snapshot, or its label."],
  [{ steps: [press, { ref: "Save", action: "" }] }, 1, 'steps[1], on "Save", needs an action, like "press".'],
  [{ steps: [press, { ...press, args: "go" }] }, 1, 'steps[1] takes "args" as a list, like "args": ["go"], not "go".'],
  [{ steps: [press, { ref: "Name", action: "setValue" }] }, 1, 'setValue on "Name" needs its value, as "args": [value].'],
  [{ steps: [press, { ref: "Name", action: "expect", args: [] }] }, 1, 'expect on "Name" needs what to check, as "args": [value].'],
  [golden, 0, 'act takes { "steps": [' + shape + '] }, not {"note":"The act call Claude Sonnet 5.5 sent to UI SDK\'s bri….'],
] as const)("validates the whole call %#", async (input, step, message) => {
  const root = html("<button>Save</button>")
  const called = vi.fn()
  get(root, "button").onclick = called
  const result = await createAgent().act(input as unknown as { steps: AgentStep[] })
  expect(result).toEqual({ ok: false, error: { step, message: `${message} No step ran.` }, steps: [], values: {}, appeared: [] })
  expect(called).not.toHaveBeenCalled()
})

test("stops on the first runtime failure without rollback", async () => {
  const root = html("<label>Name<input></label><button>Save</button>")
  const save = vi.fn()
  get(root, "button").onclick = save
  const result = await createAgent().act({ steps: [
    { ref: "Name", action: "setValue", args: ["Atlas"] },
    { ref: "Name", action: "expect", args: ["Apollon"] },
    press,
  ] })
  expect(result.error).toEqual({ step: 1, message: 'Name (c1) is "Atlas", not "Apollon". The steps before this one stay done. Send it again with the step after it, 2 steps in one call.' })
  expect((get(root, "input") as HTMLInputElement).value).toBe("Atlas")
  expect(save).not.toHaveBeenCalled()
})
