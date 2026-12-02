import { Tabs } from "@base-ui/react/tabs"
import { afterEach, expect, test, vi } from "vitest"
import { agentTools, createAgent, registerTools } from "../src"
import type { AgentAction, Allow } from "../src"
import { get, html, mount } from "./fixtures/dom"
import { until } from "../src/dom"

interface Tool {
  name: string
  description: string
  inputSchema: object
  annotations: { readOnlyHint: boolean; untrustedContentHint: boolean; consequentialHint: boolean }
  execute(input?: unknown, context?: { signal: AbortSignal }): Promise<unknown>
}

const modelContext = () => {
  const tools = new Map<string, Tool>()
  const signals: AbortSignal[] = []
  Object.defineProperty(document, "modelContext", { configurable: true, value: {
    registerTool(tool: Tool, options: { signal: AbortSignal }) {
      tools.set(tool.name, tool)
      signals.push(options.signal)
      return Promise.resolve()
    },
  } })
  return { tools, signals }
}

afterEach(() => Reflect.deleteProperty(document, "modelContext"))

test("registers three annotated tools and unregisters them with one abort", async () => {
  html("<button>Save</button>")
  mount(<Tabs.Root defaultValue="general">
    <Tabs.List><Tabs.Tab value="general">General</Tabs.Tab><Tabs.Tab value="more">More</Tabs.Tab></Tabs.List>
    <Tabs.Panel value="general">Initial</Tabs.Panel><Tabs.Panel value="more"><button>Hidden action</button></Tabs.Panel>
  </Tabs.Root>)
  const { tools, signals } = modelContext()
  const asks: string[] = []
  const allow = (name: string) => (step: AgentAction) => (asks.push(`${name}:${step.action}`), true)
  const dispose = registerTools(createAgent({ allow: allow("page") }), { allow: allow("registration") })
  expect([...tools.keys()]).toEqual(["act", "query", "snapshot"])
  for (const [name, tool] of tools) expect(tool.annotations).toEqual({
    readOnlyHint: name === "snapshot", untrustedContentHint: true, consequentialHint: name === "act",
  })
  expect(await tools.get("snapshot")!.execute()).toEqual(expect.arrayContaining([expect.objectContaining({ label: "Save" })]))
  expect(await tools.get("query")!.execute({ text: "Save" })).toMatchObject([{ label: "Save" }])
  expect(await tools.get("act")!.execute({ steps: [{ ref: "Save", action: "press" }] })).toMatchObject({ ok: true })
  expect(await tools.get("query")!.execute({ text: "Hidden action", closed: true })).toMatchObject([
    { label: "Hidden action", offPage: true, section: "More" },
  ])
  expect(asks).toEqual(["page:press", "registration:press", "page:setValue", "registration:setValue"])
  dispose()
  expect(signals).toHaveLength(3)
  expect(signals.every(signal => signal.aborted)).toBe(true)
})

test("turns thrown tool failures into tool-shaped results and rejects a missing allow", async () => {
  const { tools } = modelContext()
  const agent = createAgent()
  expect(() => registerTools(agent, {} as Parameters<typeof registerTools>[1])).toThrow(
    "registerTools needs an `allow` that decides each step.",
  )
  const dispose = registerTools(agent, { allow: vi.fn(() => true) })
  try {
    expect(await tools.get("act")!.execute(new Proxy({}, { get: () => { throw new Error("Broken input") } })))
      .toEqual({ ok: false, error: { step: 0, message: "Broken input" } })
    expect(await tools.get("query")!.execute(null)).toMatchObject({ error: expect.any(String) })
  } finally {
    dispose()
  }
})

test("returns a cleanup function when there is no model context", () => {
  Reflect.deleteProperty(document, "modelContext")
  const allow = vi.fn<Allow>()
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
  try {
    const dispose = registerTools(createAgent(), { allow })
    expect(dispose).toBeTypeOf("function")
    dispose()
    expect(warn).not.toHaveBeenCalled()
    expect(allow).not.toHaveBeenCalled()
  } finally {
    warn.mockRestore()
  }
})

