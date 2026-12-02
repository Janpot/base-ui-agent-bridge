// The browser tools as an MCP server over stdio, for the arms whose tool output goes
// into the model's context whole: node mcp.mjs <port>
// With AGENT_BENCHMARK_PAGE_TOOLS (the page's own tool definitions, as JSON) it serves those
// too, and the browser tools get a browser_ prefix so the two snapshots keep apart.
import { createInterface } from "node:readline"

const port = process.argv[2]
const text = { type: "string" }
// Claude Code replaces a large tool result with a 2 KB preview (a 64 KB one already is)
// unless the tool asks for more room. This asks for enough for the largest pages here.
const tool = (name, description, properties = {}) => ({
  name,
  description,
  inputSchema: { type: "object", properties, required: Object.keys(properties), additionalProperties: false },
  _meta: { "anthropic/maxResultSizeChars": 500000 },
})
const pageTools = JSON.parse(process.env.AGENT_BENCHMARK_PAGE_TOOLS ?? "[]")
const prefix = pageTools.length ? "browser_" : ""
const tools = [
  ...pageTools.map(({ name, description, inputSchema }) => ({ name, description, inputSchema, _meta: tool()._meta })),
  tool(`${prefix}snapshot`, "The page's accessibility tree, with a ref like [ref=e10] on each element."),
  tool(`${prefix}click`, "Clicks that element. Returns the new snapshot.", { ref: text }),
  tool(`${prefix}type`, "Fills a text field with the text, replacing what's there. Returns the new snapshot.", { ref: text, text }),
  tool(`${prefix}press`, "Presses a key on whatever has focus, like Enter, Escape, ArrowDown, Home, End or Tab. Returns the new snapshot.", { key: text }),
  tool("done", "Finish."),
]

async function call(name, args) {
  const response = await fetch(`http://127.0.0.1:${port}`, {
    method: "POST",
    headers: { authorization: `Bearer ${process.env.AGENT_BENCHMARK_TOKEN}` },
    body: JSON.stringify({ tool: name, args }),
  })
  return { content: [{ type: "text", text: await response.text() }], isError: !response.ok }
}

async function answer({ method, params }) {
  if (method === "initialize") {
    return { protocolVersion: params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "page", version: "1" } }
  }
  if (method === "tools/list") return { tools }
  if (method === "tools/call") {
    const known = tools.find((each) => each.name === params.name)
    if (!known) throw Object.assign(new Error(`No tool "${params.name}".`), { code: -32602 })
    // The page's own tools take their input as one JSON argument.
    if (pageTools.some((each) => each.name === known.name)) return call(known.name, [JSON.stringify(params.arguments ?? {})])
    // The schema's property order is the tool server's argument order.
    return call(known.name, Object.keys(known.inputSchema.properties).map((key) => params.arguments?.[key]))
  }
  if (method === "ping") return {}
  throw Object.assign(new Error(`No method "${method}".`), { code: -32601 })
}

for await (const line of createInterface({ input: process.stdin })) {
  if (!line.trim()) continue
  const message = JSON.parse(line)
  if (message.id == null) continue
  const reply = await answer(message).then(
    (result) => ({ result }),
    (error) => ({ error: { code: error.code ?? -32603, message: error.message } })
  )
  process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", id: message.id, ...reply })}\n`)
}
