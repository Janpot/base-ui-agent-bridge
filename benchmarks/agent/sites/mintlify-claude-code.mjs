export default {
  id: "mintlify-claude-code",
  name: "Mintlify — Claude Code Overview",
  url: "https://code.claude.com/docs/en/overview",
  async setup(page) {
    await page.getByRole("tab", { name: "Homebrew", exact: true }).waitFor()
    const cookieSettings = page.getByRole("dialog", { name: "Cookie settings", exact: true })
    const reject = cookieSettings.getByRole("button", { name: "Reject all cookies", exact: true })
    if (await reject.isVisible()) {
      await reject.click()
      await cookieSettings.waitFor({ state: "hidden" })
    }
  },
  task: "Select Homebrew under the Terminal installation tab, then switch the installation view to VS Code. Switch the docs to dark mode and leave the documentation search open.",
  async check(page) {
    const search = page.locator('[role="dialog"][data-search-item="dialog"][data-open]')
    // The search button can open a loading dialog before the search UI mounts.
    if (await page.locator('[role="dialog"][data-search-shell-popup]').isVisible()) {
      await search.waitFor({ state: "visible", timeout: 5000 }).catch(() => {})
    }
    const searchOpen = await search.isVisible()
    const { selected, theme } = await page.evaluate(() => ({
      selected: [...document.querySelectorAll('[role="tab"][aria-selected="true"]')]
        .map(tab => tab.textContent.trim()),
      theme: document.documentElement.getAttribute("data-theme-preference"),
    }))
    return {
      correct: selected.includes("Homebrew") && selected.includes("VS Code") && theme === "dark" && searchOpen,
      detail: `selected tabs=${JSON.stringify(selected)}, theme=${JSON.stringify(theme)}, search open=${searchOpen}`,
    }
  },
  golden: { steps: [
    { ref: "Homebrew", action: "setValue", args: ["Homebrew"] },
    { ref: "VS Code", action: "setValue", args: ["VS Code"] },
    { ref: "Change theme preference", action: "press", args: ["Dark"] },
    { ref: "Search...", action: "press" },
  ] },
  limits: [
    'Calling setOpen(false) on "Hide table of contents" collapses it, but the bridge reports that it is still open.',
  ],
}
