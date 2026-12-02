import { expect, test, vi } from "vitest"
import { createAgent } from "../src"
import type { Allow } from "../src"
import { until } from "../src/dom"
import { get, html } from "./fixtures/dom"

const press = (ref: string) => ({ steps: [{ ref, action: "press" }] })

function approvalGate() {
  let release!: (value: boolean) => void
  const answer = new Promise<boolean>(resolve => { release = resolve })
  const allow = vi.fn<Allow>(step => step.label === "Hold" ? answer : true)
  return { allow, release }
}

test("runs overlapping acts and queries in call order while snapshots read synchronously", async () => {
  const root = html("<button>Hold</button><button>Next</button>")
  const next = get(root, "button:last-child")
  get(root, "button:first-child").onclick = () => { next.textContent = "Middle" }
  next.onclick = () => { next.textContent = "Done" }
  const { allow, release } = approvalGate()
  const agent = createAgent({ allow })
  const first = agent.act(press("Hold"))
  const middle = agent.query({ kind: "button" })
  const second = agent.act(press("Middle"))
  const last = agent.query({ kind: "button" })
  try {
    expect(await until(() => allow.mock.calls.length > 0)).toBe(true)
    expect(agent.snapshot().map(entry => entry.label)).toEqual(["Hold", "Next"])
    expect(allow.mock.calls.map(([step]) => step.label)).toEqual(["Hold"])
  } finally {
    release(true)
  }
  expect((await first).ok).toBe(true)
  expect(await middle).toMatchObject([{ label: "Hold" }, { label: "Middle" }])
  expect((await second).ok).toBe(true)
  expect(await last).toMatchObject([{ label: "Hold" }, { label: "Done" }])
})

test("continues queued calls after an act throws and a query rejects", async () => {
  const root = html("<button>Next</button>")
  const clicked = vi.fn()
  get(root, "button").onclick = clicked
  const agent = createAgent()
  const broken = new Proxy({}, { get: () => { throw new Error("Cannot read input") } })
  const first = expect(agent.act(broken as Parameters<typeof agent.act>[0])).rejects.toThrow("Cannot read input")
  const second = expect(agent.query(broken)).rejects.toThrow("Cannot read input")
  const next = agent.act(press("Next"))
  await Promise.all([first, second])
  expect((await next).ok).toBe(true)
  expect(clicked).toHaveBeenCalledTimes(1)
})

test.each(["before enqueue", "while queued"] as const)("cancels an act %s without running it or delaying later calls", async when => {
  const root = html("<button>Hold</button><button>Cancel me</button><button>Next</button>")
  const cancelledClick = vi.fn()
  get(root, "button:nth-child(2)").onclick = cancelledClick
  const nextClick = vi.fn()
  get(root, "button:last-child").onclick = nextClick
  const { allow, release } = approvalGate()
  const agent = createAgent({ allow })
  const controller = new AbortController()
  const first = agent.act(press("Hold"))
  const nextDone = vi.fn()
  let next: ReturnType<typeof agent.act>
  try {
    expect(await until(() => allow.mock.calls.length > 0)).toBe(true)
    if (when === "before enqueue") controller.abort()
    const cancelled = agent.act(press("Cancel me"), { signal: controller.signal })
    next = agent.act(press("Next")).then(result => { nextDone(); return result })
    if (when === "while queued") controller.abort()
    expect(await cancelled).toEqual({
      ok: false, error: { step: 0, message: "press on Cancel me was cancelled." },
      steps: [], appeared: [], values: {},
    })
    expect(nextClick).not.toHaveBeenCalled()
    expect(nextDone).not.toHaveBeenCalled()
  } finally {
    release(true)
  }
  expect((await first).ok).toBe(true)
  expect((await next).ok).toBe(true)
  expect(allow.mock.calls.map(([step]) => step.label)).toEqual(["Hold", "Next"])
  expect(cancelledClick).not.toHaveBeenCalled()
  expect(nextClick).toHaveBeenCalledTimes(1)
})

test("reports invalid input from an already cancelled act without reading it as a valid step", async () => {
  const agent = createAgent()
  expect(await agent.act({ steps: [] }, { signal: AbortSignal.abort() })).toEqual({
    ok: false,
    error: { step: 0, message: 'act takes { "steps": [{ "ref": "…", "action": "…", "args": […] }] }, not {"steps":[]}. No step ran.' },
    steps: [], appeared: [], values: {},
  })
})

test("cancels the waiting step after dispatch and retains steps already completed", async () => {
  const root = html("<button>First</button><input aria-label='Controlled'><button>Later</button>")
  const firstClick = vi.fn()
  const laterClick = vi.fn()
  get(root, "button:first-child").onclick = firstClick
  get(root, "button:last-child").onclick = laterClick
  const field = root.querySelector("input")!
  const changed = vi.fn(() => { field.value = "" })
  field.oninput = changed
  const agent = createAgent()
  const controller = new AbortController()
  const running = agent.act({ steps: [
    { ref: "First", action: "press" },
    { ref: "Controlled", action: "setValue", args: ["Next"] },
    { ref: "Later", action: "press" },
  ] }, { signal: controller.signal })
  const next = agent.act(press("Later"))
  expect(await until(() => changed.mock.calls.length > 0)).toBe(true)
  controller.abort()
  const result = await running
  expect(result).toMatchObject({
    ok: false, error: { step: 1, message: "setValue on c2 was cancelled. The steps before this one stay done." },
    steps: [{ step: 0, ref: "c1" }],
    values: { "c2 Controlled": "" },
  })
  expect(firstClick).toHaveBeenCalledTimes(1)
  expect((await next).ok).toBe(true)
  expect(laterClick).toHaveBeenCalledTimes(1)
})
