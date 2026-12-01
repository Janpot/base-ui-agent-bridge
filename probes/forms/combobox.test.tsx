import { Combobox } from "@base-ui/react/combobox"
import { Field } from "@base-ui/react/field"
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

const items = [{ key: "us", label: "United States" }, { key: "de", label: "Germany" }]
const key = (item: typeof items[number]) => item.key
function Popup({ keepMounted, children }: { keepMounted?: boolean; children?: ReactNode }) {
  return <Combobox.Portal keepMounted={keepMounted}>
    <Combobox.Positioner>
      <Combobox.Popup>{children}<Combobox.List>
        {(item: typeof items[number]) => <Combobox.Item key={item.key} value={item}>{item.label}</Combobox.Item>}
      </Combobox.List></Combobox.Popup>
    </Combobox.Positioner>
  </Combobox.Portal>
}

function scriptedClick(element: HTMLElement) {
  let event: MouseEvent | undefined
  element.addEventListener("click", e => { event = e }, { once: true })
  element.click()
  return event!
}

function write(input: HTMLInputElement, value: string, inputType = "") {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value)
  const event = new InputEvent("input", { bubbles: true, cancelable: true, inputType })
  input.dispatchEvent(event)
  return event
}

test.each([false, true])("Combobox trigger opens and item click selects original object (controlled=%s)", async controlled => {
  const changed = vi.fn()
  const opened = vi.fn()
  const inputChanged = vi.fn()
  function Example() {
    const [value, setValue] = useState<typeof items[number] | null>(items[0])
    const [open, setOpen] = useState(false)
    const [inputValue, setInputValue] = useState(items[0].label)
    return <Field.Root invalid><Field.Label>Country</Field.Label>
      <Combobox.Root items={items} itemToStringValue={key} name="country" required
        {...(controlled ? { value, open, inputValue } : { defaultValue: items[0] })}
        onValueChange={(next, details) => { changed(next, details); setValue(next) }}
        onOpenChange={(next, details) => { opened(next, details); setOpen(next) }}
        onInputValueChange={(next, details) => { inputChanged(next, details); setInputValue(next) }}>
        <Combobox.Input placeholder="Search countries" /><Combobox.Trigger aria-label="Show countries" /><Popup />
      </Combobox.Root>
    </Field.Root>
  }
  const root = render(<Example />)
  const [input, hidden] = root.querySelectorAll("input")
  const trigger = root.querySelector("button")!
  expect(input.getAttribute("role")).toBe("combobox")
  expect(input.getAttribute("aria-labelledby")).toBe(root.querySelector("label")!.id)
  expect(input.getAttribute("aria-autocomplete")).toBe("list")
  expect(input.getAttribute("aria-invalid")).toBe("true")
  expect(input.getAttribute("aria-required")).toBe("true")
  expect(input.placeholder).toBe("Search countries")
  expect(hidden.type).toBe("text")
  expect(hidden.getAttribute("aria-hidden")).toBe("true")
  expect(hidden.value).toBe("us")
  expect(input.value).toBe("United States")
  expect(input.getAttribute("aria-expanded")).toBe("false")
  expect(document.querySelector('[role=option]')).toBeNull()
  const opener = scriptedClick(trigger)
  await expect.poll(() => input.getAttribute("aria-expanded")).toBe("true")
  const list = document.getElementById(input.getAttribute("aria-controls")!)!
  expect(trigger.getAttribute("aria-controls")).toBe(list.id)
  expect(list.getAttribute("role")).toBe("listbox")
  expect(root.contains(list)).toBe(false)
  expect(opened.mock.calls[0][1].reason).toBe("trigger-press")
  expect(opened.mock.calls[0][1].trigger === trigger).toBe(true)
  expect(opened.mock.calls[0][1].event).toBe(opener)
  const [selected, item] = list.querySelectorAll<HTMLElement>('[role=option]')
  expect(selected.getAttribute("aria-selected")).toBe("true")
  expect(item.id).toBeTruthy()
  expect(item.getAttribute("aria-selected")).toBe("false")
  expect(item.textContent).toBe("Germany")
  expect(item.hasAttribute("data-value") || item.hasAttribute("value")).toBe(false)
  const pick = scriptedClick(item)
  await expect.poll(() => input.getAttribute("aria-expanded")).toBe("false")
  expect(hidden.value).toBe("de")
  expect(input.value).toBe("Germany")
  expect(changed.mock.calls[0][0]).toBe(items[1])
  expect(changed.mock.calls[0][1]).toMatchObject({ reason: "item-press", trigger: undefined })
  expect(changed.mock.calls[0][1].event).toBe(pick)
  expect(inputChanged.mock.calls[0][1].event).toBe(pick)
  expect(opened.mock.calls[1][1].event).toBe(pick)
  await expect.poll(() => document.getElementById(list.id)).toBeNull()
})

