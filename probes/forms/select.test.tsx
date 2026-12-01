import { Field } from "@base-ui/react/field"
import { Select } from "@base-ui/react/select"
import { useState, type ReactNode } from "react"
import { afterEach, expect, test, vi } from "vitest"
import { mount } from "../shared/mount"

let cleanup: (() => void) | undefined
function render(ui: ReactNode) {
  const view = mount(ui)
  cleanup = view.unmount
  return view.container
}
afterEach(() => cleanup?.())

const items = [{ value: "us", label: "United States" }, { value: "de", label: "Germany" }]
function Popup({ alignItemWithTrigger }: { alignItemWithTrigger?: boolean } = {}) {
  return <Select.Portal>
    <Select.Positioner alignItemWithTrigger={alignItemWithTrigger}>
      <Select.Popup><Select.List>
        <Select.Item value="us"><Select.ItemText>United States</Select.ItemText></Select.Item>
        <Select.Item value="de"><Select.ItemText>Germany</Select.ItemText></Select.Item>
        <Select.Item value="xx" disabled><Select.ItemText>Unavailable</Select.ItemText></Select.Item>
      </Select.List></Select.Popup>
    </Select.Positioner>
  </Select.Portal>
}

function scriptedClick(element: HTMLElement) {
  let event: MouseEvent | undefined
  element.addEventListener("click", e => { event = e }, { once: true })
  element.click()
  return event!
}

function write(input: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value)
  const event = new InputEvent("input", { bubbles: true, cancelable: true })
  input.dispatchEvent(event)
  return event
}

test.each([false, true])("Select opens and picks with click and preserves callback event (controlled=%s)", async controlled => {
  const changed = vi.fn()
  const opened = vi.fn()
  function Example() {
    const [value, setValue] = useState<string | null>("us")
    const [open, setOpen] = useState(false)
    return <Select.Root items={items} name="country" required
      {...(controlled ? { value, open } : { defaultValue: "us" })}
      onValueChange={(next, details) => { changed(next, details); setValue(next) }}
      onOpenChange={(next, details) => { opened(next, details); setOpen(next) }}>
      <Select.Label>Country</Select.Label>
      <Select.Trigger><Select.Value placeholder="Pick country" /></Select.Trigger>
      <Popup alignItemWithTrigger={false} />
    </Select.Root>
  }
  const root = render(<Example />)
  const trigger = root.querySelector("button")!
  const hidden = root.querySelector("input")!
  const label = root.querySelector("div[id]")!
  expect(trigger.getAttribute("role")).toBe("combobox")
  expect(trigger.getAttribute("aria-haspopup")).toBe("listbox")
  expect(trigger.getAttribute("aria-labelledby")).toContain(label.id)
  expect(trigger.getAttribute("aria-required")).toBe("true")
  expect(trigger.textContent).toBe("United States")
  expect(trigger.getAttribute("aria-expanded")).toBe("false")
  expect(trigger.hasAttribute("aria-controls")).toBe(false)
  expect(document.querySelector('[role=option]')).toBeNull()
  expect(hidden.type).toBe("text")
  expect(hidden.getAttribute("aria-hidden")).toBe("true")
  expect(hidden.name).toBe("country")
  expect(hidden.value).toBe("us")
  const openClick = scriptedClick(trigger)
  await expect.poll(() => trigger.getAttribute("aria-expanded")).toBe("true")
  const list = document.getElementById(trigger.getAttribute("aria-controls")!)!
  expect(list.getAttribute("role")).toBe("listbox")
  expect(root.contains(list)).toBe(false)
  expect(trigger.hasAttribute("data-popup-open")).toBe(true)
  expect(opened.mock.calls[0][1].reason).toBe("trigger-press")
  expect(opened.mock.calls[0][1].trigger === trigger).toBe(true)
  expect(opened.mock.calls[0][1].event).toBe(openClick)
  const [selected, choice, off] = list.querySelectorAll<HTMLElement>('[role=option]')
  expect(selected.getAttribute("aria-selected")).toBe("true")
  expect(choice.getAttribute("aria-selected")).toBe("false")
  expect(choice.textContent).toBe("Germany")
  expect(choice.hasAttribute("value") || choice.hasAttribute("data-value")).toBe(false)
  expect(off.getAttribute("aria-disabled")).toBe("true")
  off.click()
  choice.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 }))
  choice.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 0 }))
  expect(changed).not.toHaveBeenCalled()
  const pickClick = scriptedClick(choice)
  await expect.poll(() => trigger.getAttribute("aria-expanded")).toBe("false")
  expect(hidden.value).toBe("de")
  expect(trigger.textContent).toBe("Germany")
  expect(changed).toHaveBeenCalledExactlyOnceWith("de", expect.objectContaining({ reason: "item-press", trigger: undefined }))
  expect(changed.mock.calls[0][1].event).toBe(pickClick)
  expect(opened.mock.calls[1][1].event).toBe(pickClick)
  expect(opened.mock.calls[1][1]).toMatchObject({ reason: "item-press", trigger: undefined })
  expect(trigger.hasAttribute("aria-controls")).toBe(false)
  await expect.poll(() => Boolean(document.getElementById(list.id)?.closest("[hidden]"))).toBe(true)
})

