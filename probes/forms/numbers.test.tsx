import { Field } from "@base-ui/react/field"
import { NumberField } from "@base-ui/react/number-field"
import { Slider } from "@base-ui/react/slider"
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

function write(input: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value)
  const event = new InputEvent("input", { bubbles: true, cancelable: true, inputType: "insertText" })
  input.dispatchEvent(event)
  return event
}

test.each([false, true])("NumberField text entry and blur update and commit numeric value (controlled=%s)", async controlled => {
  const changed = vi.fn()
  const committed = vi.fn()
  function Example() {
    const [value, setValue] = useState<number | null>(2)
    return <Field.Root invalid><Field.Label>Amount</Field.Label>
      <NumberField.Root locale="en-US" name="amount" min={0} max={10} step={2} required
        {...(controlled ? { value } : { defaultValue: 2 })}
        onValueChange={(next, details) => { changed(next, details); setValue(next) }} onValueCommitted={committed}>
        <NumberField.Group><NumberField.Input placeholder="Amount" /><NumberField.Increment /><NumberField.Decrement /></NumberField.Group>
      </NumberField.Root>
    </Field.Root>
  }
  const root = render(<Example />)
  const [visible, hidden] = root.querySelectorAll("input")
  expect(visible.type).toBe("text")
  expect(visible.getAttribute("aria-roledescription")).toBe("Number field")
  expect(visible.getAttribute("aria-labelledby")).toBe(root.querySelector("label")!.id)
  expect(visible.getAttribute("aria-invalid")).toBe("true")
  expect(visible.placeholder).toBe("Amount")
  expect(visible.required).toBe(true)
  expect(hidden.type).toBe("number")
  expect(hidden.getAttribute("aria-hidden")).toBe("true")
  expect(hidden.name).toBe("amount")
  expect([hidden.min, hidden.max, hidden.step]).toEqual(["0", "10", "2"])
  visible.focus()
  const input = write(visible, "5")
  await expect.poll(() => hidden.valueAsNumber).toBe(5)
  expect(committed).not.toHaveBeenCalled()
  expect(changed.mock.calls[0][1]).toMatchObject({ reason: "input-change", trigger: undefined })
  expect(changed.mock.calls[0][1].event).toBe(input)
  let blur: FocusEvent | undefined
  visible.addEventListener("focusout", event => { blur = event }, { once: true })
  visible.blur()
  expect(committed).toHaveBeenLastCalledWith(5, { reason: "input-blur", event: blur })
  expect(committed.mock.calls[0][1].event).toBe(blur)
  visible.focus()
  write(visible, "99")
  await expect.poll(() => hidden.valueAsNumber).toBe(10)
  visible.blur()
  await expect.poll(() => visible.value).toBe("10")
  expect(committed).toHaveBeenLastCalledWith(10, expect.objectContaining({ reason: "input-blur" }))
})

test("NumberField hidden setter does not commit until blur and honors cancel and readonly", async () => {
  const changed = vi.fn()
  const committed = vi.fn()
  const blocked = vi.fn()
  const root = render(<>
    <label>Wrapped<NumberField.Root snapOnStep min={0} max={10} step={2} defaultValue={2}
      onValueChange={(next, details) => { changed(next, details); if (next === 8) details.cancel() }}
      onValueCommitted={committed}><NumberField.Input /></NumberField.Root></label>
    <NumberField.Root readOnly onValueChange={blocked}><NumberField.Input aria-label="Readonly" /></NumberField.Root>
    <span id="numeric-reference">Off</span>
    <NumberField.Root disabled onValueChange={blocked}><NumberField.Input aria-labelledby="numeric-reference" /></NumberField.Root>
  </>)
  const [visible, hidden, ro, roHidden, off, offHidden] = root.querySelectorAll("input")
  expect(visible.labels?.[0]?.textContent).toBe("Wrapped")
  expect(ro.getAttribute("aria-label")).toBe("Readonly")
  expect(off.getAttribute("aria-labelledby")).toBe("numeric-reference")
  const event = write(hidden, "5")
  await expect.poll(() => hidden.valueAsNumber).toBe(5)
  expect(changed.mock.calls[0][1]).toMatchObject({ reason: "none", trigger: undefined })
  expect(changed.mock.calls[0][1].event).toBe(event)
  expect(committed).not.toHaveBeenCalled()
  visible.focus()
  visible.blur()
  expect(committed).toHaveBeenCalledExactlyOnceWith(5, expect.objectContaining({ reason: "input-blur" }))
  write(hidden, "8")
  expect(hidden.valueAsNumber).toBe(5)
  expect(blocked).not.toHaveBeenCalled()
  expect(ro.readOnly && roHidden.readOnly && off.disabled && offHidden.disabled).toBe(true)
  write(roHidden, "4")
  write(offHidden, "4")
  expect(blocked).not.toHaveBeenCalled()
})

test.each(["readOnly", "disabled"] as const)("NumberField %s visible input processing differs from hidden autofill guard", flag => {
  const changed = vi.fn()
  const root = render(<NumberField.Root {...{ [flag]: true }} defaultValue={2} onValueChange={changed}><NumberField.Input /></NumberField.Root>)
  write(root.querySelector("input")!, "4")
  expect(changed).toHaveBeenCalledExactlyOnceWith(4, expect.objectContaining({ reason: "input-change" }))
})