test("Combobox visible input requires typed inputType to open and filters choices", async () => {
  const inputChanged = vi.fn()
  const opened = vi.fn()
  const changed = vi.fn()
  const root = render(<Combobox.Root items={items} itemToStringValue={key}
    onInputValueChange={inputChanged} onOpenChange={opened} onValueChange={changed}>
    <Combobox.Input aria-label="Country" /><Popup />
  </Combobox.Root>)
  const input = root.querySelector("input")!
  input.focus()
  write(input, "G")
  expect(input.getAttribute("aria-expanded")).toBe("false")
  expect(document.querySelector('[role=option]')).toBeNull()
  const event = write(input, "Ge", "insertText")
  await expect.poll(() => input.getAttribute("aria-expanded")).toBe("true")
  const list = document.getElementById(input.getAttribute("aria-controls")!)!
  expect([...list.querySelectorAll('[role=option]')].map(item => item.textContent)).toEqual(["Germany"])
  expect(inputChanged.mock.calls[1][1]).toMatchObject({ reason: "input-change", trigger: undefined })
  expect(inputChanged.mock.calls[1][1].event).toBe(event)
  expect(opened.mock.calls[0][1].event).toBe(event)
  expect(changed).not.toHaveBeenCalled()
})

test("Combobox hidden input autofill selects while closed and respects cancel", async () => {
  const changed = vi.fn()
  const opened = vi.fn()
  const root = render(<Combobox.Root items={items} itemToStringValue={key} name="country" defaultValue={items[0]}
    onOpenChange={opened} onValueChange={(next, details) => { changed(next, details); if (next === items[0]) details.cancel() }}>
    <label>Wrapped<Combobox.Input /></label><Popup />
  </Combobox.Root>)
  const [input, hidden] = root.querySelectorAll("input")
  expect(input.labels?.[0]?.textContent).toBe("Wrapped")
  const event = write(hidden, "dE")
  await expect.poll(() => input.value).toBe("Germany")
  expect(hidden.value).toBe("de")
  expect(changed.mock.calls[0][0]).toBe(items[1])
  expect(changed.mock.calls[0][1]).toMatchObject({ reason: "none", trigger: undefined })
  expect(changed.mock.calls[0][1].event).toBe(event)
  expect(opened).not.toHaveBeenCalled()
  expect(document.querySelector('[role=option]')).toBeNull()
  write(hidden, "United States")
  await expect.poll(() => changed.mock.calls.length).toBe(2)
  expect(input.value).toBe("Germany")
  expect(hidden.value).toBe("de")
})

test("Combobox keepMounted exposes closed items without an aria-controls link; veto keeps popup open", async () => {
  const changed = vi.fn()
  const root = render(<Combobox.Root items={items} onValueChange={(next, details) => { changed(next); details.cancel() }}>
    <Combobox.Input aria-label="Country" /><Combobox.Trigger /><Popup keepMounted />
  </Combobox.Root>)
  const input = root.querySelector("input")!
  const trigger = root.querySelector("button")!
  expect(input.hasAttribute("aria-controls")).toBe(false)
  const options = document.querySelectorAll<HTMLElement>('[role=option]')
  expect(options).toHaveLength(2)
  expect(options[0].closest("[hidden]")).not.toBeNull()
  trigger.click()
  await expect.poll(() => input.getAttribute("aria-expanded")).toBe("true")
  options[1].click()
  expect(changed).toHaveBeenCalledExactlyOnceWith(items[1])
  expect(input.getAttribute("aria-expanded")).toBe("true")
  expect(input.value).toBe("")
})

test("Combobox popup input labels its trigger through Combobox.Label; explicit and readonly cases", async () => {
  const blocked = vi.fn()
  const off = vi.fn()
  const actionsRef = { current: null } as { current: Combobox.Root.Actions | null }
  const root = render(<>
    <Combobox.Root items={items} actionsRef={actionsRef}>
      <Combobox.Label>Country</Combobox.Label>
      <Combobox.Trigger><Combobox.Value /></Combobox.Trigger>
      <Popup><Combobox.Input aria-label="Search" /></Popup>
    </Combobox.Root>
    <span id="combo-ext">Readonly Country</span>
    <Combobox.Root items={items} readOnly defaultOpen onValueChange={blocked}>
      <Combobox.Input aria-labelledby="combo-ext" /><Popup />
    </Combobox.Root>
    <Combobox.Root items={items} disabled onValueChange={off}><Combobox.Input aria-label="Off" /><Combobox.Trigger /><Popup /></Combobox.Root>
  </>)
  const trigger = root.querySelector("button")!
  const label = [...root.querySelectorAll("div[id]")].find(el => el.textContent === "Country")!
  const [ro, disabled] = root.querySelectorAll<HTMLInputElement>('input[role=combobox]')
  expect(trigger.getAttribute("aria-labelledby")).toContain(label.id)
  expect(ro.getAttribute("aria-labelledby")).toBe("combo-ext")
  expect(ro.getAttribute("aria-readonly")).toBe("true")
  expect(disabled.disabled).toBe(true)
  expect(Object.keys(actionsRef.current!)).toEqual(["unmount", "close"])
  await expect.poll(() => Boolean(ro.getAttribute("aria-controls"))).toBe(true)
  const readonlyList = document.getElementById(ro.getAttribute("aria-controls")!)!
  readonlyList.querySelector<HTMLElement>('[role=option]')!.click()
  expect(blocked).not.toHaveBeenCalled()
  expect(off).not.toHaveBeenCalled()
  trigger.click()
  await expect.poll(() => trigger.getAttribute("aria-expanded")).toBe("true")
  expect(trigger.getAttribute("aria-haspopup")).toBe("dialog")
  expect(document.getElementById(trigger.getAttribute("aria-controls")!)!.getAttribute("role")).toBe("dialog")
  const popupInput = document.querySelector<HTMLInputElement>('input[aria-label=Search]')!
  expect(document.getElementById(popupInput.getAttribute("aria-controls")!)!.getAttribute("role")).toBe("listbox")
})

