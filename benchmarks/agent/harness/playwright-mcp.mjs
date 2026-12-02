// Microsoft's Playwright MCP server, stock, attached over CDP to the browser
// the harness already opened, and called in-process. The agent reaches it
// through the same one command as the other arms, so only the tools differ.
import { mkdtempSync } from "node:fs"
import { createServer } from "node:net"
import { tmpdir } from "node:os"
import path from "node:path"
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js"
import { createConnection } from "@playwright/mcp"

// The tools that act on or read the open page. Navigation, tabs, network,
// cookies, console and screenshots are left out: the task needs none of them,
// and a screenshot cannot reach the model through a shell command.
const pageTools = [
  "browser_snapshot",
  "browser_find",
  "browser_click",
  "browser_type",
  "browser_fill_form",
  "browser_select_option",
  "browser_press_key",
  "browser_hover",
  "browser_wait_for",
]

const variants = {
  "pw-mcp": pageTools,
  // Adds a tool that runs a Playwright script, so one call can hold a plan.
  "pw-mcp-code": [...pageTools, "browser_run_code_unsafe"],
}

async function freePort() {
  const server = createServer()
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve))
  const { port } = server.address()
  await new Promise((resolve) => server.close(resolve))
  return port
}

const textOf = (result) =>
  (result.content ?? [])
    .filter((part) => part.type === "text")
    .map((part) => part.text)
    .join("\n")

async function connectPlaywrightMcp({ variant, cdpPort }) {
  const names = variants[variant]
  if (!names) {
    throw new Error(`Playwright MCP variants: ${Object.keys(variants).join(", ")}.`)
  }
  // Playwright opens a Unix socket under TMPDIR, and macOS and the smoke check
  // use paths too long for one (104 bytes).
  process.env.PWTEST_SOCKETS_DIR ??= mkdtempSync("/tmp/pw-mcp-")
  const server = await createConnection({
    browser: { cdpEndpoint: `http://127.0.0.1:${cdpPort}` },
    // Snapshot and console files go here, outside the agent's folder.
    outputDir: mkdtempSync(path.join(tmpdir(), "agent-benchmark-pw-mcp-")),
  })
  const [serverSide, clientSide] = InMemoryTransport.createLinkedPair()
  await server.connect(serverSide)
  const client = new Client({ name: "agent-benchmark", version: "0.0.0" })
  await client.connect(clientSide)

  const { tools } = await client.listTools()
  const described = names.map((name) => {
    const tool = tools.find((candidate) => candidate.name === name)
    if (!tool) {
      throw new Error(`Playwright MCP has no tool ${name}.`)
    }
    return {
      name,
      description: tool.description,
      inputSchema: tool.inputSchema,
      source: "Playwright MCP browser tools",
      example: `browser_click '{"target":"e10"}'`,
    }
  })
  const available = Object.fromEntries(
    names.map((name) => [
      name,
      async (input) => {
        const result = await client.callTool({
          name,
          arguments: input ? JSON.parse(input) : {},
        })
        return textOf(result)
      },
    ])
  )
  return { described, available, close: () => client.close() }
}

export { connectPlaywrightMcp, freePort, variants }
