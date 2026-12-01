import { afterEach, expect, test } from "vitest"
import "../../../benchmarks/agent/src/styles.css"
import { mount } from "../../../benchmarks/agent/src/screens/react-base-ui"
import { createAgent } from "../src"
import { until } from "../src/dom"

let container: HTMLDivElement
afterEach(() => container?.remove())

test("reads General on the benchmark screen in document order", async () => {
  container = document.createElement("div")
  document.body.append(container)
  mount(container)
  await until(() => !!container.querySelector("input"))
  expect(createAgent().snapshot()).toMatchObject([
    { ref: "c1", component: "tabs", label: "Settings", value: "General" },
    { ref: "c2", component: "input", label: "Project name", value: "Apollo" },
    { ref: "c3", component: "select", label: "Visibility", value: "Private", open: false },
    { ref: "c4", component: "button", label: "Save settings" },
    { component: "closed", closed: ["Members", "Notifications"] },
  ])
})

test("reads native controls and omits marked and hidden subtrees", () => {
  container = document.createElement("div")
  document.body.append(container)
  container.innerHTML = `
    <label>Notes<textarea>Text</textarea></label>
    <label>Subscribe<input type="checkbox" checked></label>
    <label>Code<input type="password" value="secret"></label>
    <div aria-hidden="true"><button>Hidden</button></div>
    <div data-agent-hidden><button>Private</button></div>`
  expect(createAgent().snapshot()).toMatchObject([
    { component: "textarea", label: "Notes", value: "Text" },
    { component: "checkbox", label: "Subscribe", checked: true },
    { component: "input", label: "Code", value: "[redacted]" },
  ])
})
