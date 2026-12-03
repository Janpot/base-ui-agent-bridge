import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs"
import path from "node:path"
import { chromium } from "@playwright/test"
import { frameworks, startApp } from "./app.mjs"
import { ariaBatchTools } from "./aria-batch.mjs"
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

// The settings task in one batch, named the way the tool's description asks.
const ariaBatchSteps = [
  { action: "fill", target: "Project name", value: "Atlas" },
  { action: "select", target: "Visibility", value: "Internal" },
  { action: "click", target: "Priya Shah > Make admin" },
  { action: "click", target: "Tom Becker > Remove" },
  { action: "click", target: "dialog > Remove" },
  { action: "check", target: "Email > Deploy failures", value: true },
  { action: "check", target: "Email > Weekly digest", value: false },
  { action: "click", target: "Save settings" },
]

// The tool never opens a dialog trigger to look for a target.
async function checkSafeOpening() {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage()
    await page.setContent(`<ul><li>Jane Doe
      <button aria-haspopup="dialog" aria-expanded="false" onclick="window.opened = true">Delete…</button>
    </li></ul>`)
    const { available } = ariaBatchTools(page)
    const result = await available.batch(JSON.stringify({ steps: [{ action: "click", target: "Jane Doe > Confirm" }] }))
    assert.match(result, /failed/, result)
    assert.equal(await page.evaluate(() => window.opened ?? false), false, "A dialog trigger was clicked.")
    console.log("OK aria-batch leaves a dialog trigger closed")
  } finally {
    await browser.close()
  }
}

let app
try {
  await checkSafeOpening()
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
      // rename-radio shows the name as text and a "Rename project" button.
      assert.match(snapshot, /Project name|Rename project/, label)
      if (arm.bridge === "base-ui" && arm.screen === "react-base-ui") {
        assert.ok(
          JSON.parse(snapshot).some(({ component, label }) => component === "input" && label === "Project name"),
          "The Base UI agent bridge must identify the native Project name field.",
        )
        const result = JSON.parse(await call(screen.port, "act", [JSON.stringify(golden)]))
        assert.equal(result.ok, true, JSON.stringify(result.error))
        assert.deepEqual(result.steps.map(({ step }) => step), golden.steps.map((_, index) => index), label)
      }
      if (arm.tools === "aria-batch" && arm.screen === "react-base-ui") {
        const survey = await call(screen.port, "survey")
        assert.match(survey, /Tab "Members" \(not selected now\)[\s\S]*Priya Shah/, survey)
        assert.match(survey, /Section "Email" \(closed now\)[\s\S]*Deploy failures/, survey)
        assert.match(await call(screen.port, "snapshot"), /tab "General" (?:\[active\] )?\[selected\]/, "survey puts the page back")
        const result = await call(screen.port, "batch", [JSON.stringify({ steps: ariaBatchSteps })])
        assert.match(result, /All 8 steps done/, result)
      }
      if (arm.tools === "aria-batch" && arm.screen === "react-base-ui-collapsible") {
        // A panel is named by the disclosure that controls it.
        const result = await call(screen.port, "batch", [JSON.stringify({ steps: [
          { action: "check", target: "Email > Deploy failures", value: true },
        ] })])
        assert.match(result, /All 1 steps done/, result)
      }
      if (arm.tools === "aria-batch" && arm.screen === "react-base-ui-sidebar-table") {
        // A table cell is scoped by its column's header.
        const result = await call(screen.port, "batch", [JSON.stringify({ steps: [
          { action: "click", target: "Notifications" },
          { action: "check", target: "Email > Deploy failures", value: true },
        ] })])
        assert.match(result, /All 2 steps done/, result)
        assert.match(result, /checkbox "Deploy failures Email" \[checked\]/, result)
      }
      if (arm.tools === "aria-batch" && arm.screen === "react-base-ui-multi-select") {
        const result = await call(screen.port, "batch", [JSON.stringify({ steps: [
          { action: "click", target: "Notifications" },
          { action: "select", target: "Email notifications", value: ["Deploy failures"] },
        ] })])
        assert.match(result, /All 2 steps done/, result)
        assert.match(result, /combobox "Email notifications": Deploy failures(;|$)/m, result)
      }
      if (arm.tools === "aria-batch" && arm.screen === "react-base-ui-rename-radio") {
        // A filled field whose form was not submitted is reported.
        const result = await call(screen.port, "batch", [JSON.stringify({ steps: [
          { action: "click", target: "Rename project" },
          { action: "fill", target: "Project name", value: "Atlas" },
        ] })])
        assert.match(result, /Not applied yet: .*"Rename" button was not pressed/, result)
      }
      if (arm.tools === "aria-batch" && arm.screen === "react-base-ui-paginated") {
        // A filtered list that loses its only row still reports it.
        const result = await call(screen.port, "batch", [JSON.stringify({ steps: [
          { action: "fill", target: "Search members", value: "Tom" },
          { action: "click", target: "Tom Becker > Remove" },
          { action: "click", target: "dialog > Remove" },
        ] })])
        assert.match(result, /All 3 steps done/, result)
        assert.doesNotMatch(result, /1\. fill[^\n]*is gone/, result)
        assert.match(result, /3\. click dialog > Remove: ok → [^\n]*row "Tom Becker[^"]*" is gone/, result)
      }
      if (arm.tools === "aria-batch" && arm.screen === "react-base-ui-submenu") {
        const result = await call(screen.port, "batch", [JSON.stringify({ steps: [
          { action: "click", target: "Priya Shah > Change role" },
          { action: "click", target: "Admin" },
          { action: "click", target: "Tom Becker > Remove" },
          { action: "click", target: "dialog > Remove" },
        ] })])
        assert.match(result, /All 4 steps done/, result)
        assert.match(result, /row "Priya Shah" now reads "Priya Shah Admin/, result)
        assert.match(result, /3\. click Tom Becker > Remove: ok → .*closed the open menu first/, result)
        assert.match(result, /row "Tom Becker[^"]*" is gone/, result)
      }
      if (arm.tools === "aria-batch" && arm.screen === "react-base-ui-toggle-group") {
        // Toggle buttons report their state in aria-pressed.
        const steps = [
          { action: "check", target: "Email > Deploy failures", value: true },
          { action: "check", target: "Email > Weekly digest", value: false },
          { action: "check", target: "Email > Mentions", value: true },
        ]
        const result = await call(screen.port, "batch", [JSON.stringify({ steps })])
        assert.match(result, /Deploy failures" \[pressed\][\s\S]*Weekly digest"(?! \[pressed\])[\s\S]*Mentions" \[pressed\]; already set[\s\S]*All 3 steps done/, result)
      }
      if (arm.tools === "aria-batch" && arm.screen === "react-base-ui-continue") {
        const result = await call(screen.port, "batch", [JSON.stringify({ steps: ariaBatchSteps.slice(2) })])
        assert.match(result, /3\. click dialog > Remove: failed/, result)
        assert.match(result, /Steps 1 to 2 stay done\. Send steps 3 to 6 again/, result)
        assert.match(result, /alertdialog "Remove Tom Becker\?"[\s\S]*button "Continue" \[ref=e\d+\]/, result)
        assert.doesNotMatch(result, /Ada Okafor/, "a failed step returns its scope, not the whole page")
      }
      const done = await call(screen.port, "done")
      assert.equal(done, "Done.", label)
      if ((arm.bridge === "base-ui" || arm.tools === "aria-batch") && arm.screen === "react-base-ui") {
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
