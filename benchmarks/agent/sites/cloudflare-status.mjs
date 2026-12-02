const searchLabel = "Search locations by city, state, or code"

export default {
  id: "cloudflare-status",
  name: "Cloudflare Status, Locations",
  url: "https://www.cloudflarestatus.com/locations",
  async setup(page) {
    // The filter shell renders before the live map and location rows are ready.
    await page.getByRole("button", { name: "Zoom in", exact: true }).waitFor()
    await page.locator("main canvas").waitFor()
    await page.getByText("Prague, Czechia", { exact: true }).first().waitFor()
    await page.locator('main[aria-busy="false"]').waitFor()
  },
  task: "Filter Locations to Europe, search for Prague, set the time zone to UTC, and switch the page theme to Light.",
  async check(page) {
    const { region, search, timeZone, theme, queryRegion, querySearch } = await page.evaluate(label => {
      const query = new URLSearchParams(location.search)
      return {
        region: document.querySelector('button[aria-label="All Regions"]')?.textContent.trim(),
        search: document.querySelector(`input[aria-label="${label}"]`)?.value,
        timeZone: document.querySelector('button[aria-label="Time zone"]')?.textContent.trim(),
        theme: document.querySelector('button[aria-label^="Theme: "]')?.getAttribute("aria-label"),
        queryRegion: query.get("region"),
        querySearch: query.get("search"),
      }
    }, searchLabel)
    const pragueVisible = await page.getByText("Prague, Czechia", { exact: true }).first().isVisible()
    const correct = region === "Europe" && queryRegion === "Europe" && search === "Prague" &&
      querySearch === "Prague" && timeZone === "UTC" && theme?.startsWith("Theme: light.") === true &&
      pragueVisible
    return {
      correct,
      detail: `region=${JSON.stringify(region ?? null)}, search=${JSON.stringify(search ?? null)}, query region=${JSON.stringify(queryRegion)}, query search=${JSON.stringify(querySearch)}, time zone=${JSON.stringify(timeZone ?? null)}, theme=${JSON.stringify(theme ?? null)}, Prague visible=${pragueVisible}`,
    }
  },
  golden: { steps: [
    { ref: "All Regions", action: "setOpen", args: [true] },
    { ref: "All Regions", action: "setValue", args: ["Europe"] },
    { ref: searchLabel, action: "setValue", args: ["Prague"] },
    { ref: "Time zone", action: "setValue", args: ["UTC"] },
    { ref: "Theme: system. Activate to switch to light.", action: "press" },
  ] },
  limits: [
    "On /history, after opening Type, setValue(\"Incident\") applied ?type=incident but the routed rerender replaced the trigger. The bridge reported that the old ref \"isn't available to agents now\" and skipped the remaining steps.",
  ],
}
