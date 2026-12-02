const currency = "Default Currency"
const euros = "EUR — Euro"
const publicStatistics = "Public Statistics"
const emailNotifications = "Email Notifications"
const taxFaq = "Can I export my data for tax purposes?"

export default {
  id: "shadcn-preview",
  name: "shadcn/ui Base UI preview 02",
  url: "https://ui.shadcn.com/preview/base/preview-02",
  task: "In Preferences, set Default Currency to euros and turn off Public Statistics and Email Notifications. Leave the preferences unsaved and expand the FAQ about exporting data for tax purposes.",
  async check(page) {
    const control = (role, name) => page.getByRole(role, { name, exact: true })
    const attr = (locator, name) => locator.evaluateAll((elements, name) =>
      elements.map(element => element.getAttribute(name)), name)
    const [currencies, publicChecked, emailChecked, faqExpanded] = await Promise.all([
      control("combobox", currency).locator('[data-slot="select-value"]').allTextContents(),
      attr(control("switch", publicStatistics), "aria-checked"),
      attr(control("switch", emailNotifications), "aria-checked"),
      attr(control("button", taxFaq), "aria-expanded"),
    ])
    const selected = currencies.map(text => text.trim())
    return {
      correct: selected.length === 1 && selected[0] === euros &&
        publicChecked.length === 1 && publicChecked[0] === "false" &&
        emailChecked.length === 1 && emailChecked[0] === "false" &&
        faqExpanded.length === 1 && faqExpanded[0] === "true",
      detail: JSON.stringify({ selected, publicChecked, emailChecked, faqExpanded }),
    }
  },
  golden: {
    steps: [
      { ref: currency, action: "setOpen", args: [true] },
      { ref: currency, action: "setValue", args: [euros] },
      { ref: publicStatistics, action: "setChecked", args: [false] },
      { ref: emailNotifications, action: "setChecked", args: [false] },
      { ref: taxFaq, action: "open" },
    ],
  },
  limits: [
    'Calling setValue("EUR — Euro") first on the closed Default Currency select fails with "c11 isn\'t available to agents now." The bridge hit-tests the option while the listbox is still positioned offscreen. An explicit setOpen(true) before setValue succeeds.',
  ],
}
