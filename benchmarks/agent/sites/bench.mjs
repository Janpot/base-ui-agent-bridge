// node sites/bench.mjs sites/<id>.mjs [more modules…] [--runs 3] [--model sonnet] [--headless] [--out <dir>]
import { randomUUID } from "node:crypto"
import { appendFileSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { parseArgs } from "node:util"
import { agentTools, browserTools, serveTools } from "../harness/browser.mjs"
import { checkout, createClaude, measureRun, medianRows, runTask, table } from "../harness/runner.mjs"
import { blockedResponse, bridgeBundle, loadSite, openSite } from "./lib.mjs"

const { values: flags, positionals: files } = parseArgs({
  allowPositionals: true,
  options: {
    model: { type: "string", default: "sonnet" },
    runs: { type: "string", default: "1" },
    headless: { type: "boolean", default: false },
    out: { type: "string" },
    // browser: filtered through the shell. browser-full: every result whole in context. bridge: the bridge.
    // hybrid: the bridge's tools and the browser-full tools together.
    arms: { type: "string", default: "browser,bridge" },
  },
})
const armNames = flags.arms.split(",")
if (armNames.some((name) => !["browser", "browser-full", "bridge", "hybrid"].includes(name))) {
  console.error("--arms takes browser, browser-full, bridge and hybrid, separated by commas.")
  process.exit(1)
}
const runs = Number(flags.runs)
if (!files.length || !Number.isSafeInteger(runs) || runs < 1) {
  console.error("Usage: node sites/bench.mjs sites/<id>.mjs [more modules…] [--runs 3] [--model sonnet] [--headless] [--out <dir>]")
  process.exit(1)
}

const sites = await Promise.all(files.map(loadSite))
const ids = new Set()
for (const site of sites) {
  if (!/^[\w-]+$/.test(site.id) || ids.has(site.id)) {
    throw new Error(`Expected a unique site id for output paths, got "${site.id}".`)
  }
  ids.add(site.id)
}
const { commit, dirty } = checkout()
const date = new Date().toISOString()
const out = flags.out ? path.resolve(flags.out) : mkdtempSync(path.join(tmpdir(), "agent-sites-"))
const bundle = bridgeBundle()
const { claude, stop } = createClaude(flags.model)
for (const [signal, code] of [["SIGINT", 130], ["SIGTERM", 143]]) {
  process.once(signal, () => {
    stop()
    process.exit(code)
  })
}

function publicArgs(tool, args) {
  if (!Array.isArray(args)) return []
  return args.map((arg, index) => {
    if (index === 0 && typeof arg === "string") {
      if (["click", "type"].includes(tool) && /^(?:f\d+)?e\d+$/.test(arg)) return arg
      if (tool === "press" && /^(?:Enter|Escape|Tab|Space|Backspace|Delete|Home|End|PageUp|PageDown|Arrow(?:Up|Down|Left|Right))$/.test(arg)) return arg
    }
    return "[redacted]"
  })
}

function callLogs(dir, available) {
  mkdirSync(dir, { recursive: true })
  const summary = path.join(dir, "calls.jsonl")
  const full = path.join(dir, "calls.full.jsonl")
  writeFileSync(summary, "")
  writeFileSync(full, "", { mode: 0o600 })
  return ({ result, ...call }) => {
    const tool = Object.hasOwn(available, call.tool) || call.tool === "done" ? call.tool : "[unknown]"
    appendFileSync(summary, `${JSON.stringify({ ...call, tool, args: publicArgs(tool, call.args) })}\n`)
    appendFileSync(full, `${JSON.stringify({ ...call, result })}\n`)
  }
}

function isTopLevel(request) {
  if (!request.isNavigationRequest()) return false
  try {
    return !request.frame().parentFrame()
  } catch {
    // A popup can request its first document before Playwright has its frame.
    return true
  }
}

async function guardOrigin(page, origin, abortedRequests, stopRun, stopRound) {
  const context = page.context()
  const inspect = (tab) => {
    const check = (url) => {
      if (tab !== page && url === "about:blank") return
      const destination = new URL(url).origin
      if (destination !== origin) stopRun(`Left site origin (${destination}).`)
    }
    check(tab.url())
    tab.on("framenavigated", (frame) => {
      if (frame === tab.mainFrame()) check(frame.url())
    })
  }
  context.pages().forEach(inspect)
  context.on("page", inspect)
  context.on("request", (request) => {
    if (!request.redirectedFrom() || !isTopLevel(request)) return
    const destination = new URL(request.url()).origin
    if (destination !== origin) stopRun(`Redirected outside site origin (${destination}).`)
  })
  context.on("response", (response) => {
    if (!isTopLevel(response.request()) || new URL(response.url()).origin !== origin) return
    const block = blockedResponse(response)
    if (block) stopRound(block)
  })
  await context.route("**/*", async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (!isTopLevel(request) || url.origin === origin) return route.fallback()
    abortedRequests.push({ method: request.method(), host: url.host })
    stopRun(`Attempted to leave site origin (${url.origin}).`)
    await route.abort()
  })
}

