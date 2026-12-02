export default {
  id: "intercom-pricing",
  name: "Intercom Pricing",
  url: "https://www.intercom.com/pricing",
  async setup(page) {
    await page.getByRole("button", { name: "Add a seat", exact: true }).waitFor({ timeout: 15_000 })
    const privacy = page.getByRole("dialog", { name: "Privacy", exact: true })
    const reject = privacy.getByRole("button", { name: "Reject All", exact: true })
    await reject.waitFor({ timeout: 2500 }).catch(() => {})
    if (await reject.isVisible()) {
      await reject.click()
      await privacy.waitFor({ state: "hidden" })
    }
  },
  task: "In the quick cost estimate, price the Advanced plan for two seats on monthly billing, then open and leave the full plan features comparison on screen.",
  async check(page) {
    // The modal hides the calculator from the accessibility tree while open.
    const estimate = await page.evaluate(() => {
      const heading = [...document.querySelectorAll("h2")].find(el => el.textContent.trim() === "Get a quick cost estimate")
      const section = heading?.closest("section")
      const removeSeat = section?.querySelector('button[aria-label="Remove a seat"]')
      return {
        annualBilling: section?.querySelector('[role="switch"]')?.getAttribute("aria-checked") ?? null,
        seats: removeSeat?.nextElementSibling?.textContent.trim() ?? null,
        plan: section?.querySelector('[role="combobox"]')?.textContent.trim() ?? null,
      }
    })
    const comparisonOpen = await page.getByRole("dialog", { name: "Features comparison", exact: true }).isVisible()
    return {
      correct: estimate.annualBilling === "false" && estimate.seats === "2" &&
        estimate.plan === "Advanced" && comparisonOpen,
      detail: JSON.stringify({ ...estimate, comparisonOpen }),
    }
  },
  golden: { steps: [
    // The pricing cards and the calculator both have a "Pay annually" switch.
    { ref: "c26", action: "setChecked", args: [false] },
    { ref: "Add a seat", action: "press" },
    { ref: "Essential", action: "setValue", args: ["Advanced"] },
    { ref: "Compare all plan features", action: "setOpen", args: [true] },
  ] },
  limits: [
    '"Conversation volume" responds to the keyboard as a slider, but the bridge query for kind "slider" returns no controls. The exact-value textbox is separate.',
  ],
}
