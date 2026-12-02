const searchLabel = "Search models..."

export default {
  id: "openrouter-models",
  name: "OpenRouter Models",
  url: "https://openrouter.ai/models",
  async setup(page) {
    await page.getByRole("textbox", { name: searchLabel, exact: true }).waitFor({ timeout: 15_000 })
    await page.getByRole("region", { name: "Input modalities", exact: true })
      .getByRole("checkbox", { name: "Image", exact: true }).waitFor({ timeout: 15_000 })
    const decline = page.getByRole("button", { name: "Decline", exact: true })
    if (await decline.isVisible()) {
      await decline.click()
      await decline.waitFor({ state: "hidden" })
    }
  },
  task: 'In the model catalog, search for "vision", turn on Image under Input modalities, sort by lowest pricing, and leave the Providers filters expanded.',
  async check(page) {
    const inputModalities = page.getByRole("region", { name: "Input modalities", exact: true })
    const [imageChecked] = await inputModalities.getByRole("checkbox", { name: "Image", exact: true })
      .evaluateAll(els => els.map(el => el.getAttribute("aria-checked")))
    const [providersExpanded] = await page.getByRole("button", { name: "Providers", exact: true })
      .evaluateAll(els => els.map(el => el.getAttribute("aria-expanded")))
    const [search] = await page.getByRole("textbox", { name: searchLabel, exact: true })
      .evaluateAll(els => els.map(el => el.value))
    // The sort control is the first visible combobox, followed by the variant picker.
    const [sort] = (await page.getByRole("combobox").allTextContents()).map(text => text.trim())
    return {
      correct: imageChecked === "true" && providersExpanded === "true" &&
        sort === "Pricing: Low to High" && search === "vision",
      detail: JSON.stringify({ imageChecked: imageChecked ?? null, providersExpanded: providersExpanded ?? null,
        sort: sort ?? null, search: search ?? null }),
    }
  },
  golden: { steps: [
    // The search has a placeholder as its only label, and the bridge lists multiple inputs.
    { ref: "c38", action: "setValue", args: ["vision"] },
    { ref: "Image", action: "setChecked", args: [true] },
    // Searching changes the default sort from Newest to Top Weekly.
    { ref: "Top Weekly", action: "setValue", args: ["Pricing: Low to High"] },
    { ref: "Providers", action: "open", args: ["Providers"] },
  ] },
  limits: [
    'Calling setValue("Table view") on "Models display format" selects the tab and renders the table. The bridge reports \'took "Table view", not "Table view"\' because the tab has no linked tabpanel.',
  ],
}
