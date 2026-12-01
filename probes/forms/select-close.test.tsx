import { Menu } from "@base-ui/react/menu"
import { Select } from "@base-ui/react/select"
import { describe, expect, test, vi } from "vitest"
import { get, key, linked, mount, record, until } from "../overlays/dom"

const selectMethods = [
  ["second trigger click", "trigger-press"],
  ["Escape on listbox", "escape-key"],
  ["Escape on trigger", "escape-key"],
] as const

describe.each([true, false])("Select without picking (alignItemWithTrigger=%s)", (alignItemWithTrigger) => {
  test.each(selectMethods)("closes with %s (%s)", async (method, reason) => {
    const open = record<boolean>()
    const changed = vi.fn()
    const root = mount(<Select.Root name="choice" defaultValue="one" onValueChange={changed}
      onOpenChange={open.change.bind(open)}>
      <Select.Trigger aria-label="Choice"><Select.Value /></Select.Trigger>
      <Select.Portal>
        <Select.Positioner alignItemWithTrigger={alignItemWithTrigger}>
          <Select.Popup>
            <Select.Item value="one"><Select.ItemText>One</Select.ItemText></Select.Item>
            <Select.Item value="two"><Select.ItemText>Two</Select.ItemText></Select.Item>
          </Select.Popup>
        </Select.Positioner>
      </Select.Portal>
    </Select.Root>)
    const trigger = get(root, "button")
    const input = root.querySelector("input")!
    const openingValue = trigger.textContent
    expect(input.value).toBe("one")

    trigger.click()
    const listbox = await until("linked visible listbox", () => {
      const popup = linked(trigger)
      return popup?.matches('[role="listbox"]') && popup.checkVisibility() && popup
    })
    expect(trigger.getAttribute("aria-expanded")).toBe("true")
    expect(open.calls.map(({ value, details }) => [value, details.reason])).toEqual([[true, "trigger-press"]])

    if (method === "second trigger click") trigger.click()
    else key(method === "Escape on trigger" ? trigger : listbox, "Escape")

    await until("Select closed and listbox gone or hidden", () =>
      trigger.getAttribute("aria-expanded") === "false" && (!listbox.isConnected || !listbox.checkVisibility()),
    )
    expect(open.calls.map(({ value, details }) => [value, details.reason]))
      .toEqual([[true, "trigger-press"], [false, reason]])
    expect(trigger.textContent).toBe(openingValue)
    expect(input.value).toBe("one")
    expect(changed).not.toHaveBeenCalled()
  })
})

test.each([
  ["second trigger click", "trigger-press"],
  ["Escape on menu", "escape-key"],
] as const)("Menu closes without pressing an item with %s (%s)", async (method, reason) => {
  const open = record<boolean>()
  const pressed = vi.fn()
  const root = mount(<Menu.Root onOpenChange={open.change.bind(open)}>
    <Menu.Trigger>Actions</Menu.Trigger>
    <Menu.Portal>
      <Menu.Positioner><Menu.Popup><Menu.Item onClick={pressed}>Remove</Menu.Item></Menu.Popup></Menu.Positioner>
    </Menu.Portal>
  </Menu.Root>)
  const trigger = get(root, "button")
  trigger.click()
  const menu = await until("linked visible menu", () => {
    const popup = linked(trigger)
    return popup?.matches('[role="menu"]') && popup.checkVisibility() && popup
  })
  expect(trigger.getAttribute("aria-expanded")).toBe("true")
  expect(open.calls.map(({ value, details }) => [value, details.reason])).toEqual([[true, "trigger-press"]])

  if (method === "second trigger click") trigger.click()
  else key(menu, "Escape")

  await until("Menu closed and unmounted", () => trigger.getAttribute("aria-expanded") === "false" && !menu.isConnected)
  expect(open.calls.map(({ value, details }) => [value, details.reason]))
    .toEqual([[true, "trigger-press"], [false, reason]])
  expect(pressed).not.toHaveBeenCalled()
})
