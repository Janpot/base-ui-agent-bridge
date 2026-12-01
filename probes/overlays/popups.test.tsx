import { useState } from "react"
import { AlertDialog } from "@base-ui/react/alert-dialog"
import { Dialog } from "@base-ui/react/dialog"
import { Popover } from "@base-ui/react/popover"
import { expect, test, vi } from "vitest"
import { click, find, frame, get, key, linked, measure, mount, record, until } from "./dom"

const dialogs = [
  { name: "Dialog", role: "dialog", parts: Dialog, mode: "uncontrolled" },
  { name: "Dialog", role: "dialog", parts: Dialog, mode: "controlled" },
  { name: "AlertDialog", role: "alertdialog", parts: AlertDialog, mode: "uncontrolled" },
  { name: "AlertDialog", role: "alertdialog", parts: AlertDialog, mode: "controlled" },
] as const

test.each(dialogs)("$name is linked, modal, cancellable and dismissible ($mode)", async ({ name, parts: Parts, role, mode }) => {
  const change = record<boolean>()
  const inside = vi.fn()
  const outside = vi.fn()
  function App() {
    const [open, setOpen] = useState(false)
    return <>
      <button id="outside" style={{ position: "fixed", left: 20, top: 100 }} onClick={outside}>Outside</button>
      <Parts.Root {...(mode === "controlled" ? { open } : { defaultOpen: false })}
        onOpenChange={(next, details) => {
          change.change(next, details)
          if (!details.isCanceled) setOpen(next)
        }}
      >
        <Parts.Trigger id="open-dialog">Open {name}</Parts.Trigger>
        <Parts.Portal>
          <Parts.Backdrop />
          <Parts.Popup style={{ position: "fixed", left: 160, top: 30 }}>
            <Parts.Title>{name} title</Parts.Title>
            <Parts.Description>{name} description</Parts.Description>
            <Parts.Close id="close-dialog" onClick={(event) => inside(event.nativeEvent)}>Close</Parts.Close>
          </Parts.Popup>
        </Parts.Portal>
      </Parts.Root>
    </>
  }

  const root = mount(<App />)
  const trigger = get(root, "#open-dialog")
  const background = get(root, "#outside")
  const popupSelector = `[role="${role}"]`
  expect(trigger.getAttribute("aria-haspopup")).toBe("dialog")
  expect(trigger.hasAttribute("data-base-ui-click-trigger")).toBe(true)
  expect(trigger.getAttribute("aria-expanded")).toBe("false")
  expect(linked(trigger)).toBeNull()
  expect(find(document, popupSelector)).toBeUndefined()
  const overflow = () => [document.documentElement, document.body].map((element) => getComputedStyle(element).overflowY)
  const originalOverflow = overflow()
  trigger.focus()

  change.cancel = true
  const canceledOpen = click(trigger)
  await frame()
  change.expectLast(true, "trigger-press", canceledOpen, true)
  expect(find(document, popupSelector)).toBeUndefined()

  change.cancel = false
  const start = performance.now()
  const opening = click(trigger)
  const popup = await measure(`${name} linked and named`, () => {
    const candidate = linked(trigger)
    return candidate?.matches(popupSelector) && !!candidate.getAttribute("aria-describedby") && candidate
  }, start)
  change.expectLast(true, "trigger-press", opening)
  expect(change.calls.at(-1)?.details.trigger).toBe(trigger)
  expect(root.contains(popup)).toBe(false)
  expect(popup.closest("[data-base-ui-portal]")).toBeTruthy()
  expect(popup.hasAttribute("data-open")).toBe(true)
  expect(popup.getAttribute("aria-modal")).toBeNull()
  expect(document.getElementById(popup.getAttribute("aria-labelledby")!)?.textContent).toBe(`${name} title`)
  expect(document.getElementById(popup.getAttribute("aria-describedby")!)?.textContent).toBe(`${name} description`)
  const close = get(popup, "#close-dialog")
  await measure(`${name} active modal`, () => popup.contains(document.activeElement) &&
    background.closest('[aria-hidden="true"]') &&
    overflow().includes("hidden") && !popup.hasAttribute("data-starting-style"), start)
  expect(background.closest("[data-base-ui-inert]")).toBeTruthy()
  expect(background.closest("[inert]")).toBeNull()

  const rect = background.getBoundingClientRect()
  const hit = document.elementFromPoint(rect.x + 5, rect.y + 5)
  expect(hit).not.toBe(background)
  expect(hit?.closest("[data-base-ui-portal]")).toBe(popup.closest("[data-base-ui-portal]"))
  console.log(name, "trigger", trigger.outerHTML, "popup", popup.outerHTML, "hit", hit?.outerHTML, "root", root.outerHTML, "overflow", overflow())

  const guards = popup.parentElement!.querySelectorAll<HTMLElement>("[data-base-ui-focus-guard]")
  expect(guards.length).toBe(2)
  guards[1].focus()
  await until("focus wrapped into dialog", () => popup.contains(document.activeElement))

  background.click()
  await frame()
  expect(outside).toHaveBeenCalledTimes(1)
  expect(popup.isConnected).toBe(true)
  expect(change.calls).toHaveLength(2)

  const backdrop = get(popup.closest("[data-base-ui-portal]")!, '[role="presentation"][data-base-ui-inert]')
  backdrop.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 }))
  await frame()
  expect(change.calls).toHaveLength(2)

  change.cancel = true
  const canceledClose = click(close)
  await frame()
  change.expectLast(false, "close-press", canceledClose, true)
  expect(inside).toHaveBeenCalledWith(canceledClose)
  expect(popup.hasAttribute("data-open")).toBe(true)

  change.cancel = false
  const closingStart = performance.now()
  const closing = click(close)
  await measure(`${name} portal removed and focus restored`, () =>
    !popup.isConnected && document.activeElement === trigger &&
    !background.closest('[aria-hidden="true"], [data-base-ui-inert]'), closingStart)
  change.expectLast(false, "close-press", closing)
  expect(inside).toHaveBeenCalledWith(closing)
  expect(overflow()).toEqual(originalOverflow)

  click(trigger)
  const reopened = await until("dialog reopened", () => linked(trigger))
  const backdropClick = click(get(reopened.closest("[data-base-ui-portal]")!, '[role="presentation"][data-base-ui-inert]'))
  if (name === "Dialog") {
    await until("own backdrop unmounted Dialog", () => !reopened.isConnected)
    change.expectLast(false, "outside-press", backdropClick)
    click(trigger)
  } else {
    await frame()
    expect(reopened.hasAttribute("data-open")).toBe(true)
    expect(change.calls.at(-1)?.details.event).not.toBe(backdropClick)
  }
  const escapeTarget = await until("open dialog for Escape", () => linked(trigger))
  escapeTarget.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", isComposing: true, bubbles: true }))
  await frame()
  expect(escapeTarget.hasAttribute("data-open")).toBe(true)
  const escape = key(escapeTarget, "Escape")
  await until("Escape unmounted dialog", () => !escapeTarget.isConnected)
  change.expectLast(false, "escape-key", escape)
})