test("Select hidden input autofill sets a value while closed and can mount hidden options", async () => {
  const changed = vi.fn()
  const opened = vi.fn()
  const root = render(<Select.Root name="country" defaultValue="us" onValueChange={changed} onOpenChange={opened}>
    <Select.Trigger aria-label="Country"><Select.Value /></Select.Trigger><Popup />
  </Select.Root>)
  const trigger = root.querySelector("button")!
  const input = root.querySelector("input")!
  expect(document.querySelector('[role=option]')).toBeNull()
  const event = write(input, "gErMaNy")
  await expect.poll(() => input.value).toBe("de")
  expect(trigger.textContent).toBe("de")
  expect(input.value).toBe("de")
  expect(changed).toHaveBeenCalledExactlyOnceWith("de", expect.objectContaining({ reason: "none", trigger: undefined }))
  expect(changed.mock.calls[0][1].event).toBe(event)
  expect(opened).not.toHaveBeenCalled()
  expect(trigger.getAttribute("aria-expanded")).toBe("false")
  expect(trigger.hasAttribute("aria-controls")).toBe(false)
  expect(document.querySelectorAll("[role=option]")).toHaveLength(3)
  expect(document.querySelector("[role=option]")?.closest("[hidden]")).not.toBeNull()
})

test("Select canceled selection still closes; explicit pointerdown enables physical click", async () => {
  const changed = vi.fn()
  const root = render(<Select.Root defaultValue="us" onValueChange={(next, details) => { changed(next, details); details.cancel() }}>
    <Select.Trigger><Select.Value /></Select.Trigger><Popup />
  </Select.Root>)
  const trigger = root.querySelector("button")!
  trigger.click()
  await expect.poll(() => trigger.getAttribute("aria-expanded")).toBe("true")
  const list = document.getElementById(trigger.getAttribute("aria-controls")!)!
  const choice = list.querySelectorAll<HTMLElement>('[role=option]')[1]
  choice.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerType: "mouse", buttons: 1 }))
  const event = new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 })
  choice.dispatchEvent(event)
  await expect.poll(() => trigger.getAttribute("aria-expanded")).toBe("false")
  expect(root.querySelector("input")!.value).toBe("us")
  expect(changed.mock.calls[0][1].event).toBe(event)
  expect(changed.mock.calls[0][1].isCanceled).toBe(true)
})

test("Select multiple serializes chosen values and scalar autofill is ignored", async () => {
  const changed = vi.fn()
  const root = render(<Select.Root multiple name="country" defaultValue={["us"]} onValueChange={changed}>
    <Select.Trigger><Select.Value /></Select.Trigger><Popup />
  </Select.Root>)
  const trigger = root.querySelector("button")!
  const input = root.querySelector<HTMLInputElement>("input[aria-hidden]")!
  write(input, "de")
  await expect.poll(() => document.querySelectorAll('[role=option]').length).toBe(3)
  expect(changed).not.toHaveBeenCalled()
  trigger.click()
  await expect.poll(() => trigger.getAttribute("aria-expanded")).toBe("true")
  document.getElementById(trigger.getAttribute("aria-controls")!)!.querySelectorAll<HTMLElement>('[role=option]')[1].click()
  await expect.poll(() => changed.mock.calls[0]?.[0]).toEqual(["us", "de"])
  expect(trigger.getAttribute("aria-expanded")).toBe("true")
  expect([...root.querySelectorAll<HTMLInputElement>('input[type=hidden]')].map(e => e.value)).toEqual(["us", "de"])
})

