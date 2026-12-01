import { AlertDialog } from "@base-ui/react/alert-dialog"
import { useState } from "react"
import { expect, test } from "vitest"
import { mount as mountBenchmark } from "../../benchmarks/agent/src/screens/react-base-ui"
import { find, frame, get, linked, mount, until } from "./dom"

const transitionSelector = "[data-starting-style], [data-ending-style]"
const closedPopupSelector = ":is([role=dialog], [role=alertdialog], [role=menu], [role=listbox])[data-closed]"

async function framePair() {
  await frame()
  await frame()
}

async function quiet() {
  const mutations = new Set<string>()
  const blockers = new Set<string>()
  function recordMutations(records: MutationRecord[]) {
    for (const record of records) {
      if (record.attributeName !== "style") mutations.add(record.attributeName ?? record.type)
    }
  }
  const observer = new MutationObserver(recordMutations)
  observer.observe(document, { childList: true, subtree: true, attributes: true })
  let clearPairs = 0
  let framePairs = 0
  try {
    while (framePairs < 60 && clearPairs < 2) {
      await framePair()
      framePairs++
      recordMutations(observer.takeRecords())
      const inTransition = document.querySelectorAll(transitionSelector)
      const visibleClosedPopups = Array.from(document.querySelectorAll(closedPopupSelector))
        .filter((popup) => popup.isConnected && popup.checkVisibility())
      if (mutations.size === 0 && inTransition.length === 0 && visibleClosedPopups.length === 0) {
        clearPairs++
      } else {
        clearPairs = 0
        for (const name of mutations) blockers.add(`mutation ${name}`)
        for (const element of inTransition) {
          if (element.hasAttribute("data-starting-style")) blockers.add("starting style")
          if (element.hasAttribute("data-ending-style")) blockers.add("ending style")
        }
        for (const popup of visibleClosedPopups) blockers.add(`visible closed ${popup.getAttribute("role")}`)
      }
      mutations.clear()
    }
  } finally {
    observer.disconnect()
  }
  const result = { framePairs, hitCap: clearPairs < 2 }
  console.log("quiet result", JSON.stringify({ ...result, blockers: [...blockers].sort() }))
  return result
}

function byText(root: ParentNode, selector: string, text: string) {
  return Array.from(root.querySelectorAll<HTMLElement>(selector))
    .find((element) => element.textContent?.trim() === text)
}

test("quiet alone settles the benchmark menu-to-alert handoff, removal and idle screen", async () => {
  const container = document.createElement("div")
  document.body.append(container)
  try {
    mountBenchmark(container)
    const tab = await until("Members tab", () => byText(container, '[role="tab"]', "Members"))
    tab.click()
    const trigger = await until("Tom's row menu trigger", () =>
      find(container, '[aria-haspopup="menu"][aria-label="Actions for Tom Becker"]'),
    )
    const row = trigger.closest("li")!
    expect(row.textContent).toContain("Tom Becker")
    trigger.click()
    const menu = await until("Tom's visible menu", () => {
      const popup = linked(trigger)
      return popup?.matches('[role="menu"]') && popup.checkVisibility() && popup
    })
    const removeItem = byText(menu, '[role="menuitem"]', "Remove")!
    expect(removeItem.checkVisibility()).toBe(true)
    removeItem.click()

    const handoff = await quiet()
    const alert = get(document, '[role="alertdialog"]')
    expect(alert.isConnected && alert.checkVisibility()).toBe(true)
    const labelIds = alert.getAttribute("aria-labelledby")!.trim().split(/\s+/)
    const labels = labelIds.map((id) => get(document, `#${CSS.escape(id)}`).textContent?.trim())
    expect(labels.join(" ")).toBe("Remove Tom Becker?")
    const confirm = byText(alert, "button", "Remove")!
    expect(confirm.checkVisibility()).toBe(true)
    expect(menu.isConnected).toBe(false)
    expect(document.querySelector('[role="menu"]')).toBeNull()
    expect(handoff.hitCap).toBe(false)

    confirm.click()
    const removal = await quiet()
    expect(alert.isConnected).toBe(false)
    expect(row.isConnected).toBe(false)
    const remaining = Array.from(document.querySelectorAll('[data-base-ui-inert], [aria-hidden="true"]'))
      .filter((element) => !element.closest("[data-base-ui-portal]"))
      .map((element) => (element.cloneNode(false) as Element).outerHTML)
    expect(remaining).toEqual([])
    expect(removal.hitCap).toBe(false)

    const idle = await quiet()
    expect(idle).toEqual({ framePairs: 2, hitCap: false })
    console.log("benchmark quiet frame pairs", { handoff, removal, idle })
  } finally {
    container.remove()
  }
})

