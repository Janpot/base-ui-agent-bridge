#!/usr/bin/env node
// Probe a public page: is it built with Base UI, and what does the bridge see on it?
// Usage: node sites/probe.mjs <url> [--wait ms] [--click "<css selector>"] [--full]
// Read-only: loads the page once, aborts every request that is not GET or HEAD, never logs in.


import { chromium } from "@playwright/test"
import { bridgeBundle } from "./lib.mjs"
const [url, ...rest] = process.argv.slice(2)
const flag = (name) => (rest.includes(name) ? rest[rest.indexOf(name) + 1] ?? true : undefined)
if (!url) {
  console.error('Usage: node probe.mjs <url> [--wait ms] [--click "<css selector>"] [--full]')
  process.exit(1)
}

const marks = {
  "base-ui": /data-base-ui-|Base UI:|@base-ui\/|base-ui-components/,
  radix: /data-radix-|@radix-ui\//,
  "headless-ui": /headlessui-|@headlessui\//,
  "react-aria": /data-rac\b|react-aria/,
  ark: /@ark-ui\/|@zag-js\//,
  "material-ui": /MuiButtonBase|@mui\/material/,
}

const browser = await chromium.launch({ headless: true })
try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: "block" })
  await context.route("**/*", (route) =>
    ["GET", "HEAD"].includes(route.request().method()) ? route.continue() : route.abort())
  const page = await context.newPage()
  const inScripts = Object.fromEntries(Object.keys(marks).map((name) => [name, 0]))
  let scripts = 0
  page.on("response", async (response) => {
    if (response.request().resourceType() !== "script") return
    const text = await response.text().catch(() => "")
    scripts++
    for (const [name, pattern] of Object.entries(marks)) if (pattern.test(text)) inScripts[name]++
  })
  const response = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 45_000 })
  await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => {})
  await page.waitForTimeout(Number(flag("--wait") ?? 1500))
  const click = flag("--click")
  if (typeof click === "string") {
    await page.locator(click).first().click({ timeout: 5000 })
    await page.waitForTimeout(800)
  }

  const dom = await page.evaluate(() => {
    const count = (selector) => document.querySelectorAll(selector).length
    const attrs = {}
    for (const el of document.querySelectorAll("*")) {
      for (const { name } of el.attributes) {
        const family = /^data-(base-ui|radix|headlessui|rac|scope|slot)/.exec(name)?.[1]
        if (family) attrs[family] = (attrs[family] ?? 0) + 1
      }
    }
    const roles = {}
    for (const el of document.querySelectorAll("[role]")) roles[el.getAttribute("role")] = (roles[el.getAttribute("role")] ?? 0) + 1
    return {
      title: document.title,
      elements: count("*"),
      baseUiIds: count('[id^="base-ui-"]'),
      baseUiPortals: count("[data-base-ui-portal]"),
      radixIds: count('[id^="radix-"]'),
      headlessIds: count('[id^="headlessui-"]'),
      muiClasses: count('[class*="Mui"]'),
      dataAttributeFamilies: attrs,
      roles,
      native: { button: count("button"), input: count("input"), select: count("select"), textarea: count("textarea") },
    }
  })

  let bridge
  try {
    await page.evaluate(bridgeBundle())
    bridge = await page.evaluate(async (full) => {
      const agent = window.__bridge.createAgent()
      const started = performance.now()
      const snapshot = agent.snapshot()
      const snapshotMs = Math.round(performance.now() - started)
      const kinds = {}
      for (const entry of snapshot) kinds[entry.component] = (kinds[entry.component] ?? 0) + 1
      const startedClosed = performance.now()
      const closed = await agent.query({ closed: true }).catch((error) => ({ error: String(error) }))
      return {
        snapshotMs,
        entries: snapshot.length,
        chars: JSON.stringify(snapshot).length,
        kinds,
        closedQuery: Array.isArray(closed)
          ? { entries: closed.length, chars: JSON.stringify(closed).length, ms: Math.round(performance.now() - startedClosed) }
          : closed,
        sample: full ? snapshot : snapshot.slice(0, 12),
      }
    }, !!flag("--full"))
  } catch (error) {
    bridge = { error: String(error?.message ?? error).split("\n")[0] }
  }
  const ariaSnapshotChars = (await page.locator("body").ariaSnapshot({ mode: "ai" }).catch(() => "")).length

  console.log(JSON.stringify({
    url, finalUrl: page.url(), status: response?.status(), scriptsRead: scripts, librariesFoundInScripts: inScripts,
    dom, ariaSnapshotChars, bridge,
  }, null, 2))
} finally {
  await browser.close()
}
