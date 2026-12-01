import { AlertDialog } from "@base-ui/react/alert-dialog"
import { expect, test } from "vitest"
import "../../benchmarks/agent/src/styles.css"
import { mount } from "../../benchmarks/agent/src/screens/react-base-ui"
import { mount as mountReact, until } from "./dom"

// Whether a pointer at the centre of `target` would land on it: the check a
// script can make before it clicks, since el.click() ignores what covers el.
function reachable(target: HTMLElement) {
  target.scrollIntoView({ block: "center", inline: "center", behavior: "instant" })
  const box = target.getBoundingClientRect()
  if (!box.width || !box.height) {
    return false
  }
  const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)
  if (!hit) {
    return false
  }
  const label = hit.closest("label")
  return hit === target || target.contains(hit) || (label !== null && label.contains(target))
}

function named(root: ParentNode, selector: string, text: string) {
  const found = Array.from(root.querySelectorAll<HTMLElement>(selector)).find(
    (el) => (el.getAttribute("aria-label") ?? el.textContent ?? "").trim() === text
  )
  if (!found) {
    throw new Error(`No ${selector} named ${text}`)
  }
  return found
}

function popupOf(trigger: HTMLElement) {
  const id = trigger.getAttribute("aria-controls")
  return id ? document.getElementById(id) : null
}

// The screen renders after mount returns, so wait for the tab before using it.
function tab(page: HTMLElement, text: string) {
  return until(`${text} tab`, () =>
    Array.from(page.querySelectorAll<HTMLElement>('[role="tab"]')).find(
      (el) => el.textContent === text
    )
  )
}

function screen() {
  const container = document.createElement("div")
  document.body.append(container)
  mount(container)
  return container
}

test("an idle page: every control the benchmark uses is reachable", async () => {
  const page = screen()
  try {
    const name = (await until("Project name", () =>
      page.querySelector<HTMLElement>("input")
    )) as HTMLElement
    expect(reachable(name)).toBe(true)
    expect(reachable(named(page, '[role="combobox"]', "Private"))).toBe(true)
    expect(reachable(named(page, "button", "Save settings"))).toBe(true)
    expect(reachable(named(page, '[role="tab"]', "Members"))).toBe(true)
  } finally {
    page.remove()
  }
})

test("an open Select covers the page but not its options or its trigger", async () => {
  const page = screen()
  try {
    const trigger = await until("Visibility", () =>
      page.querySelector<HTMLElement>('[role="combobox"]')
    )
    const save = named(page, "button", "Save settings")
    trigger.click()
    const listbox = await until("listbox", () => popupOf(trigger))
    await until("positioned", () => !listbox.closest("[data-starting-style]"))
    expect(reachable(named(listbox, '[role="option"]', "Internal"))).toBe(true)
    expect(reachable(save)).toBe(false)
    expect(reachable(named(page, '[role="tab"]', "Members"))).toBe(false)
    console.log("select trigger reachable while open:", reachable(trigger))
    named(listbox, '[role="option"]', "Internal").click()
    await until("closed", () => !listbox.isConnected)
    await until("save reachable again", () => reachable(save))
  } finally {
    page.remove()
  }
})

test("an off-screen member row becomes reachable by scrolling, and an open row menu covers the other rows", async () => {
  const page = screen()
  try {
    ;(await tab(page, "Members")).click()
    const last = await until("last row", () =>
      page.querySelector<HTMLElement>('[aria-label="Actions for Yusuf Demir"]')
    )
    const first = named(page, "button", "Actions for Ada Okafor")
    const box = last.getBoundingClientRect()
    console.log("last row top before scroll:", Math.round(box.top), "viewport:", window.innerHeight)
    expect(reachable(last)).toBe(true)
    expect(reachable(first)).toBe(true)

    const priya = named(page, "button", "Actions for Priya Shah")
    expect(reachable(priya)).toBe(true)
    priya.click()
    const menu = await until("menu", () => popupOf(priya))
    await until("positioned", () => !menu.closest("[data-starting-style]"))
    expect(reachable(named(menu, '[role="menuitem"]', "Make admin"))).toBe(true)
    expect(reachable(named(page, "button", "Actions for Tom Becker"))).toBe(false)
    expect(reachable(named(page, "button", "Save settings"))).toBe(false)
    console.log("menu trigger reachable while open:", reachable(priya))
    // The screen's React root outlives the container, so close the menu or its backdrop stays.
    priya.click()
    await until("menu closed", () => !menu.isConnected)
  } finally {
    page.remove()
  }
})

test("the confirmation dialog covers the page; its own buttons stay reachable", async () => {
  const page = screen()
  try {
    ;(await tab(page, "Members")).click()
    const tom = await until("Tom", () =>
      page.querySelector<HTMLElement>('[aria-label="Actions for Tom Becker"]')
    )
    reachable(tom)
    tom.click()
    const menu = await until("menu", () => popupOf(tom))
    named(menu, '[role="menuitem"]', "Remove").click()
    const alert = await until("alert", () =>
      document.querySelector<HTMLElement>('[role="alertdialog"]')
    )
    await until("alert settled", () => !alert.closest("[data-starting-style]") && !menu.isConnected)
    expect(reachable(named(alert, "button", "Remove"))).toBe(true)
    expect(reachable(named(alert, "button", "Cancel"))).toBe(true)
    expect(reachable(named(page, "button", "Save settings"))).toBe(false)
    expect(reachable(named(page, '[role="tab"]', "General"))).toBe(false)
    named(alert, "button", "Cancel").click()
    await until("alert gone", () => !alert.isConnected)
    await until("save reachable again", () => reachable(named(page, "button", "Save settings")))
  } finally {
    page.remove()
  }
})

test("switches behind a label, and a dialog trigger in a live region under its own modal", async () => {
  const page = screen()
  try {
    ;(await tab(page, "Notifications")).click()
    const email = await until("Email", () =>
      Array.from(page.querySelectorAll<HTMLElement>("button[aria-expanded]")).find(
        (el) => el.textContent === "Email"
      )
    )
    email.click()
    const panel = await until("panel", () => popupOf(email))
    const control = panel.querySelector<HTMLElement>('[role="switch"]')!
    expect(reachable(control)).toBe(true)
  } finally {
    page.remove()
  }

  // The reviewer's case: a trigger exempt from aria-hidden is still under the backdrop.
  const view = mountReact(
    <div aria-live="polite">
      <AlertDialog.Root>
        <AlertDialog.Trigger>Delete</AlertDialog.Trigger>
        <AlertDialog.Portal>
          <AlertDialog.Backdrop className="backdrop" />
          <AlertDialog.Popup className="dialog">
            <AlertDialog.Title>Delete it?</AlertDialog.Title>
            <AlertDialog.Close>Cancel</AlertDialog.Close>
          </AlertDialog.Popup>
        </AlertDialog.Portal>
      </AlertDialog.Root>
    </div>
  )
  const trigger = named(view, "button", "Delete")
  expect(reachable(trigger)).toBe(true)
  trigger.click()
  const popup = await until("popup", () => popupOf(trigger))
  await until("settled", () => !popup.closest("[data-starting-style]"))
  console.log(
    "live-region trigger while its modal is open: aria-hidden ancestor =",
    trigger.closest('[aria-hidden="true"]') !== null,
    "reachable =",
    reachable(trigger)
  )
  expect(reachable(trigger)).toBe(false)
  expect(reachable(named(popup, "button", "Cancel"))).toBe(true)
})
