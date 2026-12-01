import { Toast } from "@base-ui/react/toast"
import { Toolbar } from "@base-ui/react/toolbar"
import { Tooltip } from "@base-ui/react/tooltip"
import { expect, test, vi } from "vitest"
import { click, find, frame, get, key, measure, mount, record, until } from "./dom"

test("Toolbar groups controls, routes click and roves focus with a scripted arrow", async () => {
  const button = vi.fn()
  const disabled = vi.fn()
  const root = mount(<Toolbar.Root aria-label="Editing">
    <Toolbar.Group>
      <Toolbar.Button id="bold" onClick={(event) => button(event.nativeEvent)}>Bold</Toolbar.Button>
      <Toolbar.Button id="italic" onClick={(event) => button(event.nativeEvent)}>Italic</Toolbar.Button>
    </Toolbar.Group>
    <Toolbar.Separator />
    <Toolbar.Button id="disabled" disabled onClick={disabled}>Unavailable</Toolbar.Button>
  </Toolbar.Root>)
  const toolbar = get(root, '[role="toolbar"]')
  const bold = get(toolbar, "#bold")
  const italic = get(toolbar, "#italic")
  const unavailable = get(toolbar, "#disabled")
  expect(toolbar.getAttribute("aria-orientation")).toBe("horizontal")
  expect(italic.closest('[role="group"]')).toBe(bold.closest('[role="group"]'))
  expect(find(toolbar, '[role="separator"]')).toBeTruthy()
  expect(unavailable.getAttribute("aria-disabled")).toBe("true")
  expect(unavailable.hasAttribute("data-disabled")).toBe(true)
  expect(bold.tabIndex).toBe(0)
  expect(italic.tabIndex).toBe(-1)
  console.log("Toolbar", toolbar.outerHTML)

  const action = click(italic)
  expect(button).toHaveBeenCalledExactlyOnceWith(action)
  expect(document.activeElement).not.toBe(italic)
  click(unavailable)
  expect(disabled).not.toHaveBeenCalled()
  bold.focus()
  key(bold, "ArrowRight")
  await until("Italic focused", () => document.activeElement === italic)
  expect(italic.tabIndex).toBe(0)
  expect(bold.tabIndex).toBe(-1)
  key(italic, "ArrowLeft")
  await until("original toolbar focus restored", () => document.activeElement === bold)
})

test("Tooltip opens on focus without a role or description link and Escape clears it", async () => {
  const audit = record<boolean>()
  const primary = vi.fn()
  const root = mount(<Tooltip.Root onOpenChange={(...args) => audit.change(...args)}>
    <Tooltip.Trigger id="tooltip-trigger" onClick={(event) => primary(event.nativeEvent)}>Copy</Tooltip.Trigger>
    <Tooltip.Portal><Tooltip.Positioner><Tooltip.Popup data-probe-tooltip>Copy to clipboard</Tooltip.Popup></Tooltip.Positioner></Tooltip.Portal>
  </Tooltip.Root>)
  const trigger = get(root, "#tooltip-trigger")
  expect(trigger.getAttribute("aria-describedby")).toBeNull()
  expect(find(document, "[data-probe-tooltip]")).toBeUndefined()
  const action = click(trigger)
  await frame()
  expect(primary).toHaveBeenCalledExactlyOnceWith(action)
  expect(audit.calls).toHaveLength(0)
  expect(find(document, "[data-probe-tooltip]")).toBeUndefined()

  const start = performance.now()
  trigger.focus()
  const popup = await measure("Tooltip mounted", () => find(document, "[data-probe-tooltip]"), start)
  expect(audit.calls.at(-1)?.details.reason).toBe("trigger-focus")
  expect(audit.calls.at(-1)?.details.event).toBeInstanceOf(FocusEvent)
  expect(audit.calls.at(-1)?.details.event.isTrusted).toBe(true)
  expect(popup.closest("[data-base-ui-portal]")).toBeTruthy()
  expect(popup.hasAttribute("data-open")).toBe(true)
  expect(trigger.hasAttribute("data-base-ui-tooltip-trigger")).toBe(true)
  expect(trigger.hasAttribute("data-popup-open")).toBe(true)
  expect(trigger.getAttribute("aria-describedby")).toBeNull()
  expect(popup.getAttribute("role")).toBeNull()
  expect(popup.id).toBe("")
  expect(trigger.getAttribute("aria-expanded")).toBeNull()
  expect(trigger.getAttribute("aria-controls")).toBeNull()
  expect(trigger.textContent).toBe("Copy")
  console.log("Tooltip open", trigger.outerHTML, popup.outerHTML, "trusted focus", audit.calls.at(-1)?.details.event.isTrusted)
  const closingStart = performance.now()
  const escape = key(trigger, "Escape")
  await measure("Tooltip detached and trigger closed", () =>
    !popup.isConnected && !trigger.hasAttribute("data-popup-open"), closingStart)
  audit.expectLast(false, "escape-key", escape)
})

test("Toast roles are nonmodal and a scripted Close runs the manager callback", async () => {
  const dismiss = vi.fn()
  const action = vi.fn()
  function App() {
    const manager = Toast.useToastManager()
    return <>
      <button onClick={() => {
        manager.add({ title: "Saved", description: "Project updated", type: "success",
          timeout: 0, onClose: dismiss, actionProps: { onClick: (event) => action(event.nativeEvent) },
        })
        manager.add({ title: "Urgent", description: "Check status", priority: "high", timeout: 0 })
      }}>Create notifications</button>
      <Toast.Portal>
        <Toast.Viewport>
          {manager.toasts.map((toast) => <Toast.Root key={toast.id} toast={toast}>
            <Toast.Content>
              <Toast.Title /><Toast.Description />
              <Toast.Action>Undo</Toast.Action><Toast.Close>Dismiss</Toast.Close>
            </Toast.Content>
          </Toast.Root>)}
        </Toast.Viewport>
      </Toast.Portal>
    </>
  }

  const root = mount(<Toast.Provider><App /></Toast.Provider>)
  const viewport = await until("notifications viewport", () => find(document, '[role="region"][aria-label="Notifications"]'))
  expect(viewport.getAttribute("aria-live")).toBe("polite")
  expect(find(viewport, '[role="dialog"], [role="alertdialog"]')).toBeUndefined()
  const start = performance.now()
  get(root, "button").click()
  const normal = await measure("Toast mounted", () => find(viewport, '[role="dialog"][aria-modal="false"]'), start)
  const high = get(viewport, '[role="alertdialog"][aria-modal="false"]')
  const title = document.getElementById(normal.getAttribute("aria-labelledby")!)
  expect(title?.textContent).toBe("Saved")
  const description = document.getElementById(normal.getAttribute("aria-describedby")!)
  expect(description?.textContent).toBe("Project updated")
  expect(high.getAttribute("aria-hidden")).toBe("true")
  expect(root.closest('[aria-hidden="true"]')).toBeNull()
  console.log("Toast viewport", viewport.outerHTML)

  const [undo, close] = Array.from(normal.querySelectorAll("button"))
  const undoEvent = click(undo)
  expect(action).toHaveBeenCalledExactlyOnceWith(undoEvent)
  const closingStart = performance.now()
  click(close)
  await measure("Toast detached", () => !normal.isConnected, closingStart)
  expect(dismiss).toHaveBeenCalledExactlyOnceWith()
  expect(high.isConnected).toBe(true)
})