test("kept Dialog, AlertDialog and Popover portals retain hidden content", async () => {
  mount(<>
    <Dialog.Root><Dialog.Trigger id="keep-dialog-trigger">Dialog</Dialog.Trigger><Dialog.Portal keepMounted><Dialog.Popup id="keep-dialog">Dialog</Dialog.Popup></Dialog.Portal></Dialog.Root>
    <AlertDialog.Root><AlertDialog.Trigger id="keep-alert-trigger">Alert</AlertDialog.Trigger><AlertDialog.Portal keepMounted><AlertDialog.Popup id="keep-alert">Alert</AlertDialog.Popup></AlertDialog.Portal></AlertDialog.Root>
    <Popover.Root><Popover.Trigger id="keep-popover-trigger">Popover</Popover.Trigger><Popover.Portal keepMounted><Popover.Positioner><Popover.Popup id="keep-popover">Popover</Popover.Popup></Popover.Positioner></Popover.Portal></Popover.Root>
  </>)
  for (const id of ["keep-dialog", "keep-alert", "keep-popover"]) {
    const popup = await until(id, () => find(document, `#${id}`))
    const trigger = get(document, `#${id}-trigger`)
    console.log("Kept popup", trigger.outerHTML, popup.parentElement?.outerHTML)
    expect(popup.closest("[hidden]")).toBeTruthy()
    expect(trigger.getAttribute("aria-expanded")).toBe("false")
    expect(linked(trigger)).toBeNull()
    expect(popup.closest("[inert]")).toBeNull()
  }
})

