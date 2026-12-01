import { useState } from "react"
import { Menu } from "@base-ui/react/menu"
import { expect, test, vi } from "vitest"
import { click, find, frame, get, key, linked, measure, mount, record, until } from "./dom"

const menuSelector = '[role="menu"]'
const itemSelector = '[role="menuitem"]'
function mouse(target: HTMLElement, type: string, button = 0) {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, button, detail: 1 })
  target.dispatchEvent(event)
  return event
}

test.each(["uncontrolled", "controlled"] as const)("Menu links and dispatches item, checkbox, radio and Escape callbacks (%s)", async (mode) => {
  const menu = record<boolean>()
  const checkbox = record<boolean>()
  const radio = record<string | null>()
  const item = vi.fn()

  function App() {
    const [open, setOpen] = useState(false)
    const [checked, setChecked] = useState(false)
    const [value, setValue] = useState<string | null>("one")
    return <Menu.Root
      {...(mode === "controlled" ? { open } : { defaultOpen: false })}
      onOpenChange={(next, details) => {
        menu.change(next, details)
        if (!details.isCanceled) setOpen(next)
      }}>
      <Menu.Trigger id="actions">Actions</Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner side="bottom" sideOffset={7} data-probe-positioner>
          <Menu.Popup>
            <Menu.Item id="action" onClick={(event) => item(event.nativeEvent)}>Perform action</Menu.Item>
            <Menu.Item id="disabled" disabled onClick={(event) => item(event.nativeEvent)}>Disabled action</Menu.Item>
            <Menu.CheckboxItem id="check" {...(mode === "controlled" ? { checked } : {})}
              onCheckedChange={(next, details) => {
                checkbox.change(next, details)
                if (!details.isCanceled) setChecked(next)
              }}>
              <Menu.CheckboxItemIndicator>✓</Menu.CheckboxItemIndicator>Flag
            </Menu.CheckboxItem>
            <Menu.RadioGroup {...(mode === "controlled" ? { value } : { defaultValue: "one" })}
              onValueChange={(next, details) => {
                radio.change(next, details)
                if (!details.isCanceled) setValue(next)
              }}>
              <Menu.RadioItem id="one" value="one">One</Menu.RadioItem>
              <Menu.RadioItem id="two" value="two">Two</Menu.RadioItem>
            </Menu.RadioGroup>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  }

  const root = mount(<App />)
  const trigger = get(root, "#actions")
  expect(trigger.getAttribute("aria-haspopup")).toBe("menu")
  expect(trigger.getAttribute("aria-expanded")).toBe("false")
  expect(linked(trigger)).toBeNull()
  expect(find(document, menuSelector)).toBeUndefined()
  mouse(trigger, "mousedown", 2)
  await frame()
  expect(menu.calls).toHaveLength(0)
  expect(linked(trigger)).toBeNull()

  menu.cancel = true
  const canceledOpen = click(trigger)
  await frame()
  menu.expectLast(true, "trigger-press", canceledOpen, true)
  expect(linked(trigger)).toBeNull()

  menu.cancel = false
  const start = performance.now()
  trigger.focus()
  const opening = click(trigger)
  const popup = await measure("Menu mounted and linked", () => linked(trigger), start)
  menu.expectLast(true, "trigger-press", opening)
  expect(popup.matches('[role="menu"][data-open]')).toBe(true)
  expect(popup.getAttribute("aria-labelledby")).toBe(trigger.id)
  expect(popup.closest("[data-base-ui-portal]")).toBeTruthy()
  expect(root.contains(popup)).toBe(false)
  const positioner = get(document, "[data-probe-positioner]")
  await measure("Menu positioned and past starting style", () =>
    positioner.getBoundingClientRect().top > trigger.getBoundingClientRect().bottom &&
    !popup.hasAttribute("data-starting-style"), start)
  expect(positioner.getAttribute("data-side")).toBe("bottom")
  expect(positioner.getAttribute("data-align")).toBe("center")
  expect(popup.getAttribute("data-rootownerid")).toBeTruthy()
  const flag = get(popup, '[role="menuitemcheckbox"]')
  const [one, two] = Array.from(popup.querySelectorAll<HTMLElement>('[role="menuitemradio"]'))
  expect(flag.getAttribute("aria-checked")).toBe("false")
  expect(flag.hasAttribute("data-unchecked")).toBe(true)
  expect(one.getAttribute("aria-checked")).toBe("true")
  expect(two.getAttribute("aria-checked")).toBe("false")
  console.log("Menu open", trigger.outerHTML, positioner.outerHTML)

  click(get(popup, "#disabled"))
  await frame()
  expect(item).not.toHaveBeenCalled()
  expect(popup.isConnected).toBe(true)

  checkbox.cancel = true
  radio.cancel = true
  const refusedFlag = click(flag)
  const refusedRadio = click(two)
  await frame()
  checkbox.expectLast(true, "item-press", refusedFlag, true)
  radio.expectLast("two", "item-press", refusedRadio, true)
  expect(flag.getAttribute("aria-checked")).toBe("false")
  expect(one.getAttribute("aria-checked")).toBe("true")

  checkbox.cancel = false
  radio.cancel = false
  const flagClick = click(flag)
  const radioClick = click(two)
  await until("checkbox and radio updated", () =>
    flag.getAttribute("aria-checked") === "true" && two.getAttribute("aria-checked") === "true")
  checkbox.expectLast(true, "item-press", flagClick)
  radio.expectLast("two", "item-press", radioClick)
  expect(flag.hasAttribute("data-checked")).toBe(true)
  expect(one.getAttribute("aria-checked")).toBe("false")
  expect(popup.hasAttribute("data-open")).toBe(true)

  menu.cancel = true
  const canceledClose = click(get(popup, "#action"))
  await frame()
  menu.expectLast(false, "item-press", canceledClose, true)
  expect(item).toHaveBeenCalledExactlyOnceWith(canceledClose)
  expect(popup.hasAttribute("data-open")).toBe(true)

  menu.cancel = false
  const closeStart = performance.now()
  const close = click(get(popup, "#action"))
  await measure("Menu unmounted and focus restored", () => !popup.isConnected && document.activeElement === trigger, closeStart)
  menu.expectLast(false, "item-press", close)
  expect(item).toHaveBeenLastCalledWith(close)

  click(trigger)
  const reopened = await until("menu reopened", () => linked(trigger))
  expect(get(reopened, "#check").getAttribute("aria-checked")).toBe(String(mode === "controlled"))
  expect(get(reopened, "#two").getAttribute("aria-checked")).toBe(String(mode === "controlled"))
  const escape = key(reopened, "Escape")
  await until("Escape unmounted menu", () => !reopened.isConnected)
  menu.expectLast(false, "escape-key", escape)
})

