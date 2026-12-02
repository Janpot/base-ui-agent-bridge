// Shared by the real-site checks: open a public page safely and put the bridge on it.
import { execFileSync } from "node:child_process"
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { chromium } from "@playwright/test"

const bridgeSource = path.join(import.meta.dirname, "../../../packages/bridge/src/index.ts")

// The bridge as one script that puts its exports on `window.__bridge`, built from this repo's source.
export function bridgeBundle() {
  const dir = mkdtempSync(path.join(tmpdir(), "bridge-bundle-"))
  const entry = path.join(dir, "entry.ts")
  writeFileSync(entry, `import * as bridge from ${JSON.stringify(bridgeSource)}\n;(globalThis as any).__bridge = bridge\n`)
  execFileSync("bun", ["build", entry, "--format=iife", "--target=browser", `--outfile=${dir}/bridge.js`], { stdio: "pipe" })
  return readFileSync(path.join(dir, "bridge.js"), "utf8")
}

export function blockedResponse(response) {
  if (response?.headers()["cf-mitigated"] === "challenge") return "browser challenge"
  const status = response?.status()
  if ([401, 403, 429, 451, 503].includes(status)) return `HTTP ${status}`
}

/**
 * Opens a site module's page. Only GET and HEAD leave the browser, plus the
 * read-only POST endpoints the module lists in `allowPost` (a search API, say).
 */
export async function openSite(site, { headless = true, initScript } = {}) {
  const browser = await chromium.launch({ headless, executablePath: process.env.CHROMIUM })
  try {
    const context = await browser.newContext({ viewport: site.viewport ?? { width: 1280, height: 900 }, serviceWorkers: "block" })
    if (initScript) await context.addInitScript({ content: initScript })
    const abortedRequests = []
    await context.route("**/*", (route) => {
      const request = route.request()
      const method = request.method()
      const safe = ["GET", "HEAD"].includes(method) ||
        (method === "POST" && (site.allowPost ?? []).some((pattern) => pattern.test(request.url())))
      if (safe) return route.continue()
      abortedRequests.push({ method, host: new URL(request.url()).host })
      return route.abort()
    })
    const page = await context.newPage()
    const response = await page.goto(site.url, { waitUntil: "domcontentloaded", timeout: 45_000 })
    const block = blockedResponse(response)
    if (block) throw new Error(`${site.id}: ${block}.`)
    await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => {})
    if (/^(?:Just a moment[.…]*|Access Denied|Attention Required! \| Cloudflare|Request blocked)$/i.test(await page.title())) {
      throw new Error(`${site.id}: browser challenge or access denied.`)
    }
    await site.setup?.(page)
    return { browser, page, abortedRequests }
  } catch (error) {
    await browser.close()
    throw error
  }
}

export async function loadSite(file) {
  const site = (await import(path.resolve(file))).default
  for (const key of ["id", "name", "url", "task", "check", "golden"]) {
    if (site?.[key] == null) throw new Error(`${file} has no "${key}".`)
  }
  return site
}
