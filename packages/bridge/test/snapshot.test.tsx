import { expect, test, vi } from "vitest"
import { createAgent } from "../src"
import { benchmark } from "./fixtures/benchmark"
import { html } from "./fixtures/dom"

vi.mock("react-dom/client", { spy: true })



test("reads General on the benchmark screen in document order", async () => {
  await benchmark()
  expect(createAgent().snapshot()).toMatchObject([
    { ref: "c1", component: "tabs", label: "Settings", value: "General" },
    { ref: "c2", component: "input", label: "Project name", value: "Apollo" },
    { ref: "c3", component: "select", label: "Visibility", value: "Private", open: false },
    { ref: "c4", component: "button", label: "Save settings" },
    { component: "closed", closed: ["Members", "Notifications"] },
  ])
})

test("reads native controls and omits marked and hidden subtrees", () => {
  html(`
    <label>Notes<textarea>Text</textarea></label>
    <label>Subscribe<input type="checkbox" checked></label>
    <label>Code<input type="password" value="secret"></label>
    <div aria-hidden="true"><button>Hidden</button></div>
    <div data-agent-hidden><button>Private</button></div>`)
  expect(createAgent().snapshot()).toMatchObject([
    { component: "textarea", label: "Notes", value: "Text" },
    { component: "checkbox", label: "Subscribe", checked: true },
    { component: "input", label: "Code", value: "[redacted]" },
  ])
})