test("reports registration failures when the model context has no registerTool", () => {
  Object.defineProperty(document, "modelContext", { configurable: true, value: {} })
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
  try {
    const dispose = registerTools(createAgent(), { allow: () => true })
    expect(warn.mock.calls).toEqual(["act", "query", "snapshot"].map(name => [
      `registerTools couldn't register ${name}.`, expect.any(TypeError),
    ]))
    dispose()
  } finally {
    warn.mockRestore()
  }
})

test.each([
  ["NotAllowedError", new DOMException("Unavailable", "NotAllowedError"), false, false],
  ["AbortError", new DOMException("Aborted", "AbortError"), false, false],
  ["an unexpected named error", new Error("Missing capability"), false, true],
  ["an unnamed error", { detail: "Missing capability" }, false, true],
  ["a null reason", null, false, true],
  ["a thrown string", "Busy", true, true],
] as const)("continues registering after %s", async (_name, failure, throws, reports) => {
  const registerTool = vi.fn((tool: Tool) => {
    if (tool.name !== "act") return
    if (throws) throw failure
    return Promise.reject(failure)
  })
  Object.defineProperty(document, "modelContext", { configurable: true, value: { registerTool } })
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
  try {
    const dispose = registerTools(createAgent(), { allow: () => true })
    await Promise.resolve()
    expect(registerTool.mock.calls.map(([tool]) => tool.name)).toEqual(["act", "query", "snapshot"])
    expect(warn.mock.calls).toEqual(reports ? [["registerTools couldn't register act.", failure]] : [])
    dispose()
  } finally {
    warn.mockRestore()
  }
})

test("registers the published definitions under a shared signal and aborts it only once", () => {
  const registerTool = vi.fn<(tool: Tool, options: { signal: AbortSignal }) => void>()
  Object.defineProperty(document, "modelContext", { configurable: true, value: { registerTool } })
  const dispose = registerTools(createAgent(), { allow: () => true })
  expect(registerTool.mock.calls.map(([{ name, description, inputSchema }]) => ({ name, description, inputSchema }))).toEqual(agentTools)
  const signals = registerTool.mock.calls.map(([, { signal }]) => signal)
  expect(signals).toHaveLength(3)
  expect(signals.every(signal => signal === signals[0] && !signal.aborted)).toBe(true)
  const aborted = vi.fn()
  signals[0].addEventListener("abort", aborted)
  dispose()
  dispose()
  expect(aborted).toHaveBeenCalledTimes(1)
  expect(signals.every(signal => signal.aborted)).toBe(true)
})

test.each(["page", "registration"] as const)("does not dispatch when %s approval refuses", async refusedBy => {
  const { tools } = modelContext()
  const root = html("<button>Save</button>")
  const clicked = vi.fn()
  get(root, "button").onclick = clicked
  const page = vi.fn<Allow>(async () => refusedBy !== "page")
  const registration = vi.fn<Allow>(async () => false)
  const dispose = registerTools(createAgent({ allow: page }), { allow: registration })
  try {
    expect(await tools.get("act")!.execute({ steps: [{ ref: "Save", action: "press" }] })).toMatchObject({
      ok: false, error: { step: 0, message: "The app refused press on c1." },
    })
    expect(page).toHaveBeenCalledTimes(1)
    expect(registration).toHaveBeenCalledTimes(refusedBy === "page" ? 0 : 1)
    if (refusedBy === "registration") expect(registration.mock.calls[0]).toEqual(page.mock.calls[0])
    expect(clicked).not.toHaveBeenCalled()
  } finally {
    dispose()
  }
})

