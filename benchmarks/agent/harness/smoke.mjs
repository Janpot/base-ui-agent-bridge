import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs"
import path from "node:path"
import { frameworks, startApp } from "./app.mjs"
import { openScreen } from "./browser.mjs"
import { isCorrect } from "./task.mjs"

const golden = JSON.parse(readFileSync(new URL("../../../docs/research/golden-act-call.json", import.meta.url), "utf8")).input

// The settings task through Playwright MCP, one action per call, addressed by
// role and name as a model could write it from the task without reading the page.
const playwrightMcpSteps = [
  ["browser_type", { target: 'role=textbox[name="Project name"]', text: "Atlas" }],
  ["browser_click", { target: 'role=combobox[name="Visibility"]' }],
  ["browser_click", { target: 'role=option[name="Internal"]' }],
  ["browser_click", { target: 'role=tab[name="Members"]' }],
  ["browser_click", { target: 'role=button[name="Actions for Priya Shah"]' }],
  ["browser_click", { target: 'role=menuitem[name="Make admin"]' }],
  ["browser_click", { target: 'role=button[name="Actions for Tom Becker"]' }],
  ["browser_click", { target: 'role=menuitem[name="Remove"]' }],
  ["browser_click", { target: 'role=alertdialog >> role=button[name="Remove"]' }],
  ["browser_click", { target: 'role=tab[name="Notifications"]' }],
  ["browser_click", { target: 'role=button[name="Email"]' }],
  ["browser_click", { target: 'role=switch[name="Deploy failures"]' }],
  ["browser_click", { target: 'role=switch[name="Weekly digest"]' }],
  ["browser_click", { target: 'role=button[name="Save settings"]' }],
]

// The same task as one Playwright script.
const playwrightMcpCode = `async (page) => {
  await page.getByRole("textbox", { name: "Project name" }).fill("Atlas")
  await page.getByRole("combobox", { name: "Visibility" }).click()
  await page.getByRole("option", { name: "Internal" }).click()
  await page.getByRole("tab", { name: "Members" }).click()
  await page.getByRole("button", { name: "Actions for Priya Shah" }).click()
  await page.getByRole("menuitem", { name: "Make admin" }).click()
  await page.getByRole("button", { name: "Actions for Tom Becker" }).click()
  await page.getByRole("menuitem", { name: "Remove" }).click()
  await page.getByRole("alertdialog").getByRole("button", { name: "Remove" }).click()
  await page.getByRole("tab", { name: "Notifications" }).click()
  await page.getByRole("button", { name: "Email" }).click()
  await page.getByRole("switch", { name: "Deploy failures" }).setChecked(true)
  await page.getByRole("switch", { name: "Weekly digest" }).setChecked(false)
  await page.getByRole("button", { name: "Save settings" }).click()
}`

// The settings task as one aria-batch call, written from the task's words.
const step = (action, role, name, value) => ({ action, target: { role, name }, ...(value !== undefined && { value }) })
const ariaBatchSteps = [
  step("fill", "textbox", "Project name", "Atlas"),
  step("select", "combobox", "Visibility", "Internal"),
  step("click", "tab", "Members"),
  step("click", "button", "Priya Shah"),
  step("click", "menuitem", "Make admin"),
  step("click", "button", "Tom Becker"),
  // A menu is labelled by its trigger's aria-label, not its text.
  { ...step("click", "menuitem", "Remove"), target: { role: "menuitem", name: "Remove", within: "Actions for Tom Becker" } },
  step("click", "button", "Remove"),
  step("click", "tab", "Notifications"),
  step("click", "button", "Email"),
  step("check", "switch", "Deploy failures", true),
  step("check", "switch", "Weekly digest", false),
  step("click", "button", "Save settings"),
]
// The same without opening tabs or sections: the reveal arm finds them. The
// switches name their section, and Slack's Deploy failures must not be taken
// for Email's, nor Email's for Slack's.
const within = (stepped, text) => ({ ...stepped, target: { ...stepped.target, within: text } })
const ariaBatchRevealSteps = [
  ...ariaBatchSteps.slice(0, 8).filter(({ target }) => target.role !== "tab"),
  within(step("check", "switch", "Deploy failures", true), "Email notifications"),
  within(step("check", "switch", "Weekly digest", false), "Email notifications"),
  within(step("check", "switch", "Deploy failures", true), "Slack"),
  step("click", "button", "Save settings"),
]