test("Combobox multiple serializes each chosen value; scalar autofill is ignored", async () => {
  const changed = vi.fn()
  const root = render(<Combobox.Root multiple name="country" items={items} itemToStringValue={key} defaultValue={[items[0]]} onValueChange={changed}>
    <Combobox.Input /><Combobox.Trigger /><Popup />
  </Combobox.Root>)
  const [input, hidden] = root.querySelectorAll("input")
  write(hidden, "de")
  await new Promise<void>(resolve => queueMicrotask(resolve))
  expect(changed).not.toHaveBeenCalled()
  expect(document.querySelector('[role=option]')).toBeNull()
  root.querySelector("button")!.click()
  await expect.poll(() => input.getAttribute("aria-expanded")).toBe("true")
  document.getElementById(input.getAttribute("aria-controls")!)!.querySelectorAll<HTMLElement>('[role=option]')[1].click()
  await expect.poll(() => changed.mock.calls[0]?.[0]).toEqual(items)
  expect(input.getAttribute("aria-expanded")).toBe("true")
  expect([...root.querySelectorAll<HTMLInputElement>('input[type=hidden]')].map(e => e.value)).toEqual(["us", "de"])
})

test("Combobox closed keepMounted item can be clicked directly and readonly text edits only the query", async () => {
  const selected = vi.fn()
  const query = vi.fn()
  const changed = vi.fn()
  const root = render(<>
    <Combobox.Root items={items} onValueChange={selected}>
      <Combobox.Input /><Popup keepMounted />
    </Combobox.Root>
    <Combobox.Root readOnly items={items} onInputValueChange={query} onValueChange={changed}>
      <Combobox.Input /><Popup />
    </Combobox.Root>
  </>)
  const [visible, , readonly] = root.querySelectorAll("input")
  expect(readonly.readOnly).toBe(true)
  const event = write(readonly, "G", "insertText")
  expect(query.mock.calls[0][1].event).toBe(event)
  expect(readonly.getAttribute("aria-expanded")).toBe("false")
  expect(changed).not.toHaveBeenCalled()
  const item = document.querySelectorAll<HTMLElement>("[role=option]")[1]
  expect(item.closest("[hidden]")).not.toBeNull()
  item.click()
  await expect.poll(() => visible.value).toBe("Germany")
  expect(selected).toHaveBeenCalledExactlyOnceWith(items[1], expect.objectContaining({ reason: "item-press" }))
})

test("Combobox input click alone cannot open; primary mousedown opens when openOnInputClick is enabled", async () => {
  const opened = vi.fn()
  const root = render(<Combobox.Root items={items} openOnInputClick onOpenChange={opened}><Combobox.Input /><Popup /></Combobox.Root>)
  const input = root.querySelector("input")!
  input.click()
  expect(opened).not.toHaveBeenCalled()
  const event = new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0 })
  input.dispatchEvent(event)
  await expect.poll(() => input.getAttribute("aria-expanded")).toBe("true")
  expect(opened.mock.calls[0][1].reason).toBe("input-press")
  expect(opened.mock.calls[0][1].event).toBe(event)
  expect(opened.mock.calls[0][1].trigger === input).toBe(true)
})

test("Combobox scripted empty query can clear a readonly selection; hidden autofill cannot", async () => {
  const inputChanged = vi.fn()
  const changed = vi.fn()
  const root = render(<Combobox.Root readOnly items={items} itemToStringValue={key} defaultValue={items[0]}
    onInputValueChange={inputChanged} onValueChange={changed}><Combobox.Input /><Popup /></Combobox.Root>)
  const [input, hidden] = root.querySelectorAll("input")
  expect(input.value).toBe("United States")
  expect(hidden.value).toBe("us")
  write(hidden, "de")
  await new Promise<void>(resolve => queueMicrotask(resolve))
  expect(changed).not.toHaveBeenCalled()
  const event = write(input, "", "deleteContentBackward")
  expect(inputChanged.mock.calls[0][1].event).toBe(event)
  expect(changed).toHaveBeenCalledExactlyOnceWith(null, expect.objectContaining({ reason: "input-clear", trigger: undefined }))
  expect(changed.mock.calls[0][1].event).toBe(event)
  await expect.poll(() => hidden.value).toBe("")
})
