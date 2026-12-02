const query = "public weather"

export default {
  id: "mintlify-perplexity",
  name: "Mintlify — Perplexity Search the Web",
  url: "https://docs.perplexity.ai/api-reference/search-post",
  async setup(page) {
    await page.getByRole("button", { name: "Try it", exact: true }).waitFor()
  },
  task: `Switch the docs to dark mode and show the Python code sample. Open the API playground, enter "${query}" in the query field, and leave the playground open. Prepare the request without sending it.`,
  async check(page) {
    const { theme, language, playgroundOpen, value } = await page.evaluate(() => {
      const chooser = [...document.querySelectorAll('button[aria-label="Select language"]')]
        .find(button => !button.closest('[role="dialog"]') && button.checkVisibility())
      const playground = document.querySelector('[role="dialog"][aria-label="API playground"][data-open]')
      return {
        theme: document.documentElement.getAttribute("data-theme-preference"),
        language: chooser?.textContent.trim() ?? null,
        playgroundOpen: Boolean(playground),
        value: playground?.querySelector('input[aria-label="Enter query"]')?.value ?? null,
      }
    })
    return {
      correct: theme === "dark" && language === "Python" && playgroundOpen && value === query,
      detail: `theme=${JSON.stringify(theme)}, language=${JSON.stringify(language)}, playground open=${playgroundOpen}, query=${JSON.stringify(value)}`,
    }
  },
  golden: { steps: [
    { ref: "Switch to dark theme", action: "press" },
    { ref: "Select language", action: "press", args: ["Python"] },
    { ref: "Try it", action: "press" },
    { ref: "Enter query", action: "setValue", args: [query] },
  ] },
  limits: [
    'Calling setValue("string[]") on "Select schema type" selects it, but the bridge reports a resulting value of undefined.',
    'Calling setValue("400") on the response tabs selects 400, but the bridge reports a resulting value of undefined.',
    'Calling setOpen(true) on the playground body’s optional fields reveals the fields, but the bridge reports that the section is still closed.',
  ],
}
