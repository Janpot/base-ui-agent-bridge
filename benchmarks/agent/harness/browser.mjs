// Adapted from UI SDK. See UPSTREAM.md.
import { appendFileSync, mkdirSync } from "node:fs"
import { createServer } from "node:http"
import path from "node:path"
import { chromium } from "@playwright/test"
import { ariaBatchTools, ariaBatchVariants } from "./aria-batch.mjs"
import { connectPlaywrightMcp, freePort, variants } from "./playwright-mcp.mjs"

// Shaped like the Playwright MCP server's core tools: an accessibility
// snapshot with refs, and actions on refs that answer with the new snapshot.
function browserTools(page) {
  const snapshot = () => page.locator("body").ariaSnapshot({ mode: "ai" })
  const settled = async () => {
    await page.waitForTimeout(150)
    return snapshot()
  }
  return {
    snapshot,
    async click(ref) {
      await page.locator(`aria-ref=${ref}`).click({ timeout: 3000 })
      return settled()
    },
    async type(ref, text) {
      await page.locator(`aria-ref=${ref}`).fill(text, { timeout: 3000 })
      return settled()
    },
    async press(key) {
      await page.keyboard.press(key)
      return settled()
    },
  }
}

function agentTools(page, tools) {
  const call = (name) => (input) =>
    page.evaluate(
      ([name, input]) => window.__agent[name](input),
      [name, input ? JSON.parse(input) : {}]
    )
  return Object.fromEntries(tools.map((tool) => [tool.name, call(tool.name)]))
}

async function serveTools({ available, onDone, record, recordDone = false, token, port = 0, stats, signal }) {
  const started = Date.now()

  async function answer(request) {
    let body = ""
    for await (const chunk of request) {
      body += chunk
    }
    const { tool, args = [] } = JSON.parse(body || "{}")
    signal?.throwIfAborted()
    const at = Date.now()
    stats.calls++
    if (tool === "done") {
      await onDone()
      stats.done = true
      const text = "Done."
      if (recordDone) {
        record({ at: at - started, ms: Date.now() - at, tool, args, chars: text.length, result: text })
      }
      return text
    }
    let result
    try {
      if (!Object.hasOwn(available, tool)) {
        const names = [...Object.keys(available), "done"].join(", ")
        throw new Error(`Unknown tool ${tool}. Tools: ${names}`)
      }
      result = await available[tool](...args)
      signal?.throwIfAborted()
    } catch (error) {
      result = { error: String(error?.message ?? error).split("\n")[0] }
    }
    const text = typeof result === "string" ? result : JSON.stringify(result)
    stats.chars += text.length
    record({ at: at - started, ms: Date.now() - at, tool, args, chars: text.length, result: text })
    return text
  }

  const server = createServer(async (request, response) => {
    if (request.headers.authorization !== `Bearer ${token}`) {
      response.writeHead(401).end("Unauthorized.")
      return
    }
    try {
      response.end(await answer(request))
    } catch {
      response.writeHead(400).end("Bad request.")
    }
  })
  await new Promise((resolve, reject) => {
    server.once("error", reject)
    server.listen(port, "127.0.0.1", resolve)
  })

  return {
    port: server.address().port,
    close: () => new Promise((resolve) => server.close(resolve)),
  }
}

/**
 * Opens one screen in its own browser and serves its tools on this machine
 * only, to requests that carry `token`, so an agent's tool call is one short
 * command. `tools` is "browser", "agent", or a Playwright MCP variant
 * ("pw-mcp", "pw-mcp-code"), or an aria-batch variant ("aria-batch",
 * "aria-batch-reveal").
 */
async function openScreen({
  app,
  screen,
  tools,
  bridge,
  port = 0,
  token,
  dir,
  label,
  headed = false,
  x = 0,
  width = 480,
}) {
  mkdirSync(dir, { recursive: true })
  const playwrightMcp = Object.hasOwn(variants, tools)
  const cdpPort = playwrightMcp ? await freePort() : null
  const browser = await chromium.launch({
    headless: !headed,
    executablePath: process.env.CHROMIUM,
    args: [
      ...(headed ? [`--window-position=${x},0`, `--window-size=${width},960`] : []),
      ...(playwrightMcp ? [`--remote-debugging-port=${cdpPort}`] : []),
    ],
  })
  const closeOnError = async (error) => {
    await browser.close()
    throw error
  }
  const page = await browser
    .newPage({ viewport: { width, height: 900 } })
    .catch(closeOnError)
  const query = new URLSearchParams({ screen, ...(label ? { label } : {}) })
  const agent = tools === "agent" ? (bridge ? `&agent=${encodeURIComponent(bridge)}` : "&agent") : ""
  await page
    .goto(`${app}/?${query}${agent}`)
    .catch(closeOnError)
  await page
    .getByRole("textbox", { name: "Project name" })
    .waitFor()
    .catch(closeOnError)

  const mcp = playwrightMcp
    ? await connectPlaywrightMcp({ variant: tools, cdpPort }).catch(closeOnError)
    : null
  const ariaBatch = Object.hasOwn(ariaBatchVariants, tools)
    ? ariaBatchTools(page, ariaBatchVariants[tools])
    : null
  // Tool sets that run in this process rather than in the page.
  const harnessTools = mcp ?? ariaBatch
  const described = harnessTools
    ? harnessTools.described
    : tools === "agent"
      ? await page.evaluate(() => window.__agentTools).catch(closeOnError)
      : null
  const available = harnessTools
    ? harnessTools.available
    : described
      ? agentTools(page, described)
      : browserTools(page)
  const stats = { calls: 0, chars: 0, done: false, saved: [] }
  const server = await serveTools({
    available,
    token,
    port,
    stats,
    async onDone() {
      stats.saved = await page.evaluate(() => window.__saved ?? [])
    },
    record(call) {
      appendFileSync(path.join(dir, "calls.jsonl"), `${JSON.stringify(call)}\n`)
    },
  }).catch(closeOnError)

  return {
    port: server.port,
    stats,
    tools: described,
    async close() {
      server.close()
      await mcp?.close()
      await browser.close()
    },
  }
}

export { agentTools, browserTools, openScreen, serveTools }
