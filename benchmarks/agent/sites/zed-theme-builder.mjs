const groups = ["Comments & Docs", "Strings & Literals", "Numbers & Constants"]

export default {
  id: "zed-theme-builder",
  name: "Zed Theme Builder",
  url: "https://zed.dev/theme-builder",
  task: "In Zed Theme Builder, switch to Syntax and expand Strings & Literals, Numbers & Constants, and Comments & Docs. Open the color picker for Comment, switch it to RGB, and leave it open so I can read the channel values.",
  async setup(page) {
    await page.locator('button[aria-label="Import"][aria-expanded]').waitFor()
    await page.getByText("Setting up the workbench…", { exact: true }).waitFor({ state: "hidden" })
    const reject = page.getByRole("button", { name: "Reject All", exact: true })
    if (await reject.isVisible()) {
      await reject.click()
      await reject.waitFor({ state: "hidden" })
    }
  },
  async check(page) {
    const syntax = page.getByRole("tabpanel", { name: "Syntax", exact: true })
    const selected = await page.getByRole("tab", { name: "Syntax", selected: true }).isVisible()
    const panels = await Promise.all(groups.map(async (group) => {
      const name = new RegExp(`^${group} \\d+$`)
      const expanded = await syntax.getByRole("button", { name, expanded: true }).isVisible()
      const visible = await syntax.getByRole("region", { name }).isVisible()
      return { group, expanded, visible }
    }))
    const comments = syntax.getByRole("region", { name: /^Comments & Docs \d+$/ })
    const swatches = comments.getByRole("button", { name: "", exact: true, expanded: true })
    const [picker] = await swatches.evaluateAll((triggers) => triggers.map((trigger) => {
      const menu = document.getElementById(trigger.getAttribute("aria-controls") ?? "")
      const row = trigger.parentElement?.parentElement
      return {
        open: !!menu?.matches('[role="menu"]') && menu.checkVisibility({ visibilityProperty: true }),
        token: row?.querySelector("p")?.textContent.trim(),
        channels: [...menu?.querySelectorAll('input[aria-roledescription="Number field"]') ?? []].map((el) => ({
          label: document.getElementById(el.getAttribute("aria-labelledby") ?? "")?.textContent.trim(),
          value: el.value,
        })),
      }
    }))
    return {
      correct: selected && panels.every(({ expanded, visible }) => expanded && visible) &&
        picker?.open === true && picker.token === "Comment" &&
        picker.channels.map(({ label }) => label).join(",") === "R,G,B,A%",
      detail: JSON.stringify({ selected, panels, picker: picker ?? null }),
    }
  },
  golden: {
    steps: [
      { ref: "tabs", action: "setValue", args: ["Syntax"] },
      { ref: "Syntax", action: "open", args: ["Strings & Literals 6"] },
      { ref: "Syntax", action: "open", args: ["Numbers & Constants 3"] },
      { ref: "Comments & Docs 2", action: "setOpen", args: [true] },
      // The Comment and Doc Comment swatches are both unnamed menu triggers in Comments & Docs.
      { ref: "c135", action: "setOpen", args: [true] },
      { ref: "RGB", action: "press" },
    ],
  },
  limits: [
    "Hue setValue(220) in the open color picker returns No component Hue for its visible slider.",
    "Hex color with alpha setValue updates the draft field and leaves the displayed token color unchanged.",
    "Export setOpen(true) on the unedited theme reports that the disabled dialog takes no actions.",
  ],
}
