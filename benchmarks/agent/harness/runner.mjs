// Adapted from UI SDK. See UPSTREAM.md.
import { execFileSync, spawn } from "node:child_process"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { directPrompt, directSystem, prompt, system, toolPath } from "./task.mjs"

const mcpPath = path.join(import.meta.dirname, "mcp.mjs")

export function checkout() {
  const gitOptions = { cwd: import.meta.dirname, encoding: "utf8" }
  const commit = execFileSync("git", ["rev-parse", "HEAD"], gitOptions).trim()
  const dirty = execFileSync("git", ["status", "--porcelain", "--untracked-files=normal"], gitOptions).length > 0
  return { commit, dirty }
}

export function createClaude(model) {
  const children = []
  const stop = () => children.forEach((child) => child.kill())

  async function claude(args, { stream = false, ...options } = {}) {
    const format = stream ? ["stream-json", "--verbose"] : ["json"]
    const child = spawn(
      "claude",
      [...args, "--output-format", ...format, "--model", model],
      { stdio: ["ignore", "pipe", "pipe"], ...options }
    )
    children.push(child)
    let stdout = ""
    child.stdout.on("data", (chunk) => (stdout += chunk))
    const output = await new Promise((resolve) => {
      child.on("error", () => resolve(null))
      child.on("close", () => resolve(stdout))
    })
    if (output === null) {
      return { missing: true }
    }
    if (stream) {
      return fromStream(output)
    }
    try {
      return JSON.parse(output)
    } catch {
      return { is_error: true, result: output }
    }
  }

  return { claude, stop }
}

const textLength = (content) =>
  typeof content === "string"
    ? content.length
    : Array.isArray(content)
      ? content.reduce((sum, block) => sum + (block.text?.length ?? 0), 0)
      : 0

// The final result, plus `seen`: the characters of tool output Claude Code
// handed the model. It replaces any output over about 30 KB with a 2 KB
// preview, so on a large page this is far less than the tools returned.
function fromStream(output) {
  let result
  let seen = 0
  for (const line of output.split("\n")) {
    let event
    try {
      event = JSON.parse(line)
    } catch {
      continue
    }
    if (event.type === "result") {
      result = event
    }
    const content = event.type === "user" ? event.message?.content : null
    for (const block of Array.isArray(content) ? content : []) {
      if (block.type === "tool_result") {
        seen += textLength(block.content)
      }
    }
  }
  return result ? { ...result, seen } : { is_error: true, result: output }
}

// Each arm gets the same system prompt and only Bash, limited to the one
// command, in an empty folder.
export function runTask(claude, { port, tools, task, token, signal, stream, filters, direct }) {
  const options = {
    cwd: mkdtempSync(path.join(tmpdir(), "agent-benchmark-cwd-")),
    ...(signal && { signal }),
    ...(stream && { stream }),
  }
  if (direct) {
    // No shell and no built-in tools: the browser tools are MCP tools, and Claude Code
    // puts each result in the model's context whole instead of cutting it to a preview.
    const both = !!tools
    const names = both
      ? [...tools.map((tool) => tool.name), "browser_snapshot", "browser_click", "browser_type", "browser_press", "done"]
      : ["snapshot", "click", "type", "press", "done"]
    const server = {
      command: "node",
      args: [mcpPath, String(port)],
      env: { AGENT_BENCHMARK_TOKEN: token, ...(both && { AGENT_BENCHMARK_PAGE_TOOLS: JSON.stringify(tools) }) },
    }
    return claude(
      [
        "-p",
        directPrompt(task, both),
        "--system-prompt",
        directSystem,
        "--tools",
        "",
        "--disable-slash-commands",
        "--strict-mcp-config",
        "--mcp-config",
        JSON.stringify({ mcpServers: { page: server } }),
        "--allowedTools",
        ...names.map((name) => `mcp__page__${name}`),
        "--max-budget-usd",
        "4",
      ],
      { ...options, env: { ...process.env, MAX_MCP_OUTPUT_TOKENS: "1000000" } }
    )
  }
  return claude(
    [
      "-p",
      prompt({ port, tools, task, filters }),
      "--system-prompt",
      system,
      "--tools",
      "Bash",
      "--disable-slash-commands",
      "--strict-mcp-config",
      "--allowedTools",
      `Bash(node ${toolPath}:*)`,
    ],
    { ...options, env: { ...process.env, AGENT_BENCHMARK_TOKEN: token } }
  )
}

export function measureRun({ stats, started, ended = Date.now(), result }) {
  const usage = result.usage ?? {}
  return {
    calls: stats.calls,
    chars: stats.chars,
    seconds: (ended - started) / 1000,
    tokens:
      (usage.input_tokens ?? 0) +
      (usage.cache_read_input_tokens ?? 0) +
      (usage.cache_creation_input_tokens ?? 0) +
      (usage.output_tokens ?? 0),
    cost: result.total_cost_usd ?? 0,
    ...(result.seen != null && { seen: result.seen }),
  }
}

const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2
}

export function medianRows(arms, rounds) {
  return arms.map((arm, index) => {
    const runs = rounds.map((rows) => rows[index])
    const of = (key) => median(runs.map((row) => row[key]))
    return {
      library: arm.library,
      tools: arm.tools,
      calls: of("calls"),
      chars: of("chars"),
      seconds: of("seconds"),
      tokens: of("tokens"),
      cost: of("cost"),
      ...(runs.every((row) => row.seen != null) && { seen: of("seen") }),
      correct: `${runs.filter((row) => row.correct).length}/${runs.length}`,
    }
  })
}

export function table(rows, firstColumn = "Library") {
  const columns = [
    [firstColumn, (row) => row.library],
    ["Tools", (row) => row.tools],
    ["Tool calls", (row) => row.calls],
    ...(rows.every((row) => row.seen != null)
      ? [
          ["Text returned", (row) => `${(row.chars / 1000).toFixed(1)}k`],
          ["Text seen", (row) => `${(row.seen / 1000).toFixed(1)}k`],
        ]
      : [["Text read", (row) => `${(row.chars / 1000).toFixed(1)}k`]]),
    ["Time", (row) => `${row.seconds.toFixed(0)} s`],
    ["Tokens", (row) => `${(row.tokens / 1000).toFixed(1)}k`],
    ["Cost", (row) => `$${row.cost.toFixed(3)}`],
    [
      "Correct",
      (row) =>
        typeof row.correct === "string"
          ? row.correct
          : row.correct
            ? "yes"
            : "no",
    ],
  ]
  const cells = [
    columns.map(([title]) => title),
    ...rows.map((row) => columns.map(([, show]) => String(show(row)))),
  ]
  const widths = columns.map((_, index) =>
    Math.max(...cells.map((line) => line[index].length))
  )
  return cells
    .map((line) =>
      line.map((cell, index) => cell.padEnd(widths[index])).join("  ")
    )
    .join("\n")
}
