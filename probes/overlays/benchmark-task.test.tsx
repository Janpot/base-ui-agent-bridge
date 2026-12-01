import { expect, test } from "vitest"
import { mount } from "../../benchmarks/agent/src/screens/react-base-ui"
import type { Settings } from "../../benchmarks/agent/src/settings"
import { click, frame, until } from "./dom"

function label(element: HTMLElement) {
  const ids = element.getAttribute("aria-labelledby")?.split(/\s+/) ?? []
  const referenced = ids.map((id) => document.getElementById(id)?.textContent?.trim())
  const explicit = element.getAttribute("aria-label")
  if (referenced.some(Boolean)) return referenced.filter(Boolean).join(" ")
  if (explicit) return explicit
  if (element instanceof HTMLInputElement && element.labels?.length) {
    return Array.from(element.labels, (item) => item.textContent?.trim()).join(" ")
  }
  return (element.closest("label") ?? element).textContent?.trim()
}

function byLabel(root: ParentNode, selector: string, name: string) {
  return Array.from(root.querySelectorAll<HTMLElement>(selector)).find(
    (element) => label(element) === name,
  )
}

function visibilityControl(root: ParentNode) {
  return Array.from(root.querySelectorAll<HTMLElement>('[role="combobox"]')).find(
    (element) => label(element)?.split(" ").includes("Visibility"),
  )
}

async function timed<T>(description: string, action: () => Promise<T>) {
  const start = performance.now()
  const result = await action()
  console.log(`benchmark ${description}: ${(performance.now() - start).toFixed(1)} ms`)
  return result
}

function controlledPopup(trigger: HTMLElement, role: string) {
  const id = trigger.getAttribute("aria-controls")
  const popup = id && document.getElementById(id)
  if (popup && popup.getAttribute("role") === role && !popup.closest("[hidden]")) return popup
}

async function openTab(root: HTMLElement, name: string) {
  const tab = await until(name, () => byLabel(root, '[role="tab"]', name))
  tab.click()
  return until(`${name} panel`, () =>
    tab.getAttribute("aria-selected") === "true" && controlledPopup(tab, "tabpanel"),
  )
}

async function openRowMenu(root: HTMLElement, name: string) {
  const trigger = await until(`Actions for ${name}`, () =>
    byLabel(root, '[aria-haspopup="menu"]', `Actions for ${name}`),
  )
  trigger.click()
  const popup = await until(`${name} menu`, () => {
    const candidate = controlledPopup(trigger, "menu")
    return candidate?.getAttribute("aria-labelledby") === trigger.id && candidate
  })
  return { trigger, popup }
}

async function openEmail(root: HTMLElement) {
  const notifications = await timed("Notifications panel", () => openTab(root, "Notifications"))
  const email = byLabel(notifications, "button[aria-expanded]", "Email")!
  return timed("Email panel", async () => {
    email.click()
    return until("Email panel", () => controlledPopup(email, "region"))
  })
}

