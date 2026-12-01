import { useState } from "react"
import { Accordion } from "@base-ui/react/accordion"
import { Collapsible } from "@base-ui/react/collapsible"
import { Tabs } from "@base-ui/react/tabs"
import { expect, test } from "vitest"
import { click, find, frame, get, linked, measure, mount, record, until } from "./dom"

test.each(["uncontrolled", "controlled"] as const)("Tabs links panels, restores selection and honors cancellation (%s)", async (mode) => {
  const audit = record<string | null>()
  function App() {
    const [value, setValue] = useState<string | null>("first")
    return <Tabs.Root
      {...(mode === "controlled" ? { value } : { defaultValue: "first" })}
      onValueChange={(next, details) => {
        audit.change(next, details)
        if (!details.isCanceled) setValue(next)
      }}
    >
      <Tabs.List aria-label="Sections">
        <Tabs.Tab value="first">First</Tabs.Tab>
        <Tabs.Tab value="second">Second</Tabs.Tab>
        <Tabs.Tab value="pinned">Pinned</Tabs.Tab>
      </Tabs.List>
      <Tabs.Panel value="first">First content</Tabs.Panel>
      <Tabs.Panel value="second">Second content</Tabs.Panel>
      <Tabs.Panel value="pinned" keepMounted>Pinned content</Tabs.Panel>
    </Tabs.Root>
  }

  const root = mount(<App />)
  const list = get(root, '[role="tablist"]')
  const [first, second, pinned] = Array.from(list.querySelectorAll<HTMLElement>('[role="tab"]'))
  const firstPanel = linked(first)!
  expect(firstPanel.getAttribute("role")).toBe("tabpanel")
  expect(firstPanel.getAttribute("aria-labelledby")).toBe(first.id)
  expect(firstPanel.inert).toBe(false)
  expect(first.getAttribute("aria-selected")).toBe("true")
  expect(second.getAttribute("aria-controls")).toBeNull()
  expect(second.hasAttribute("data-active")).toBe(false)
  expect(find(root, `[aria-labelledby="${second.id}"]`)).toBeUndefined()
  const pinnedPanel = linked(pinned)!
  expect(pinnedPanel.hidden).toBe(true)
  expect(pinnedPanel.inert).toBe(true)
  expect(pinnedPanel.getAttribute("aria-labelledby")).toBe(pinned.id)
  console.log("Tabs initial", root.innerHTML)

  audit.cancel = true
  const canceled = click(second)
  await frame()
  audit.expectLast("second", "none", canceled, true)
  expect(first.getAttribute("aria-selected")).toBe("true")
  expect(linked(second)).toBeNull()

  audit.cancel = false
  const start = performance.now()
  const selection = click(second)
  const secondPanel = await measure("Tabs selected panel linked", () => linked(second), start)
  audit.expectLast("second", "none", selection)
  expect(second.getAttribute("aria-selected")).toBe("true")
  expect(second.hasAttribute("data-active")).toBe(true)
  expect(secondPanel.getAttribute("aria-labelledby")).toBe(second.id)
  await measure("Tabs previous default panel detached", () => !firstPanel.isConnected, start)
  const restoration = click(first)
  await until("first tab and panel restored", () => first.getAttribute("aria-selected") === "true" && linked(first))
  await until("second panel detached", () => !secondPanel.isConnected)
  audit.expectLast("first", "none", restoration)
  expect(linked(first)).not.toBe(firstPanel)
  const count = audit.calls.length
  click(first)
  await frame()
  expect(audit.calls).toHaveLength(count)
})

function disclosurePanel(root: ParentNode) {
  return find(root, "[data-probe-panel]")
}