test("Select projects Field, wrapped and explicit labels; forced-open disabled and readonly guard commits", async () => {
  const changed = vi.fn()
  const actionsRef = { current: null } as { current: Select.Root.Actions | null }
  const root = render(<>
    <Field.Root invalid><Field.Label>Field country</Field.Label><Select.Root actionsRef={actionsRef}>
      <Select.Trigger><Select.Value placeholder="Select one" /></Select.Trigger>
    </Select.Root></Field.Root>
    <label>Wrapped<Select.Root><Select.Trigger /></Select.Root></label>
    <span id="select-ext">External country</span>
    <Select.Root readOnly open onValueChange={changed}><Select.Trigger aria-labelledby="select-ext" /><Popup /></Select.Root>
    <Select.Root disabled open onValueChange={changed}><Select.Trigger aria-label="Off" /><Popup /></Select.Root>
  </>)
  const [field, wrapped, ro, off] = root.querySelectorAll("button")
  expect(field.getAttribute("aria-labelledby")).toContain(root.querySelector("label")!.id)
  expect(field.getAttribute("aria-invalid")).toBe("true")
  expect(field.textContent).toBe("Select one")
  expect(field.hasAttribute("data-placeholder")).toBe(true)
  expect(wrapped.labels?.[0]?.textContent).toBe("Wrapped")
  expect(ro.getAttribute("aria-labelledby")).toBe("select-ext")
  expect(off.getAttribute("aria-label")).toBe("Off")
  expect(ro.getAttribute("aria-readonly")).toBe("true")
  expect(off.disabled).toBe(true)
  expect(Object.keys(actionsRef.current!)).toEqual(["unmount", "close"])
  for (const trigger of [ro, off]) {
    const list = document.getElementById(trigger.getAttribute("aria-controls")!)!
    list.querySelector<HTMLElement>('[role=option]')!.click()
  }
  const inputs = root.querySelectorAll("input")
  write(inputs[2], "de")
  write(inputs[3], "de")
  await new Promise<void>(resolve => queueMicrotask(resolve))
  expect(changed).not.toHaveBeenCalled()
})

test("Select mounted closed items accept direct clicks, but unknown autofill cannot select", async () => {
  const changed = vi.fn()
  const root = render(<Select.Root items={items} defaultValue="us" onValueChange={changed}>
    <Select.Trigger><Select.Value /></Select.Trigger><Popup />
  </Select.Root>)
  const trigger = root.querySelector("button")!
  write(root.querySelector("input")!, "unknown")
  await expect.poll(() => document.querySelectorAll("[role=option]").length).toBe(3)
  expect(changed).not.toHaveBeenCalled()
  expect(trigger.getAttribute("aria-expanded")).toBe("false")
  const item = document.querySelectorAll<HTMLElement>("[role=option]")[1]
  expect(item.closest("[hidden]")).not.toBeNull()
  item.click()
  await expect.poll(() => trigger.textContent).toBe("Germany")
  expect(changed).toHaveBeenCalledExactlyOnceWith("de", expect.objectContaining({ reason: "item-press" }))
})

test("Select primary mousedown opens on an animation frame and virtual click picks with default positioning", async () => {
  const opened = vi.fn()
  const changed = vi.fn()
  const root = render(<Select.Root items={items} defaultValue="us" onValueChange={changed} onOpenChange={opened}>
    <Select.Trigger><Select.Value /></Select.Trigger><Popup />
  </Select.Root>)
  const trigger = root.querySelector("button")!
  trigger.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 2 }))
  expect(opened).not.toHaveBeenCalled()
  const press = new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0 })
  trigger.dispatchEvent(press)
  expect(opened).not.toHaveBeenCalled()
  await expect.poll(() => trigger.getAttribute("aria-expanded")).toBe("true")
  expect(opened.mock.calls[0][1].event).toBe(press)
  const list = document.getElementById(trigger.getAttribute("aria-controls")!)!
  list.querySelectorAll<HTMLElement>("[role=option]")[1].click()
  await expect.poll(() => trigger.getAttribute("aria-expanded")).toBe("false")
  expect(changed).toHaveBeenCalledExactlyOnceWith("de", expect.objectContaining({ reason: "item-press" }))
})