test("nonmodal Dialog has the same role without background hiding, hit blocking or scroll lock", async () => {
  const root = mount(<>
    <button id="under" style={{ position: "fixed", left: 20, top: 100 }}>Background</button>
    <Dialog.Root modal={false}>
      <Dialog.Trigger id="nonmodal">Open</Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Popup style={{ position: "fixed", left: 160, top: 30 }}><Dialog.Title>Details</Dialog.Title></Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  </>)
  const trigger = get(root, "#nonmodal")
  const under = get(root, "#under")
  const overflow = getComputedStyle(document.body).overflowY
  click(trigger)
  const popup = await until("nonmodal Dialog opened", () => linked(trigger))
  await until("nonmodal Dialog received focus", () => popup === document.activeElement)
  expect(popup.matches('[role="dialog"][data-open]')).toBe(true)
  expect(popup.getAttribute("aria-modal")).toBeNull()
  expect(under.closest('[aria-hidden="true"], [inert]')).toBeNull()
  expect(under.closest("[data-base-ui-inert]")).toBeTruthy()
  const rect = under.getBoundingClientRect()
  expect(document.elementFromPoint(rect.x + 5, rect.y + 5)).toBe(under)
  expect(getComputedStyle(document.body).overflowY).toBe(overflow)
  key(popup, "Escape")
  await until("nonmodal Dialog closed", () => !popup.isConnected)
})

test.each(["uncontrolled", "controlled"] as const)("Popover positions and restores via close or trigger (%s)", async (mode) => {
  const audit = record<boolean>()
  function App() {
    const [open, setOpen] = useState(false)
    return <Popover.Root {...(mode === "controlled" ? { open } : { defaultOpen: false })}
      onOpenChange={(next, details) => {
        audit.change(next, details)
        if (!details.isCanceled) setOpen(next)
      }}>
      <Popover.Trigger id="popover-trigger">Show info</Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner side="bottom" sideOffset={7} data-probe-positioner>
          <Popover.Popup>
            <Popover.Title>Details</Popover.Title>
            <Popover.Description>About this</Popover.Description>
            <Popover.Close>Dismiss</Popover.Close>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  }

  const root = mount(<App />)
  const trigger = get(root, "#popover-trigger")
  expect(linked(trigger)).toBeNull()
  expect(find(document, '[role="dialog"]')).toBeUndefined()
  expect(trigger.hasAttribute("data-base-ui-click-trigger")).toBe(true)
  expect(trigger.getAttribute("aria-haspopup")).toBe("dialog")
  expect(trigger.getAttribute("aria-expanded")).toBe("false")

  audit.cancel = true
  const canceled = click(trigger)
  await frame()
  audit.expectLast(true, "trigger-press", canceled, true)
  expect(linked(trigger)).toBeNull()

  audit.cancel = false
  const start = performance.now()
  const opening = click(trigger)
  const popup = await measure("Popover mounted and linked", () => linked(trigger), start)
  audit.expectLast(true, "trigger-press", opening)
  expect(popup.matches('[role="dialog"][data-open]')).toBe(true)
  expect(root.contains(popup)).toBe(false)
  expect(popup.closest("[data-base-ui-portal]")).toBeTruthy()
  const positioner = get(document, "[data-probe-positioner]")
  await measure("Popover positioned and past starting style", () =>
    positioner.getBoundingClientRect().top > trigger.getBoundingClientRect().bottom &&
    !popup.hasAttribute("data-starting-style"), start)
  expect(positioner.getAttribute("data-side")).toBe("bottom")
  expect(positioner.getAttribute("data-align")).toBe("center")
  expect(positioner.inert).toBe(false)
  expect(root.closest('[aria-hidden="true"]')).toBeNull()
  expect(root.closest("[data-base-ui-inert]")).toBeTruthy()
  console.log("Popover open", trigger.outerHTML, positioner.outerHTML)

  const closingStart = performance.now()
  const closing = click(get(popup, "button"))
  await measure("Popover unmounted", () => !popup.isConnected, closingStart)
  audit.expectLast(false, "close-press", closing)
  click(trigger)
  const reopened = await until("Popover reopened", () => linked(trigger))
  const toggle = click(trigger)
  await until("Popover toggled off", () => !reopened.isConnected)
  audit.expectLast(false, "trigger-press", toggle)
})