test("Menu drag-release guard suppresses early mouseup and synthesizes a later click", async () => {
  const actions = vi.fn()
  const audit = record<boolean>()
  const root = mount(<Menu.Root onOpenChange={(...args) => audit.change(...args)}>
    <Menu.Trigger>Actions</Menu.Trigger>
    <Menu.Portal><Menu.Positioner><Menu.Popup>
      <Menu.Item onClick={(event) => actions(event.nativeEvent)}>Do action</Menu.Item>
    </Menu.Popup></Menu.Positioner></Menu.Portal>
  </Menu.Root>)
  const trigger = get(root, "button")
  const down = mouse(trigger, "mousedown")
  const popup = await until("mouse-opened menu", () => linked(trigger))
  audit.expectLast(true, "trigger-press", down)
  const earlyRelease = mouse(get(popup, itemSelector), "mouseup")
  await frame()
  expect(actions).not.toHaveBeenCalled()
  expect(popup.hasAttribute("data-open")).toBe(true)
  expect(audit.calls[0].details.event).not.toBe(earlyRelease)
  key(popup, "Escape")
  await until("closed before second gesture", () => !popup.isConnected)

  mouse(trigger, "mousedown")
  const again = await until("second mouse-opened menu", () => linked(trigger))
  await new Promise((resolve) => setTimeout(resolve, 240))
  const lateRelease = mouse(get(again, itemSelector), "mouseup")
  await until("drag-release selected item", () => !again.isConnected)
  expect(actions).toHaveBeenCalledTimes(1)
  const generated = actions.mock.lastCall?.[0]
  expect(generated).toBeInstanceOf(PointerEvent)
  expect(generated.type).toBe("click")
  expect(generated.detail).toBe(1)
  expect(generated.pointerType).toBe("mouse")
  expect(generated).not.toBe(lateRelease)
  audit.expectLast(false, "item-press", generated)
})