async function operate(site, tools, round, roundAbort) {
  const hybrid = tools === "hybrid"
  const bridge = tools === "bridge" || hybrid
  const origin = new URL(site.url).origin
  const initScript = bridge ? `
    if (window === window.top && location.origin === ${JSON.stringify(origin)}) {
      ${bundle}
      window.__agent = window.__bridge.createAgent();
    }
  ` : undefined
  const { browser, page, abortedRequests } = await openSite(site, { headless: flags.headless, initScript })
  const abort = new AbortController()
  const signal = AbortSignal.any([abort.signal, roundAbort.signal])
  const stopRound = (reason) => roundAbort.abort(new Error(`${site.id}: ${reason}.`))
  const stats = { calls: 0, chars: 0, done: false }
  const token = randomUUID()
  let server
  let check
  let run
  try {
    roundAbort.signal.throwIfAborted()
    if (new URL(page.url()).origin !== origin) {
      throw new Error(`${site.id}: the starting page redirected outside the site origin.`)
    }
    await guardOrigin(page, origin, abortedRequests, (reason) => abort.abort(new Error(reason)), stopRound)
    const browserCommands = browserTools(page)
    const snapshotSize = {
      ...(bridge && { bridgeSnapshotChars: await page.evaluate(() =>
        JSON.stringify(window.__bridge.createAgent().snapshot()).length
      ) }),
      ...((!bridge || hybrid) && { ariaSnapshotChars: (await browserCommands.snapshot()).length }),
    }
    const described = bridge ? await page.evaluate(() => window.__bridge.agentTools) : null
    const prefixed = Object.fromEntries(Object.entries(browserCommands).map(([name, run]) => [`browser_${name}`, run]))
    const available = described ? { ...agentTools(page, described), ...(hybrid && prefixed) } : browserCommands
    server = await serveTools({
      available,
      token,
      stats,
      signal,
      recordDone: true,
      record: callLogs(path.join(out, site.id, String(round), tools), available),
      async onDone() {
        try {
          check = await site.check(page)
        } catch {
          check = { correct: false, detail: "The site check threw an error." }
        }
      },
    })
    const started = Date.now()
    const result = signal.aborted ? {} : await runTask(claude, {
      port: server.port, tools: described, task: site.task, token, signal, stream: true, filters: true,
      direct: tools === "browser-full" || hybrid,
    })
    // An agent that finishes without calling done still left the page in some state: record it, apart from `correct`.
    let endState
    if (!stats.done && !signal.aborted) {
      endState = await site.check(page).catch(() => ({ correct: false, detail: "The site check threw an error." }))
    }
    run = { started, ended: Date.now(), result, finalUrl: page.url(), ...snapshotSize, ...(endState && { endState }) }
  } finally {
    const closed = server?.close()
    await browser.close()
    await closed
  }
  roundAbort.signal.throwIfAborted()
  const { started, ended, result, ...pageState } = run
  const error = !abort.signal.aborted && (
    result.missing ? "Claude Code could not start." :
    result.is_error ? "Claude Code reported an error." : null
  )
  return {
    library: site.name,
    tools,
    ...measureRun({ stats, started, ended, result }),
    correct: !abort.signal.aborted && stats.done && check?.correct === true,
    detail: abort.signal.reason?.message ?? check?.detail ?? error ?? "The agent did not call done.",
    modelIds: Object.keys(result.modelUsage ?? {}),
    usageReported: result.usage != null,
    ...pageState,
    abortedRequests,
    ...(error && { error }),
  }
}

const results = { date, model: flags.model, headless: flags.headless, commit, dirty, sites: [] }
try {
  for (const site of sites) {
    const arms = armNames.map((tools) => ({ library: site.name, tools }))
    const rounds = []
    const entry = { id: site.id, name: site.name, url: site.url, rounds, medians: [] }
    results.sites.push(entry)
    for (let round = 1; round <= runs; round++) {
      const roundAbort = new AbortController()
      const outcomes = await Promise.allSettled(arms.map(({ tools }) =>
        operate(site, tools, round, roundAbort).catch((error) => {
          roundAbort.abort(error)
          throw error
        })
      ))
      if (roundAbort.signal.aborted) {
        entry.error = roundAbort.signal.reason.message
        roundAbort.signal.throwIfAborted()
      }
      const rows = outcomes.map(({ value }) => value)
      rounds.push(rows)
      entry.medians = medianRows(arms, rounds)
      if (rows.some((row) => row.error)) {
        process.exitCode = 1
        break
      }
    }
    if (process.exitCode) break
  }
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
} finally {
  stop()
  mkdirSync(out, { recursive: true })
  writeFileSync(path.join(out, "results.json"), JSON.stringify(results, null, 2))
  const medians = results.sites.flatMap(({ medians }) => medians)
  if (medians.length) {
    console.log(`\nMedians per site and arm, ${flags.model}\n`)
    console.log(table(medians, "Site"))
  }
  console.log(`\nResults and every tool call: ${out}`)
}
