import { afterEach, expect, test, vi } from "vitest"
import { forwardRef, useEffect, useState } from "react"
import type { ComponentProps } from "react"
import golden from "../../../docs/research/golden-act-call.json"
import type { Settings } from "../../../benchmarks/agent/src/settings"
import { createAgent, currentAgentStep } from "../src"
import { benchmark } from "./fixtures/benchmark"
import { isCorrect } from "./fixtures/correct"

vi.mock("react-dom/client", { spy: true })

const variant = vi.hoisted(() => ({
  delayed: false,
  delayedItemClicks: 0,
  delayedCloseMounts: 0,
  timers: new Set<ReturnType<typeof setTimeout>>(),
}))

vi.mock(import("@base-ui/react/menu"), async original => {
  const { Menu } = await original()
  const Item = forwardRef<HTMLElement, ComponentProps<typeof Menu.Item>>(function Item(props, ref) {
    if (!variant.delayed || props.children !== "Remove") return <Menu.Item {...props} ref={ref} />
    return <Menu.Item {...props} ref={ref} onClick={event => {
      const timer = setTimeout(() => {
        variant.timers.delete(timer)
        variant.delayedItemClicks++
        props.onClick?.(event)
      }, 150)
      variant.timers.add(timer)
    }} />
  })
  return { Menu: { ...Menu, Item } }
})

vi.mock(import("@base-ui/react/alert-dialog"), async original => {
  const { AlertDialog } = await original()
  function DelayedClose(props: ComponentProps<typeof AlertDialog.Close>) {
    const [ready, setReady] = useState(false)
    useEffect(() => {
      if (ready) {
        variant.delayedCloseMounts++
        return
      }
      const timer = setTimeout(() => setReady(true), 100)
      return () => clearTimeout(timer)
    }, [ready])
    return ready ? <AlertDialog.Close {...props} /> : null
  }
  const Close = forwardRef<HTMLButtonElement, ComponentProps<typeof AlertDialog.Close>>(function Close(props, ref) {
    return variant.delayed && props.children === "Remove" ? <DelayedClose {...props} ref={ref} /> : <AlertDialog.Close {...props} ref={ref} />
  })
  return { AlertDialog: { ...AlertDialog, Close } }
})

afterEach(() => {
  variant.delayed = false
  variant.delayedItemClicks = 0
  variant.delayedCloseMounts = 0
  for (const timer of variant.timers) clearTimeout(timer)
  variant.timers.clear()
})

const page = window as Window & { __saved?: Settings[] }

test("runs the unchanged golden call on the benchmark screen", { timeout: 15_000 }, async () => {
  page.__saved = []
  const screen = await benchmark()
  const agent = createAgent()
  const labelsByRef = new Map<string, string>()
  const recordLabel = () => {
    const step = currentAgentStep()
    if (step?.label) labelsByRef.set(step.ref, step.label)
  }
  const priyaRows: (string | undefined)[] = []
  const tabs: string[] = []
  for (const tab of screen.querySelectorAll('[role=tab]')) tab.addEventListener("click", () => tabs.push(tab.textContent!))
  screen.addEventListener("click", event => {
    const target = event.target as HTMLElement
    if (target.closest('[aria-label="Actions for Priya Shah"]') &&
      currentAgentStep()?.action === "press") priyaRows.push(agent.snapshot().find(entry => entry.label === "Actions for Priya Shah")?.row)
  })
  document.addEventListener("click", recordLabel, true)
  document.addEventListener("input", recordLabel, true)
  document.addEventListener("change", recordLabel, true)
  const result = await agent.act(golden.input).finally(() => {
    document.removeEventListener("click", recordLabel, true)
    document.removeEventListener("input", recordLabel, true)
    document.removeEventListener("change", recordLabel, true)
  })
  expect(result.error).toBeUndefined()
  expect(result.ok).toBe(true)
  expect(page.__saved).toHaveLength(1)
  expect(isCorrect(page.__saved!)).toBe(true)
  expect(priyaRows).toEqual(["Priya Shah Member"])
  expect(tabs).toEqual(["Members", "General", "Notifications", "General", "Members",
    "General", "Members", "Notifications", "Members", "Notifications"])
  expect(result.steps.map(step => ({ ...step, ref: labelsByRef.get(step.ref) }))).toEqual([
    { step: 0, ref: "Project name", changes: [{ component: "input", label: "Project name", key: "value", value: "Atlas" }] },
    { step: 1, ref: "Visibility", changes: [{ component: "select", label: "Visibility", key: "value", value: "Internal" }] },
    {
      step: 2, ref: "Actions for Priya Shah",
      result: expect.stringMatching(/^Pressed "Make admin", after opening c\d+\. c\d+ is closed now\.$/),
      changes: [
        { component: "tabs", label: "Settings", key: "value", value: "Members" },
        { component: "menu", label: "Actions for Priya Shah", key: "row", value: "Priya Shah Admin" },
      ],
      gone: ["c2 Project name", "c3 Visibility"],
    },
    { step: 3, ref: "Actions for Tom Becker", result: expect.stringMatching(/^Pressed "Remove", after opening c\d+\. c\d+ is closed now\.$/) },
    {
      step: 4, ref: "Remove Tom Becker?",
      result: expect.stringMatching(/^Pressed "Remove"\. c\d+ is closed now\.$/),
      changes: [{ component: "alert-dialog", label: "Remove Tom Becker?", key: "open", value: false }],
      gone: [expect.stringMatching(/^c\d+ Actions for Tom Becker, Tom Becker Member$/), expect.stringMatching(/^c\d+ Remove Tom Becker\?$/)],
    },
    {
      step: 5, ref: "Deploy failures",
      changes: [
        { component: "tabs", label: "Settings", key: "value", value: "Notifications" },
        { component: "accordion", key: "value", value: ["Email"] },
        { component: "switch", label: "Deploy failures", key: "checked", value: true },
      ],
      gone: ["c5", "c6", "c7", "c8", "c9", "c10", "c11", "c12", "c13", "c14", "and 13 more"],
    },
    { step: 6, ref: "Weekly digest", changes: [{ component: "switch", label: "Weekly digest", key: "checked", value: false }] },
    { step: 7, ref: "Save settings", result: 'Pressed "Save settings".' },
  ])
  expect(result.appeared).toMatchObject([
    { component: "accordion", value: ["Email"], actions: ["open", "close", "toggle"],
      items: [{ value: "Email", label: "Email" }, { value: "Slack", label: "Slack" }] },
    { component: "switch", label: "Deploy failures", checked: true, actions: ["setChecked"] },
    { component: "switch", label: "Weekly digest", checked: false, actions: ["setChecked"] },
    { component: "switch", label: "Mentions", checked: true, actions: ["setChecked"] },
  ])
  expect(result.open).toBeUndefined()
  expect(Object.fromEntries(Object.entries(result.values).map(([key, value]) => [key.replace(/^c\d+ /, ""), value]))).toEqual({
    Settings: "Notifications", accordion: ["Email"], "Deploy failures": true, "Weekly digest": false,
    Mentions: true, "Project name": "Atlas", Visibility: "Internal",
  })
})