test.each([false, true])("Slider range setter snaps clamps and commits immediately (controlled=%s)", async controlled => {
  const changed = vi.fn()
  const committed = vi.fn()
  function Example() {
    const [value, setValue] = useState(2)
    return <Field.Root><Field.Label>Volume</Field.Label>
      <Slider.Root min={0} max={10} step={2} name="volume" {...(controlled ? { value } : { defaultValue: 2 })}
        onValueChange={(next, details) => { changed(next, details); if (next === 8) details.cancel(); else setValue(next) }}
        onValueCommitted={committed}>
        <Slider.Control><Slider.Track><Slider.Indicator /></Slider.Track><Slider.Thumb /></Slider.Control>
      </Slider.Root>
    </Field.Root>
  }
  const root = render(<Example />)
  const input = root.querySelector('input[type="range"]') as HTMLInputElement
  expect(input.closest('[role=group]')!.getAttribute("aria-labelledby")).toBe(root.querySelector("label")!.id)
  expect(input.getAttribute("aria-labelledby")).toBe(root.querySelector("label")!.id)
  expect([input.min, input.max, input.step, input.name]).toEqual(["0", "10", "2", "volume"])
  const event = write(input, "5")
  await expect.poll(() => input.getAttribute("aria-valuenow")).toBe("6")
  expect(changed.mock.calls[0][1]).toMatchObject({ reason: "input-change", activeThumbIndex: 0, trigger: undefined })
  expect(changed.mock.calls[0][1].event).not.toBe(event)
  expect(changed.mock.calls[0][1].event.target).toEqual({ value: 6, name: "volume" })
  expect(committed).toHaveBeenCalledExactlyOnceWith(6, { reason: "input-change", event })
  expect(committed.mock.calls[0][1].event).toBe(event)
  write(input, "8")
  expect(input.value).toBe("6")
  expect(committed).toHaveBeenCalledOnce()
  write(input, "99")
  await expect.poll(() => input.getAttribute("aria-valuenow")).toBe("10")
  expect(committed).toHaveBeenCalledTimes(2)
  write(input, "10")
  expect(changed.mock.calls.map(call => call[0])).toEqual([6, 8, 10])
})

test("Slider groups thumb inputs; keyboard honors minimum gap and uses original event on commit", async () => {
  const committed = vi.fn()
  const root = render(<Slider.Root defaultValue={[2, 8]} min={0} max={10} step={2} minStepsBetweenValues={2} onValueCommitted={committed}>
    <Slider.Control><Slider.Thumb aria-label="Low" /><Slider.Thumb aria-labelledby="upper" /></Slider.Control>
    <span id="upper">High</span>
  </Slider.Root>)
  const [lower, upper] = root.querySelectorAll("input")
  expect(lower.getAttribute("aria-label")).toBe("Low")
  expect(upper.getAttribute("aria-labelledby")).toBe("upper")
  write(lower, "6")
  expect(committed).not.toHaveBeenCalled()
  expect(lower.getAttribute("aria-valuenow")).toBe("2")
  const key = new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true })
  lower.dispatchEvent(key)
  await expect.poll(() => lower.getAttribute("aria-valuenow")).toBe("4")
  expect(upper.getAttribute("aria-valuenow")).toBe("8")
  expect(committed).toHaveBeenCalledExactlyOnceWith([4, 8], { reason: "keyboard", event: key })
  expect(committed.mock.calls[0][1].event).toBe(key)
})

test("Slider disabled pointer guard does not prevent scripted range input changes", async () => {
  const changed = vi.fn()
  const root = render(<Slider.Root disabled defaultValue={2} onValueChange={changed}>
    <Slider.Control style={{ width: 100 }}><Slider.Thumb /></Slider.Control>
  </Slider.Root>)
  const input = root.querySelector("input")!
  expect(input.disabled).toBe(true)
  const control = input.parentElement!.parentElement!
  const rect = control.getBoundingClientRect()
  control.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, clientX: rect.left + 50 }))
  expect(changed).not.toHaveBeenCalled()
  write(input, "4")
  await expect.poll(() => input.getAttribute("aria-valuenow")).toBe("4")
  expect(changed).toHaveBeenCalledOnce()
})

test("NumberField keyboard steps snap and commit immediately", async () => {
  const changed = vi.fn()
  const committed = vi.fn()
  const root = render(<NumberField.Root snapOnStep min={0} max={10} step={2} defaultValue={5}
    onValueChange={changed} onValueCommitted={committed}><NumberField.Input /></NumberField.Root>)
  const [visible, hidden] = root.querySelectorAll("input")
  expect(hidden.valueAsNumber).toBe(5)
  visible.focus()
  const event = new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true, cancelable: true })
  visible.dispatchEvent(event)
  await expect.poll(() => hidden.valueAsNumber).toBe(6)
  expect(changed.mock.calls[0][1]).toMatchObject({ reason: "keyboard", trigger: undefined })
  expect(changed.mock.calls[0][1].event).toBe(event)
  expect(committed).toHaveBeenCalledExactlyOnceWith(6, { reason: "keyboard", event })
})

test("Slider single thumb can take a native wrapping label", () => {
  const root = render(<Slider.Root>
    <Slider.Control><label>Volume<Slider.Thumb /></label></Slider.Control>
  </Slider.Root>)
  const input = root.querySelector("input")!
  expect(input.labels?.[0]?.textContent).toBe("Volume")
  expect(input.closest("[data-index]")?.getAttribute("data-index")).toBe("0")
  expect(input.getAttribute("aria-orientation")).toBe("horizontal")
})