test("quiet resolves before a timer-delayed AlertDialog appears", async () => {
  let timer: number | undefined
  function DelayedAlert() {
    const [open, setOpen] = useState(false)
    return <>
      <button onClick={() => { timer = window.setTimeout(() => setOpen(true), 150) }}>Schedule alert</button>
      <AlertDialog.Root open={open} onOpenChange={setOpen}>
        <AlertDialog.Portal>
          <AlertDialog.Popup>
            <AlertDialog.Title>Delayed alert</AlertDialog.Title>
            <AlertDialog.Close>Close</AlertDialog.Close>
          </AlertDialog.Popup>
        </AlertDialog.Portal>
      </AlertDialog.Root>
    </>
  }
  const root = mount(<DelayedAlert />)
  try {
    const started = performance.now()
    get(root, "button").click()
    expect(await quiet()).toEqual({ framePairs: 2, hitCap: false })
    const afterQuiet = performance.now() - started
    const selector = '[role="alertdialog"]'
    expect(find(document, selector)).toBeUndefined()

    const deadline = performance.now() + 500
    let popup: HTMLElement | undefined
    while (performance.now() < deadline) {
      await framePair()
      popup = find(document, selector)
      if (popup?.checkVisibility()) break
    }
    const appeared = performance.now() - started
    console.log(`delayed alert absent at ${afterQuiet.toFixed(1)} ms, visible at ${appeared.toFixed(1)} ms after click`)
    expect(popup?.checkVisibility()).toBe(true)
    expect(appeared).toBeGreaterThanOrEqual(150)
  } finally {
    window.clearTimeout(timer)
  }
})

test("quiet waits for a 300 ms AlertDialog popup and backdrop exit", async () => {
  const root = mount(<>
    <style>{`
      [data-probe-fade] { opacity: 1; transition: opacity 300ms linear; }
      [data-probe-fade][data-starting-style], [data-probe-fade][data-ending-style] { opacity: 0; }
    `}</style>
    <AlertDialog.Root>
      <AlertDialog.Trigger>Open animated alert</AlertDialog.Trigger>
      <AlertDialog.Portal>
        <AlertDialog.Backdrop data-probe-fade id="quiet-backdrop" />
        <AlertDialog.Popup data-probe-fade id="quiet-popup">
          <AlertDialog.Title>Animated alert</AlertDialog.Title>
          <AlertDialog.Close>Close</AlertDialog.Close>
        </AlertDialog.Popup>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  </>)
  const trigger = get(root, "button")
  trigger.click()
  const popup = await until("visible animated alert", () => {
    const candidate = find(document, "#quiet-popup")
    return candidate?.checkVisibility() && candidate
  })
  const backdrop = get(document, "#quiet-backdrop")
  await until("popup and backdrop entered", () => [popup, backdrop].every((element) =>
    !element.hasAttribute("data-starting-style") && getComputedStyle(element).opacity === "1",
  ))

  const transitions = new Set<string>()
  for (const element of [popup, backdrop]) {
    element.addEventListener("transitionrun", (event) => {
      if (event.propertyName === "opacity" && element.hasAttribute("data-ending-style")) transitions.add(element.id)
    })
  }
  const started = performance.now()
  get(popup, "button").click()
  const exit = await quiet()
  const elapsed = performance.now() - started
  expect(popup.isConnected).toBe(false)
  expect(backdrop.isConnected).toBe(false)
  expect(transitions).toEqual(new Set(["quiet-popup", "quiet-backdrop"]))
  expect(exit.hitCap).toBe(false)
  expect(elapsed).toBeGreaterThanOrEqual(300)
  console.log(`styled exit quiet after ${elapsed.toFixed(1)} ms`, exit)
})