test("completes the unchanged settings benchmark with DOM APIs alone", async () => {
  const page = window as Window & { __saved?: Settings[] }
  const container = document.createElement("div")
  document.body.append(container)
  Reflect.deleteProperty(page, "__saved")
  try {
    mount(container)

    const project = await until("Project name", () =>
      byLabel(container, "input", "Project name"),
    ) as HTMLInputElement
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set
    setValue!.call(project, "Atlas")
    project.dispatchEvent(new Event("input", { bubbles: true }))

    const visibility = await until("Visibility", () => visibilityControl(container))
    const listbox = await timed("visibility open", async () => {
      visibility.click()
      return until("visibility options", () => controlledPopup(visibility, "listbox"))
    })
    const internal = byLabel(listbox, '[role="option"]', "Internal")!
    internal.click()
    await until("Internal selected", () => visibility.textContent === "Internal")

    const members = await timed("Members panel", () => openTab(container, "Members"))
    const triggers = Array.from(members.querySelectorAll('[aria-haspopup="menu"]'))
    expect(triggers).toHaveLength(24)
    expect(new Set(triggers.map((trigger) => trigger.id)).size).toBe(24)
    expect(triggers.every((trigger) => !trigger.hasAttribute("aria-controls"))).toBe(true)
    expect(document.querySelector('[role="menu"]')).toBeNull()
    const priya = await timed("Priya menu open", () => openRowMenu(members, "Priya Shah"))
    byLabel(priya.popup, '[role="menuitem"]', "Make admin")!.click()
    await timed("Priya menu closed and role updated", () => until("Priya promoted", () =>
      !priya.popup.isConnected && priya.trigger.closest("li")?.textContent?.includes("Admin"),
    ))

    const tom = await timed("Tom menu open", () => openRowMenu(members, "Tom Becker"))
    expect(tom.popup.id).not.toBe(priya.popup.id)
    expect(tom.popup.getAttribute("data-rootownerid")).not.toBe(priya.popup.getAttribute("data-rootownerid"))
    byLabel(tom.popup, '[role="menuitem"]', "Remove")!.click()
    const alert = await timed("confirmation mounted and named", () =>
      until("confirmation for Tom", () => byLabel(document, '[role="alertdialog"]', "Remove Tom Becker?")),
    )
    expect(Array.from(document.querySelectorAll("[aria-controls]")).some(
      (element) => element.getAttribute("aria-controls") === alert.id,
    )).toBe(false)
    byLabel(alert, "button", "Remove")!.click()
    await timed("confirmation and row removed", () =>
      until("Tom removed", () => !alert.isConnected && !tom.trigger.isConnected),
    )

    const emailPanel = await openEmail(container)
    for (const [name, checked] of [["Deploy failures", true], ["Weekly digest", false]] as const) {
      const control = byLabel(emailPanel, '[role="switch"]', name)!
      expect(control.getAttribute("aria-checked")).toBe(String(!checked))
      control.click()
      await until(`${name} checked=${checked}`, () =>
        control.getAttribute("aria-checked") === String(checked),
      )
    }
    byLabel(container, "button", "Save settings")!.click()

    // Mirrors harness/task.mjs, including its JSON equality for the notification maps.
    const saved = page.__saved
    expect(saved).toHaveLength(1)
    const [settings] = saved!
    const roles = Object.fromEntries(settings.members.map((member) => [member.id, member.role]))
    expect(settings.name).toBe("Atlas")
    expect(settings.visibility).toBe("internal")
    expect(settings.members).toHaveLength(23)
    expect(roles["priya-shah"]).toBe("admin")
    expect(roles).not.toHaveProperty("tom-becker")
    for (const [id, role] of Object.entries(roles)) {
      expect(role).toBe(["ada-okafor", "priya-shah"].includes(id) ? "admin" : "member")
    }
    expect(JSON.stringify(settings.email)).toBe(JSON.stringify({
      "deploy-failures": true,
      "weekly-digest": false,
      mentions: true,
    }))
    expect(JSON.stringify(settings.slack)).toBe(JSON.stringify({
      "deploy-failures": true,
      "new-members": false,
    }))
  } finally {
    container.remove()
    Reflect.deleteProperty(page, "__saved")
  }
})

test("the benchmark needs a tab commit and a compatible Select activation event", async () => {
  const container = document.createElement("div")
  document.body.append(container)
  try {
    mount(container)
    const visibility = await until("Visibility control", () => visibilityControl(container))
    visibility.click()
    expect(controlledPopup(visibility, "listbox")).toBeUndefined()
    const listbox = await until("visibility popup", () => controlledPopup(visibility, "listbox"))
    const internal = byLabel(listbox, '[role="option"]', "Internal")!
    const mouseClick = new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 })
    internal.dispatchEvent(mouseClick)
    await frame()
    expect(visibility.textContent).toBe("Private")
    expect(listbox.isConnected).toBe(true)
    let activationEvent: Event | undefined
    internal.addEventListener("click", (event) => { activationEvent = event }, { once: true })
    internal.click()
    expect(activationEvent).toBeInstanceOf(PointerEvent)
    expect((activationEvent as PointerEvent).pointerType).toBe("")
    await until("Internal selected", () => visibility.textContent === "Internal")

    const tab = byLabel(container, '[role="tab"]', "Members")!
    expect(controlledPopup(tab, "tabpanel")).toBeUndefined()
    const tabEvent = click(tab)
    expect(tabEvent.isTrusted).toBe(false)
    expect(controlledPopup(tab, "tabpanel")).toBeUndefined()
    await until("Members panel committed", () => controlledPopup(tab, "tabpanel"))
  } finally {
    container.remove()
  }
})
