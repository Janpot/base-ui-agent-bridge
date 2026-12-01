import { afterEach, expect, test } from "vitest"
import "../../../benchmarks/agent/src/styles.css"
import { mount } from "../../../benchmarks/agent/src/screens/react-base-ui"
import { createAgent } from "../src"
import { until } from "../src/dom"

let container: HTMLDivElement
afterEach(() => container?.remove())

test("queries closed benchmark sections in walk order and restores General refs", async () => {
  container = document.createElement("div")
  document.body.append(container)
  mount(container)
  await until(() => !!container.querySelector("input"))
  const agent = createAgent()
  const original = agent.snapshot()
  const result = await agent.query({ closed: true })
  expect(result).toMatchObject([
    ...original.slice(0, 4),
    { component: "menu", label: "Actions for Ada Okafor", section: "Members", offPage: true, actions: [] },
    { component: "menu", label: "Actions for Ben Carter", section: "Members", offPage: true, actions: [] },
    { component: "menu", label: "Actions for Chloé Martin", section: "Members", offPage: true, actions: [] },
    { component: "accordion", section: "Notifications", offPage: true, actions: [] },
    { component: "switch", label: "Deploy failures", checked: false, section: "Notifications > Email", offPage: true },
    { component: "switch", label: "Weekly digest", checked: true, section: "Notifications > Email", offPage: true },
    { component: "switch", label: "Mentions", section: "Notifications > Email", offPage: true },
    { component: "switch", label: "Deploy failures", checked: true, section: "Notifications > Slack", offPage: true },
    { component: "switch", label: "New members", section: "Notifications > Slack", offPage: true },
    { ref: "more", component: "more", more: 21, use: "query", actions: [] },
  ])
  expect(agent.snapshot()).toEqual(original)
})

test("leaves a unique scoped route open", async () => {
  container = document.createElement("div")
  document.body.append(container)
  mount(container)
  await until(() => !!container.querySelector("input"))
  const agent = createAgent()
  expect(await agent.act({ steps: [
    { ref: "Email notifications > Deploy failures", action: "setChecked", args: [true] },
  ] })).toMatchObject({ ok: true, steps: [{ changes: expect.arrayContaining([
    { component: "switch", label: "Deploy failures", key: "checked", value: true },
  ]) }] })
  expect(agent.snapshot()).toEqual(expect.arrayContaining([
    expect.objectContaining({ component: "tabs", value: "Notifications" }),
    expect.objectContaining({ component: "accordion", value: ["Email"] }),
  ]))
})
