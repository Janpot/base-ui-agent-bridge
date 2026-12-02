// node sites/golden.mjs sites/<id>.mjs [--headed]
// Checks a site module without an LLM: the untouched page must fail `check`,
// and after the bridge runs `golden` in one act call it must pass.
import { bridgeBundle, loadSite, openSite } from "./lib.mjs"

const [file, ...flags] = process.argv.slice(2)
const site = await loadSite(file)
const { browser, page } = await openSite(site, { headless: !flags.includes("--headed") })
try {
  const before = await site.check(page)
  const ariaChars = (await page.locator("body").ariaSnapshot({ mode: "ai" }).catch(() => "")).length
  await page.evaluate(bridgeBundle())
  const run = await page.evaluate(async (input) => {
    const agent = window.__bridge.createAgent()
    const snapshot = agent.snapshot()
    const started = performance.now()
    const result = await agent.act(input)
    return { ms: Math.round(performance.now() - started), snapshotEntries: snapshot.length, snapshotChars: JSON.stringify(snapshot).length, result }
  }, site.golden)
  const after = await site.check(page)
  const ok = before.correct === false && run.result.ok === true && after.correct === true
  console.log(JSON.stringify({ site: site.id, ok, before, actMs: run.ms, snapshotEntries: run.snapshotEntries,
    snapshotChars: run.snapshotChars, ariaSnapshotChars: ariaChars, after, result: run.result }, null, 2))
  process.exitCode = ok ? 0 : 1
} finally {
  await browser.close()
}
