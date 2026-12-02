export default {
  id: "cloudflare-workers-ai",
  name: "Cloudflare Workers AI model catalog",
  url: "https://developers.cloudflare.com/workers-ai/models/",
  async setup(page) {
    const reject = page.getByRole("button", { name: "Reject All", exact: true })
    try {
      await reject.waitFor({ state: "visible", timeout: 5000 })
    } catch (error) {
      if (error.name !== "TimeoutError") throw error
    }
    if (await reject.isVisible()) await reject.click()
    await page.locator("#onetrust-banner-sdk, .onetrust-pc-dark-filter")
      .filter({ visible: true }).first().waitFor({ state: "detached" })

    const sort = page.locator('button[aria-haspopup="listbox"]')
    await sort.waitFor()
    await page.locator("astro-island[ssr]").filter({ has: sort }).waitFor({ state: "detached" })
  },
  task: "Sort the model catalog oldest first, search for whisper, and select exactly whisper and whisper-large-v3-turbo for comparison.",
  async check(page) {
    const { sort, search, selected } = await page.evaluate(() => ({
      sort: document.querySelector('button[aria-haspopup="listbox"]')?.textContent.trim(),
      search: document.querySelector('input[aria-label="Search models"]')?.value,
      selected: [...document.querySelectorAll('button[aria-pressed="true"][aria-label^="Remove "][aria-label$=" from comparison"]')]
        .map(button => button.getAttribute("aria-label").replace(/^Remove | from comparison$/g, "")),
    }))
    const correct = sort === "Oldest first" && search === "whisper" && selected.length === 2 &&
      selected.includes("whisper") && selected.includes("whisper-large-v3-turbo")
    return {
      correct,
      detail: `sort=${JSON.stringify(sort ?? null)}, search=${JSON.stringify(search ?? null)}, selected=${JSON.stringify(selected)}`,
    }
  },
  golden: { steps: [
    { ref: "Newest first", action: "setValue", args: ["Oldest first"] },
    { ref: "Search models", action: "setValue", args: ["whisper"] },
    { ref: "Add whisper to comparison", action: "press" },
    { ref: "Add whisper-large-v3-turbo to comparison", action: "press" },
  ] },
  limits: [
    "Task Types, Capabilities and Authors opened with setOpen(true). Calling setValue with Automatic Speech Recognition, Function calling or ai4bharat, respectively, returned \"No button ... Buttons: none.\" and left the option unselected.",
    "Compare 2 models setOpen(true) opened the native comparison dialog with both model columns, but the bridge reported \"didn't take: it is still false.\"",
  ],
}
