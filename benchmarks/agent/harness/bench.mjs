// Adapted from UI SDK. See UPSTREAM.md.
// bun run bench --framework react --runs 3
import { randomUUID } from "node:crypto"
import { mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { parseArgs } from "node:util"
import { frameworks, startApp } from "./app.mjs"
import { openScreen } from "./browser.mjs"
import { checkout, createClaude, measureRun, medianRows, runTask, table } from "./runner.mjs"
import { isCorrect } from "./task.mjs"

const { values: flags } = parseArgs({
  options: {
    framework: { type: "string", default: "react" },
    model: { type: "string", default: "sonnet" },
    runs: { type: "string", default: "1" },
    headless: { type: "boolean", default: false },
    width: { type: "string", default: "480" },
    out: { type: "string" },
    // Comma-separated `<screen>-<tools>` ids, for example react-base-ui-pw-mcp.
    arms: { type: "string" },
    // Run Claude Code with --safe-mode: no personal configuration, same sign-in.
    "safe-mode": { type: "boolean", default: false },
  },
})
if (!Object.hasOwn(frameworks, flags.framework)) {
  console.error(`Frameworks: ${Object.keys(frameworks).join(", ")}.`)
  process.exit(1)
}
const armId = (arm) => `${arm.screen}-${arm.tools}`
const arms = flags.arms
  ? flags.arms.split(",").map((id) => {
      const arm = frameworks[flags.framework].find((candidate) => armId(candidate) === id)
      if (!arm) {
        console.error(`Arms: ${frameworks[flags.framework].map(armId).join(", ")}.`)
        process.exit(1)
      }
      return arm
    })
  : frameworks[flags.framework]
const { commit, dirty } = checkout()
const out = flags.out ?? mkdtempSync(path.join(tmpdir(), "agent-benchmark-"))
const width = Number(flags.width)
const token = randomUUID()
const { claude, stop } = createClaude(flags.model, flags["safe-mode"] ? ["--safe-mode"] : [])
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    stop()
    process.exit(0)
  })
}

async function operate(arm, round, app) {
  const screen = await openScreen({
    app,
    token,
    screen: arm.screen,
    tools: arm.tools,
    bridge: arm.bridge,
    dir: path.join(out, `${round}`, armId(arm)),
    label: `${arm.library} + ${arm.tools} tools`,
    headed: !flags.headless,
    x: arms.indexOf(arm) * width,
    width,
  })
  const started = Date.now()
  const result = await runTask(claude, { port: screen.port, tools: screen.tools, token })
  const measured = {
    library: arm.library,
    tools: arm.tools,
    ...measureRun({ stats: screen.stats, started, result }),
    correct: screen.stats.done && isCorrect(screen.stats.saved),
    // What an incorrect run saved, so a failure can be explained afterwards.
    ...(!(screen.stats.done && isCorrect(screen.stats.saved)) && { saved: screen.stats.saved }),
    message: result.result ?? "",
    ...(result.modelUsage != null && { modelIds: Object.keys(result.modelUsage) }),
  }
  await screen.close()
  return measured
}

const check = await claude(["-p", "Reply with ok."])
if (check.missing) {
  console.error(
    "The Claude Code CLI isn't installed: https://claude.com/claude-code"
  )
  process.exit(1)
}
if (check.is_error) {
  console.error(`Claude Code can't run: ${check.result}`)
  process.exit(1)
}

const app = await startApp()
const rounds = []
for (let round = 1; round <= Number(flags.runs); round++) {
  const rows = await Promise.all(arms.map((arm) => operate(arm, round, app.url)))
  rounds.push(rows)
  console.log(`\nRun ${round}, ${flags.framework}, ${flags.model}\n`)
  console.log(table(rows))
}

const medians = medianRows(arms, rounds)
if (rounds.length > 1) {
  console.log(`\nMedian of ${rounds.length} runs\n`)
  console.log(table(medians))
}
writeFileSync(
  path.join(out, "results.json"),
  JSON.stringify(
    { framework: flags.framework, model: flags.model, rounds, medians, commit, dirty },
    null,
    2
  )
)
console.log(`\nResults and every tool call: ${out}`)
await app.close()
stop()
process.exit(0)