test("returns a thrown snapshot failure as an error without asking for approval", async () => {
  const { tools } = modelContext()
  const allow = vi.fn<Allow>()
  const agent = createAgent({ allow })
  const snapshot = vi.spyOn(agent, "snapshot").mockImplementation(() => { throw "Cannot take snapshot" })
  const dispose = registerTools(agent, { allow })
  try {
    expect(await tools.get("snapshot")!.execute()).toEqual({ error: "Cannot take snapshot" })
    expect(snapshot).toHaveBeenCalledTimes(1)
    expect(allow).not.toHaveBeenCalled()
  } finally {
    dispose()
    snapshot.mockRestore()
  }
})

test.each(["act", "query"] as const)("passes the signal from the WebMCP call to %s", async name => {
  const { tools } = modelContext()
  const root = mount(<Tabs.Root defaultValue="general">
    <Tabs.List><Tabs.Tab value="general">General</Tabs.Tab><Tabs.Tab value="more">More</Tabs.Tab></Tabs.List>
    <Tabs.Panel value="general"><button>Proceed</button></Tabs.Panel>
    <Tabs.Panel value="more"><button>Hidden action</button></Tabs.Panel>
  </Tabs.Root>)
  const controller = new AbortController()
  let release!: () => void
  const response = new Promise<boolean>(resolve => { release = () => resolve(true) })
  const page = vi.fn<Allow>(() => response)
  const registration = vi.fn<Allow>(() => true)
  const dispose = registerTools(createAgent({ allow: page }), { allow: registration })
  try {
    const input = name === "act" ? { steps: [{ ref: "Proceed", action: "press" }] } : { closed: true }
    const result = tools.get(name)!.execute(input, { signal: controller.signal })
    expect(await until(() => page.mock.calls.length > 0)).toBe(true)
    const { signal } = page.mock.calls[0][1]
    controller.abort()
    release()
    expect(signal.aborted).toBe(true)
    expect(await result).toMatchObject(name === "act"
      ? { ok: false, error: { step: 0, message: "press on c2 was cancelled." } }
      : { error: "setValue on c1 was cancelled. What is closed wasn't read." })
    expect(registration).not.toHaveBeenCalled()
    expect(get(root, "[aria-selected=true]").textContent).toBe("General")
  } finally {
    release()
    dispose()
  }
})

test("restores an entered tab and discards a closed query aborted after approval", async () => {
  const { tools } = modelContext()
  const controller = new AbortController()
  const changes = vi.fn((tab: string) => {
    if (tab === "more") controller.abort()
  })
  const root = mount(<Tabs.Root defaultValue="general" onValueChange={changes}>
    <Tabs.List><Tabs.Tab value="general">General</Tabs.Tab><Tabs.Tab value="more">More</Tabs.Tab></Tabs.List>
    <Tabs.Panel value="general">Original</Tabs.Panel>
    <Tabs.Panel value="more"><button>Hidden action</button></Tabs.Panel>
  </Tabs.Root>)
  const allow = vi.fn<Allow>(() => true)
  const dispose = registerTools(createAgent(), { allow })
  try {
    expect(await tools.get("query")!.execute({ closed: true }, { signal: controller.signal }))
      .toEqual({ error: "query on closed was cancelled. What is closed wasn't read." })
    expect(changes.mock.calls.map(([tab]) => tab)).toEqual(["more", "general"])
    expect(allow).toHaveBeenCalledTimes(1)
    expect(get(root, "[aria-selected=true]").textContent).toBe("General")
  } finally {
    dispose()
  }
})

test("returns only the message when input access throws during a query", async () => {
  const { tools } = modelContext()
  const allow = vi.fn<Allow>()
  const dispose = registerTools(createAgent(), { allow })
  try {
    const input = new Proxy({}, { get: () => { throw new Error("Cannot read query") } })
    expect(await tools.get("query")!.execute(input)).toEqual({ error: "Cannot read query" })
    expect(allow).not.toHaveBeenCalled()
  } finally {
    dispose()
  }
})
