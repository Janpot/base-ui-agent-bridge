const roundRobin = "Round-robin scheduling"

export default {
  id: "calcom-pricing",
  name: "Cal.com pricing",
  url: "https://cal.com/pricing",
  task: "Show monthly prices, collapse Teams and Advanced features in the feature breakdown, and leave the explanation for round-robin scheduling on the Teams plan card open.",
  async check(page) {
    const attr = (locator, name) => locator.evaluateAll((elements, name) =>
      elements.map(element => element.getAttribute(name)), name)
    const button = name => page.getByRole("button", { name, exact: true })
    const [yearly, teams, advanced, roundRobinOpen, explanation] = await Promise.all([
      attr(page.getByRole("switch", { name: "Yearly", exact: true }), "aria-checked"),
      attr(button("Teams"), "aria-expanded"),
      attr(button("Advanced features"), "aria-expanded"),
      attr(page.locator("main li").getByRole("button", { name: roundRobin, exact: true }), "aria-expanded"),
      page.locator('[role="dialog"][data-slot="popover-popup"]:visible')
        .filter({ hasText: /Assign meetings[\s\S]*load balancing/i }).count(),
    ])
    return {
      correct: yearly.length === 2 && yearly.every(value => value === "false") &&
        teams.length === 1 && teams[0] === "false" &&
        advanced.length === 1 && advanced[0] === "false" &&
        roundRobinOpen.length === 1 && roundRobinOpen[0] === "true" && explanation === 1,
      detail: JSON.stringify({ yearly, teams, advanced, roundRobinOpen, explanation }),
    }
  },
  golden: {
    steps: [
      // Both billing switches are named Yearly and share state.
      { ref: "c17", action: "setChecked", args: [false] },
      // The bridge also matches Teams against the Unlimited sub-teams popover triggers.
      { ref: "c75", action: "setOpen", args: [false] },
      { ref: "Advanced features", action: "setOpen", args: [false] },
      // The plan card and comparison row both have a Round-robin scheduling trigger.
      { ref: "c19", action: "setOpen", args: [true] },
    ],
  },
  limits: [
    'Calling setOpen(false) by the label "Teams" fails with an ambiguity error because the bridge also matches both "Unlimited sub-teams" triggers. Targeting the Teams ref succeeds.',
    'In a grouped act after collapsing Teams, setOpen(true) on Integrations reported "it is still false" even though the comparison panel opened in the DOM.',
  ],
}
