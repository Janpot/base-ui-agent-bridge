import { Tabs } from "@base-ui/react/tabs"
import { afterEach, expect, test, vi } from "vitest"
import { createAgent, registerTools } from "../src"
import type { AgentAction } from "../src"
import { html, mount } from "./fixtures/dom"

interface Tool {
  name: string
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
