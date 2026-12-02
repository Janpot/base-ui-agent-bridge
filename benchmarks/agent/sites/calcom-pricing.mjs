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
      // Both billing switches are named Yearly and share state. Grouping the header navigation moved this one from c17.
      { ref: "c13", action: "setChecked", args: [false] },
      // Teams also matches the Unlimited sub-teams popover triggers. Grouping the header navigation moved this ref from c75.
      { ref: "c71", action: "setOpen", args: [false] },
      { ref: "Advanced features", action: "setOpen", args: [false] },
      // Both the plan card and comparison row have this trigger. Grouping the header navigation moved the card ref from c19.
      { ref: "c15", action: "setOpen", args: [true] },
    ],
  },
  limits: [
    'Calling setOpen(false) by the label "Teams" fails with an ambiguity error because the bridge also matches both "Unlimited sub-teams" triggers. Targeting the Teams ref succeeds.',
  ],
}