test("waits for the menu to position after looking behind a closed tab", async () => {
  const banner = document.createElement("div")
  banner.className = "banner"
  banner.setAttribute("aria-hidden", "true")
  banner.textContent = "Benchmark arm"
  document.body.prepend(banner)
  try {
    await benchmark()
    const agent = createAgent()
    expect(await agent.act({ steps: [
      { ref: "Priya Shah", action: "press", args: ["Admin"] },
    ] })).toMatchObject({
      ok: true,
      steps: [{ changes: expect.arrayContaining([
        { component: "menu", label: "Actions for Priya Shah", key: "row", value: "Priya Shah Admin" },
      ]) }],
    })
  } finally {
    banner.remove()
  }
})

test("survives a late alert, a later confirmation button and a styled exit", { timeout: 15_000 }, async () => {
  page.__saved = []
  variant.delayed = true
  const screen = await benchmark()
  const style = document.createElement("style")
  style.textContent = `
    .dialog, .backdrop { opacity: 1; transition: opacity 300ms }
    .dialog[data-ending-style], .backdrop[data-ending-style] { opacity: 0 }
  `
  screen.prepend(style)
  const agent = createAgent()
  let requestedRemoval = false
  let removed = false
  let premature = 0
  let exiting = 0
  const observer = new MutationObserver(() => {
    if (document.querySelector(".dialog[data-ending-style]") && document.querySelector(".backdrop[data-ending-style]")) exiting++
  })
  observer.observe(document, { subtree: true, attributes: true })
  const record = (event: Event) => {
    const target = event.target as HTMLElement
    if (target.matches("[role=menuitem]") && target.textContent === "Remove") requestedRemoval = true
    if (target.closest("[role=alertdialog]") && target.textContent === "Remove") removed = true
    if (target.closest("[role=tab]") && requestedRemoval &&
      (!removed || document.querySelector("[role=alertdialog]"))) premature++
  }
  document.addEventListener("click", record, true)
  try {
    const result = await agent.act(golden.input)
    expect(result.error).toBeUndefined()
    expect(result.ok).toBe(true)
    expect(page.__saved).toHaveLength(1)
    expect(isCorrect(page.__saved!)).toBe(true)
    expect(variant.delayedItemClicks).toBeGreaterThan(0)
    expect(variant.delayedCloseMounts).toBeGreaterThan(0)
    expect(exiting).toBeGreaterThan(0)
    expect(premature).toBe(0)
    expect(result.steps.flatMap(step => step.gone ?? []).filter(entry => entry.endsWith("Remove Tom Becker?"))).toHaveLength(1)
    expect(document.querySelector("[role=alertdialog]")).toBeNull()
  } finally {
    observer.disconnect()
    document.removeEventListener("click", record, true)
  }
})
