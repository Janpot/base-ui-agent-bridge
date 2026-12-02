// A worked example of a site module. Real modules are named after their site.
export default {
  id: "example-base-ui-docs",
  name: "Base UI docs, Tabs page (example)",
  url: "https://base-ui.com/react/components/tabs",
  task: "On the Tabs documentation page, in the first demo, switch to the Projects tab.",
  async check(page) {
    const selected = await page.locator('[role=tablist] [role=tab][aria-selected=true]').first().innerText().catch(() => "")
    return { correct: selected.trim() === "Projects", detail: `first tablist shows "${selected.trim()}"` }
  },
  // Two demos on the page have a Projects tab, so the golden call names the first tab list by ref.
  golden: { steps: [{ ref: "c2", action: "setValue", args: ["Projects"] }] },
}