test("a recently hover-opened Popover stays open on trigger press and Close still works", async () => {
  const audit = record<boolean>()
  const root = mount(<Popover.Root onOpenChange={(...args) => audit.change(...args)}>
    <Popover.Trigger openOnHover delay={0} style={{ position: "fixed", left: 200, top: 200 }}>
      Hover for details
    </Popover.Trigger>
    <Popover.Portal><Popover.Positioner><Popover.Popup>
      <Popover.Close>Dismiss</Popover.Close>
    </Popover.Popup></Popover.Positioner></Popover.Portal>
  </Popover.Root>)
  const trigger = get(root, "button")
  await frame()
  expect(trigger.matches(":hover")).toBe(false)
  expect(audit.calls).toHaveLength(0)
  const enter = new MouseEvent("mouseenter")
  trigger.dispatchEvent(enter)
  const popup = await until("hover opened Popover", () => linked(trigger))
  audit.expectLast(true, "trigger-hover", enter)
  const press = click(trigger)
  await frame()
  audit.expectLast(true, "trigger-press", press)
  expect(popup.hasAttribute("data-open")).toBe(true)
  const close = click(get(popup, "button"))
  await until("Close unmounted hover-opened Popover", () => !popup.isConnected)
  audit.expectLast(false, "close-press", close)
})

test("popup state changes before styled exit unmounts", async () => {
  const root = mount(<>
    <style>{`
      @keyframes probe-enter { from { opacity: 0 } to { opacity: 1 } }
      @keyframes probe-exit { from { opacity: 1 } to { opacity: 0 } }
      #animated-popup[data-open] { animation: probe-enter 100ms linear }
      #animated-popup[data-ending-style] { animation: probe-exit 120ms linear }
    `}</style>
    <Dialog.Root>
      <Dialog.Trigger>Open animated dialog</Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Popup id="animated-popup"><Dialog.Close>Close</Dialog.Close></Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  </>)
  const trigger = get(root, "button")
  const attributes = new Set<string>()
  const observer = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      if (mutation.attributeName) attributes.add(mutation.attributeName)
      for (const node of mutation.addedNodes) {
        if (node instanceof HTMLElement && node.id === "animated-popup") {
          for (const name of node.getAttributeNames()) attributes.add(name)
        }
      }
    }
  })
  observer.observe(document.body, { childList: true, subtree: true, attributes: true })
  try {
    const start = performance.now()
    click(trigger)
    const popup = await measure("Animated Dialog mounted", () => linked(trigger), start)
    await measure("Animated Dialog starting hook cleared", () => !popup.hasAttribute("data-starting-style"), start)
    expect(attributes.has("data-starting-style")).toBe(true)
    const exitStart = performance.now()
    click(get(popup, "button"))
    await measure("Animated Dialog marked closed and ending", () =>
      popup.isConnected && popup.matches("[data-closed][data-ending-style]"), exitStart)
    expect(trigger.getAttribute("aria-expanded")).toBe("false")
    await measure("Animated Dialog detached", () => !popup.isConnected, exitStart)
    expect(performance.now() - exitStart).toBeGreaterThanOrEqual(100)
  } finally {
    observer.disconnect()
  }
})