// The plan arm's steps as a model writes them from the task, without looking.
const ariaBatchPlanSteps = [
  { action: "fill", target: "Project name", value: "Atlas" },
  { action: "select", target: "Visibility", value: "Internal" },
  { action: "click", target: "Priya Shah > Admin" },
  { action: "click", target: "Tom Becker > Remove" },
  { action: "click", target: "dialog > Remove" },
  { action: "check", target: "Email notifications > Deploy failures", value: true },
  { action: "check", target: "Email notifications > Weekly digest", value: false },
  { action: "click", target: "Save" },
]

// On the roles screen: the plan the aria-batch-plan arm wrote on the original
// screen, and the call the bridge arm wrote there.
const rolesPlanSteps = [
  { action: "fill", target: "Project name", value: "Atlas" },
  { action: "select", target: "Visibility", value: "Internal" },
  { action: "select", target: "Priya Shah > Role", value: "Admin" },
  { action: "click", target: "Tom Becker > Remove" },
  { action: "click", target: "dialog > Confirm" },
  { action: "check", target: "Email notifications > Deploy failures", value: true },
  { action: "check", target: "Email notifications > Weekly digest", value: false },
  { action: "click", target: "Save" },
]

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
      if (arm.adversarial) {
        // harness/screens.mjs proves these screens; here only the tools come up.
        assert.match(await call(screen.port, "snapshot"), /Project name/, label)
        assert.equal(await call(screen.port, "done"), "Done.", label)
        console.log(`OK ${label}`)
        continue
      }
      const playwrightMcp = arm.tools.startsWith("pw-mcp")
      const ariaBatch = arm.tools.startsWith("aria-batch")
      const snapshot = await call(screen.port, playwrightMcp ? "browser_snapshot" : "snapshot")
      if (arm.tools === "agent") {
        assert.ok(screen.tools?.some((tool) => tool.name === "snapshot"), label)
      }
      assert.match(snapshot, /Project name/, label)
      const roles = arm.screen === "react-base-ui-roles"
      const continued = arm.screen === "react-base-ui-continue"
      if (continued && arm.bridge === "base-ui") {
        // Informational: what the bridge does with its usual call here.
        const result = JSON.parse(await call(screen.port, "act", [JSON.stringify(golden)]))
        console.log(`  bridge's usual call on the continue screen: ok=${result.ok}`, JSON.stringify(result.error ?? "").slice(0, 300))
      }
      if (roles && arm.bridge === "base-ui") {
        // Informational: what the bridge does with its usual call here.
        const result = JSON.parse(await call(screen.port, "act", [JSON.stringify(golden)]))
        console.log(`  bridge's usual call on the roles screen: ok=${result.ok}`, JSON.stringify(result.error ?? "").slice(0, 300))
      }
      if (arm.tools.startsWith("aria-batch-survey")) {
        // Survey lists what is hidden and leaves the page as it was.
        const deep = arm.tools === "aria-batch-survey-deep"
        const focused = arm.tools === "aria-batch-survey-focus"
        const listed = await call(
          screen.port,
          "survey",
          deep || focused ? [JSON.stringify({ focus: ["Priya Shah", "Tom Becker", "Visibility"] })] : []
        )
        if (focused) {
          // Only the menus on the named rows and the named dropdown.
          const items = roles ? /rows "Priya Shah[^"]*" and "Tom Becker[^"]*" opens: Admin, Member/ : /rows "Priya Shah[^"]*" and "Tom Becker[^"]*" opens: Make admin, Remove/
          assert.match(listed, items, `${label}:\n${listed}`)
          assert.match(listed, /"Visibility" opens: Private, Internal, Public/, `${label}:\n${listed}`)
          assert.match(listed, roles ? /22 menus and dropdowns did not match/ : /22 menus and dropdowns did not match/, `${label}:\n${listed}`)
        }
        if (deep) {
          const items = roles ? /Admin, Member/ : /each row of the list \(23 rows\) opens: Make admin, Remove/
          assert.match(listed, items, `${label}: deep survey lacks the row menus:\n${listed}`)
          assert.match(listed, /"Visibility" opens: Private, Internal, Public/, `${label}:\n${listed}`)
        }
        for (const text of ["Priya Shah", "Weekly digest", 'Section "Slack"']) {
          assert.ok(listed.includes(text), `${label}: survey lacks ${text}:\n${listed}`)
        }
        const after = await call(screen.port, "snapshot")
        assert.match(after, /tab "General" (?:\[active\] )?\[selected\]/, `${label}: survey moved the page:\n${after}`)
        if (process.env.SMOKE_VERBOSE) {
          console.log(`  survey: ${listed.length} characters\n${listed}`)
        }
      }
      if (continued && arm.tools.startsWith("aria-batch-")) {
        const steps = ariaBatchPlanSteps.map((step) =>
          step.target === "dialog > Remove" ? { ...step, target: "dialog > Continue" } : step
        )
        const result = await call(screen.port, "batch", [JSON.stringify({ steps })])
        assert.match(result, /All 8 steps done/, `${label}:\n${result}`)
      }
      if (roles && arm.tools.startsWith("aria-batch-")) {
        const result = await call(screen.port, "batch", [JSON.stringify({ steps: rolesPlanSteps })])
        assert.match(result, /All 8 steps done/, `${label}:\n${result}`)
      }
      if (arm.bridge === "base-ui" && !roles && !continued) {
        assert.ok(
          JSON.parse(snapshot).some(({ component, label }) => component === "input" && label === "Project name"),
          "The Base UI agent bridge must identify the native Project name field.",
        )
        const result = JSON.parse(await call(screen.port, "act", [JSON.stringify(golden)]))
        assert.equal(result.ok, true, JSON.stringify(result.error))
        assert.deepEqual(result.steps.map(({ step }) => step), golden.steps.map((_, index) => index), label)
      }
      if (arm.tools === "pw-mcp") {
        for (const [tool, input] of playwrightMcpSteps) {
          const result = await call(screen.port, tool, [JSON.stringify(input)])
          assert.doesNotMatch(result, /^### Error/m, `${label}: ${tool} ${input.target}: ${result}`)
        }
      }
      if (arm.tools === "pw-mcp-code") {
        const result = await call(screen.port, "browser_run_code_unsafe", [JSON.stringify({ code: playwrightMcpCode })])
        assert.doesNotMatch(result, /^### Error/m, `${label}: ${result}`)
      }
      if (arm.tools === "aria-batch") {
        // Refs from the snapshot keep working for every step of a batch.
        const ref = (pattern) => snapshot.match(new RegExp(`${pattern} \\[ref=(e\\d+)\\]`))[1]
        const name = ref('textbox "Project name"')
        const byRefs = await call(screen.port, "batch", [JSON.stringify({ steps: [
          { action: "fill", target: name, value: "Atlas" },
          { action: "select", target: ref('combobox "Visibility"'), value: "Internal" },
          { action: "click", target: ref('tab "Members"') },
        ] })])
        assert.match(byRefs, /All 3 steps done/, byRefs)
        // The General panel is gone, and its ref with it.
        const started = Date.now()
        const stale = await call(screen.port, "batch", [JSON.stringify({ steps: [{ action: "click", target: name }] })])
        assert.match(stale, /is not on the page now/, stale)
        assert.ok(Date.now() - started < 3000, `A stale ref took ${Date.now() - started} ms to fail.`)
        const stopped = await call(screen.port, "batch", [JSON.stringify({ steps: [
          step("click", "tab", "General"),
          step("click", "menuitem", "Not on the page"),
          step("click", "button", "Save settings"),
        ] })])
        assert.match(stopped, /2\. click menuitem "Not on the page": failed/, stopped)
        assert.match(stopped, /Step 3 was not run\. Step 1 stays done\. Send steps 2 to 3 again[\s\S]*The page now:[\s\S]*Project name/, stopped)
      }
      if (ariaBatch && !roles && !continued) {
        const steps = {
          "aria-batch": ariaBatchSteps,
          "aria-batch-reveal": ariaBatchRevealSteps,
          "aria-batch-plan": ariaBatchPlanSteps,
          "aria-batch-survey": ariaBatchPlanSteps,
          "aria-batch-survey-deep": ariaBatchPlanSteps,
          "aria-batch-survey-focus": ariaBatchPlanSteps,
        }[arm.tools]
        const result = await call(screen.port, "batch", [JSON.stringify({ steps })])
        assert.match(result, new RegExp(`All ${steps.length} steps done`), `${label}:\n${result}`)
        if (process.env.SMOKE_VERBOSE) {
          console.log(result)
        }
      }
      const done = await call(screen.port, "done")
      assert.equal(done, "Done.", label)
      if ((arm.bridge === "base-ui" && !roles && !continued) || playwrightMcp || ariaBatch) {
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
