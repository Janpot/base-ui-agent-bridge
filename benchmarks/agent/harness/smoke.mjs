import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs"
import path from "node:path"
import { frameworks, startApp } from "./app.mjs"
import { openScreen } from "./browser.mjs"
import { isCorrect } from "./task.mjs"

const golden = JSON.parse(readFileSync(new URL("../../../docs/research/golden-act-call.json", import.meta.url), "utf8")).input

const token = randomUUID()
const temp = path.join(import.meta.dirname, "../results/tmp")
mkdirSync(temp, { recursive: true })
const dir = mkdtempSync(path.join(temp, "smoke-"))
process.env.TMPDIR = dir

async function call(port, tool, args = []) {
  const response = await fetch(`http://127.0.0.1:${port}`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}` },
    body: JSON.stringify({ tool, args }),
    signal: AbortSignal.timeout(15_000),
  })
  const text = await response.text()
  assert.ok(response.ok, `${tool} failed (${response.status}): ${text}`)
  return text
}

let app
try {
  app = await startApp()
  for (const arm of frameworks.react) {
    const label = `${arm.library} + ${arm.tools} tools`
    const screen = await openScreen({
      app: app.url,
      screen: arm.screen,
      tools: arm.tools,
      bridge: arm.bridge,
      token,
      dir: path.join(dir, `${arm.screen}-${arm.tools}`),
      label,
    })
    try {
      const snapshot = await call(screen.port, "snapshot")
      if (arm.tools === "agent") {
        assert.ok(screen.tools?.some((tool) => tool.name === "snapshot"), label)
      }
      assert.match(snapshot, /Project name/, label)
      if (arm.bridge === "base-ui") {
        assert.ok(
          JSON.parse(snapshot).some(({ component, label }) => component === "input" && label === "Project name"),
          "The Base UI agent bridge must identify the native Project name field.",
        )
        const result = JSON.parse(await call(screen.port, "act", [JSON.stringify(golden)]))
        assert.equal(result.ok, true, JSON.stringify(result.error))
        assert.deepEqual(result.steps.map(({ step }) => step), golden.steps.map((_, index) => index), label)
      }
      const done = await call(screen.port, "done")
      assert.equal(done, "Done.", label)
      if (arm.bridge === "base-ui") {
        assert.equal(screen.stats.saved.length, 1, label)
        assert.ok(isCorrect(screen.stats.saved), label)
      }
      console.log(`OK ${label}`)
    } finally {
      await screen.close()
    }
  }
} finally {
  await app?.close()
  rmSync(dir, { recursive: true, force: true })
}