test("Menu.List owns menu semantics and a default-hover submenu accepts virtual click and ArrowRight", async () => {
  const submenu = record<boolean>()
  const root = mount(<Menu.Root>
    <Menu.Trigger id="outer-trigger">Outer</Menu.Trigger>
    <Menu.Portal>
      <Menu.Positioner>
        <Menu.Popup id="outer-popup">
          <Menu.List id="outer-list">
            <Menu.SubmenuRoot onOpenChange={(...args) => submenu.change(...args)}>
              <Menu.SubmenuTrigger id="sub-trigger">More</Menu.SubmenuTrigger>
              <Menu.Portal><Menu.Positioner><Menu.Popup id="inner-popup">
                <Menu.Item>Nested action</Menu.Item>
              </Menu.Popup></Menu.Positioner></Menu.Portal>
            </Menu.SubmenuRoot>
          </Menu.List>
        </Menu.Popup>
      </Menu.Positioner>
    </Menu.Portal>
  </Menu.Root>)
  const trigger = get(root, "#outer-trigger")
  click(trigger)
  const outer = await until("top-level list linked", () => linked(trigger))
  expect(outer.id).toBe("outer-list")
  expect(outer.matches(menuSelector)).toBe(true)
  expect(outer.getAttribute("aria-labelledby")).toBe(trigger.id)
  const outerPopup = get(document, "#outer-popup")
  expect(outerPopup.getAttribute("role")).toBe("presentation")
  const more = get(outer, "#sub-trigger")
  expect(more.matches('[role="menuitem"][aria-haspopup="menu"]')).toBe(true)
  expect(more.getAttribute("aria-expanded")).toBe("false")
  expect(linked(more)).toBeNull()

  const pointer = new PointerEvent("pointerdown", {
    bubbles: true, pointerType: "mouse", width: 1, height: 1, button: 0, buttons: 1, detail: 1,
  })
  more.dispatchEvent(pointer)
  mouse(more, "mousedown")
  mouse(more, "click")
  await frame()
  await frame()
  expect(submenu.calls).toHaveLength(0)
  expect(linked(more)).toBeNull()

  const opening = click(more)
  const child = await until("virtual click opened submenu", () => linked(more))
  submenu.expectLast(true, "trigger-press", opening)
  expect(child.id).toBe("inner-popup")
  expect(child.getAttribute("aria-labelledby")).toBe(more.id)
  expect(child.hasAttribute("data-nested")).toBe(true)
  expect(child.getAttribute("data-rootownerid")).toBe(outerPopup.getAttribute("data-rootownerid"))
  expect(outer.contains(child)).toBe(false)
  console.log("Submenu", more.outerHTML, child.outerHTML)
  const escape = key(child, "Escape")
  await until("child only closed", () => !child.isConnected)
  submenu.expectLast(false, "escape-key", escape)
  expect(outer.isConnected).toBe(true)

  const arrow = key(more, "ArrowRight")
  const reopened = await until("ArrowRight opened submenu", () => linked(more))
  submenu.expectLast(true, "list-navigation", arrow)
  key(reopened, "Escape")
  await until("child closed again", () => !reopened.isConnected)
  key(outer, "Escape")
  await until("parent closed", () => !outer.isConnected)
})

test("Menu.Portal keepMounted leaves a hidden positioner with pointer events disabled", async () => {
  const root = mount(<Menu.Root>
    <Menu.Trigger>Open</Menu.Trigger>
    <Menu.Portal keepMounted><Menu.Positioner><Menu.Popup id="retained-menu">
      <Menu.Item>Look behind</Menu.Item>
    </Menu.Popup></Menu.Positioner></Menu.Portal>
  </Menu.Root>)
  const menu = await until("retained menu", () => find(document, "#retained-menu"))
  const trigger = get(root, "button")
  console.log("Kept Menu", trigger.outerHTML, menu.parentElement?.outerHTML)
  expect(menu.closest<HTMLElement>("[hidden]")?.style.pointerEvents).toBe("none")
  expect(menu.closest("[inert]")).toBeNull()
  expect(trigger.getAttribute("aria-expanded")).toBe("false")
  click(trigger)
  await until("kept menu opened", () => linked(trigger) === menu && !menu.closest("[hidden]"))
  const toggle = click(trigger)
  await until("menu retained but hidden", () => !!menu.closest("[hidden]"))
  expect(menu.isConnected).toBe(true)
  expect(toggle.isTrusted).toBe(false)
})