test.each(["default", "keepMounted", "hiddenUntilFound"] as const)("Accordion and Collapsible panel lifecycle (%s)", async (retention) => {
  const options = retention === "default" ? {} : { [retention]: true }
  const accordion = record<string[]>()
  const item = record<boolean>()
  const collapsible = record<boolean>()
  const root = mount(<>
    <Accordion.Root {...options} data-fixture="accordion" onValueChange={(...args) => accordion.change(...args)}>
      <Accordion.Item value="details" onOpenChange={(...args) => item.change(...args)}>
        <Accordion.Header><Accordion.Trigger>Accordion details</Accordion.Trigger></Accordion.Header>
        <Accordion.Panel data-probe-panel>Accordion panel</Accordion.Panel>
      </Accordion.Item>
    </Accordion.Root>
    <Collapsible.Root data-fixture="collapsible" onOpenChange={(...args) => collapsible.change(...args)}>
      <Collapsible.Trigger>Collapsible details</Collapsible.Trigger>
      <Collapsible.Panel {...options} data-probe-panel>Collapsible panel</Collapsible.Panel>
    </Collapsible.Root>
  </>)
  const accordionRoot = get(root, '[data-fixture="accordion"]')
  const accordionTrigger = get(accordionRoot, "h3 > button")
  const collapsibleRoot = get(root, '[data-fixture="collapsible"]')
  const collapsibleTrigger = get(collapsibleRoot, "button")
  expect(accordionTrigger.id).toBeTruthy()
  expect(accordionTrigger.getAttribute("data-index")).toBe("0")
  expect(collapsibleTrigger.id).toBe("")
  console.log(`Disclosure ${retention} initial`, root.innerHTML)

  for (const [family, trigger, scope] of [
    ["Accordion", accordionTrigger, accordionRoot], ["Collapsible", collapsibleTrigger, collapsibleRoot],
  ] as const) {
    const originallyMounted = disclosurePanel(scope)
    expect(trigger.getAttribute("aria-expanded")).toBe("false")
    expect(trigger.getAttribute("aria-controls")).toBeNull()
    if (retention === "default") {
      expect(originallyMounted).toBeUndefined()
    } else {
      expect(originallyMounted?.getAttribute("hidden")).toBe(retention === "hiddenUntilFound" ? "until-found" : "")
    }

    const start = performance.now()
    const opening = click(trigger)
    const panel = await measure(`${family} panel linked`, () => linked(trigger), start)
    expect(panel.getAttribute("hidden")).toBeNull()
    expect(trigger.getAttribute("aria-expanded")).toBe("true")
    expect(trigger.hasAttribute("data-panel-open")).toBe(true)
    if (family === "Accordion") {
      expect(panel.getAttribute("role")).toBe("region")
      expect(panel.getAttribute("aria-labelledby")).toBe(trigger.id)
      accordion.expectLast(["details"], "trigger-press", opening)
      item.expectLast(true, "trigger-press", opening)
      expect(item.calls.at(-1)?.details).toBe(accordion.calls.at(-1)?.details)
    } else {
      expect(panel.getAttribute("role")).toBeNull()
      expect(panel.getAttribute("aria-labelledby")).toBeNull()
      collapsible.expectLast(true, "trigger-press", opening)
    }
    const closingStart = performance.now()
    const closing = click(trigger)
    await measure(`${family} panel settled closed`, () =>
      trigger.getAttribute("aria-expanded") === "false" &&
      (retention === "default" ? !panel.isConnected : panel.hasAttribute("hidden")), closingStart)
    expect(trigger.getAttribute("aria-controls")).toBeNull()
    if (originallyMounted) {
      expect(panel).toBe(originallyMounted)
      expect(panel.getAttribute("hidden")).toBe(retention === "hiddenUntilFound" ? "until-found" : "")
    }
    if (family === "Accordion") {
      accordion.expectLast([], "trigger-press", closing)
      item.expectLast(false, "trigger-press", closing)
    } else {
      collapsible.expectLast(false, "trigger-press", closing)
    }
  }
})

test("a dispatched beforematch requests the same disclosure state as browser reveal", async () => {
  const audit = record<boolean>()
  const root = mount(<Collapsible.Root onOpenChange={(...args) => audit.change(...args)}>
    <Collapsible.Trigger>Details</Collapsible.Trigger>
    <Collapsible.Panel hiddenUntilFound data-probe-panel>Search target</Collapsible.Panel>
  </Collapsible.Root>)
  const trigger = get(root, "button")
  const panel = get(root, "[data-probe-panel]")
  expect(panel.getAttribute("hidden")).toBe("until-found")
  audit.cancel = true
  const blocked = new Event("beforematch", { bubbles: true })
  panel.dispatchEvent(blocked)
  await frame()
  audit.expectLast(true, "none", blocked, true)
  expect(trigger.getAttribute("aria-expanded")).toBe("false")

  audit.cancel = false
  const reveal = new Event("beforematch", { bubbles: true })
  panel.dispatchEvent(reveal)
  await until("panel revealed", () => linked(trigger) === panel && !panel.hasAttribute("hidden"))
  audit.expectLast(true, "none", reveal)
})

test("controlled disclosures respect cancellation and can restore previous open items", async () => {
  const accordion = record<string[]>()
  const collapsible = record<boolean>()
  function App() {
    const [value, setValue] = useState(["a"])
    const [open, setOpen] = useState(false)
    return <>
      <Accordion.Root value={value} onValueChange={(next, details) => {
        accordion.change(next, details)
        if (!details.isCanceled) setValue(next)
      }}>
        <Accordion.Item value="a"><Accordion.Header><Accordion.Trigger id="section-a">A</Accordion.Trigger></Accordion.Header><Accordion.Panel>A content</Accordion.Panel></Accordion.Item>
        <Accordion.Item value="b"><Accordion.Header><Accordion.Trigger id="section-b">B</Accordion.Trigger></Accordion.Header><Accordion.Panel>B content</Accordion.Panel></Accordion.Item>
      </Accordion.Root>
      <Collapsible.Root open={open} onOpenChange={(next, details) => {
        collapsible.change(next, details)
        if (!details.isCanceled) setOpen(next)
      }}>
        <Collapsible.Trigger id="disclosure">Details</Collapsible.Trigger><Collapsible.Panel>Content</Collapsible.Panel>
      </Collapsible.Root>
    </>
  }

  const root = mount(<App />)
  const a = get(root, "#section-a")
  const b = get(root, "#section-b")
  const disclosure = get(root, "#disclosure")
  expect(linked(a)?.getAttribute("aria-labelledby")).toBe(a.id)
  accordion.cancel = true
  collapsible.cancel = true
  const cancelB = click(b)
  const cancelDisclosure = click(disclosure)
  await frame()
  accordion.expectLast(["b"], "trigger-press", cancelB, true)
  collapsible.expectLast(true, "trigger-press", cancelDisclosure, true)
  expect(linked(b)).toBeNull()
  expect(linked(disclosure)).toBeNull()

  accordion.cancel = false
  collapsible.cancel = false
  click(b)
  click(disclosure)
  await until("B and collapsible opened", () => linked(b) && linked(disclosure))
  expect(a.getAttribute("aria-expanded")).toBe("false")
  click(a)
  click(disclosure)
  await until("A reopened and other disclosures closed", () =>
    linked(a) && b.getAttribute("aria-expanded") === "false" && disclosure.getAttribute("aria-expanded") === "false",
  )
})
