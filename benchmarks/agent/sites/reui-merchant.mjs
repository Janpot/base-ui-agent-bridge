export default {
  id: "reui-merchant",
  name: "ReUI Merchant dashboard",
  url: "https://merchant-retail.reui.io/home",
  task: "Set the inventory Category to Coffee, search SKUs for Coffee, and set Rows per page to 10. Set the reporting Period to Last month. In Display options, turn off Vendor shipments and close the menu, then leave Notifications open.",
  async setup(page) {
    await page.locator('button[role="combobox"][aria-label="Category"][aria-expanded]').waitFor()
  },
  async check(page) {
    const state = await page.evaluate(() => {
      const selected = (label) => document.querySelector(`button[role="combobox"][aria-label="${label}"]`)?.innerText.trim()
      const display = document.querySelector('button[aria-label="Display options"]')
      const notifications = document.querySelector('button[aria-label^="Notifications"]')
      const panel = document.getElementById(notifications?.getAttribute("aria-controls") ?? "")
      const rows = [...document.querySelectorAll("tbody tr")]
      const chartLabels = [...document.querySelectorAll("span")].filter(
        (el) => !el.childElementCount && !el.closest('[role="menu"]') &&
          el.checkVisibility({ visibilityProperty: true }),
      ).map((el) => el.textContent.trim())
      const query = new URLSearchParams(location.search)
      return {
        category: selected("Category"),
        search: document.querySelector('input[aria-label="Search SKUs"]')?.value,
        query: query.get("q"),
        rowsPerPage: selected("Rows per page"),
        period: selected("Period"),
        rows: rows.length,
        coffeeRows: rows.filter((row) => [...row.cells].some(
          (cell) => [...cell.querySelectorAll("span")].some((el) => el.textContent.trim() === "Coffee"),
        )).length,
        displayClosed: display?.getAttribute("aria-expanded") === "false",
        directToStoreVisible: chartLabels.includes("Direct to store"),
        vendorShipmentsVisible: chartLabels.includes("Vendor shipments"),
        notificationsOpen: notifications?.getAttribute("aria-expanded") === "true" &&
          !!panel?.matches('[role="dialog"]') && panel.checkVisibility({ visibilityProperty: true }),
      }
    })
    return {
      correct: state.category === "Coffee" && state.search === "Coffee" && state.query === "Coffee" &&
        state.rowsPerPage === "10" && state.period === "Last month" &&
        state.rows > 0 && state.coffeeRows === state.rows && state.displayClosed &&
        state.directToStoreVisible && !state.vendorShipmentsVisible && state.notificationsOpen,
      detail: JSON.stringify(state),
    }
  },
  golden: {
    steps: [
      // The Category select and the table's sort button both have this label.
      { ref: "c23", action: "setValue", args: ["Coffee"] },
      { ref: "Rows per page", action: "setValue", args: ["10"] },
      { ref: "Search SKUs", action: "setValue", args: ["Coffee"] },
      { ref: "Period", action: "setValue", args: ["Last month Closed"] },
      { ref: "Display options", action: "press", args: ["Vendor shipments"] },
      { ref: "Display options", action: "setOpen", args: [false] },
      { ref: "Notifications", action: "setOpen", args: [true] },
    ],
  },
  limits: [
    'Category setValue by label is ambiguous with the Category sort button, so the select needs its ref.',
    'Notifications setOpen(true) while Display options is open reports that Notifications is behind the menu.',
  ],
}
