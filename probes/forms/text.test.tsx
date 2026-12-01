import { Field } from "@base-ui/react/field"
import { Fieldset } from "@base-ui/react/fieldset"
import { Input } from "@base-ui/react/input"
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
  const event = new InputEvent("input", { bubbles: true, cancelable: true })
  input.dispatchEvent(event)
  return event
}

test("Field links control label description and error; Fieldset links its div legend", async () => {
  const root = render(
    <Fieldset.Root>
      <Fieldset.Legend>Profile</Fieldset.Legend>
      <Field.Root invalid name="nickname">
        <Field.Label>Nickname</Field.Label>
        <Input defaultValue="old" required placeholder="Enter nickname" />
        <Field.Description>Public</Field.Description>
        <Field.Error match>Too short</Field.Error>
      </Field.Root>
      <Field.Root><Field.Control /></Field.Root>
    </Fieldset.Root>,
  )
  const fieldset = root.querySelector("fieldset")!
  const legend = document.getElementById(fieldset.getAttribute("aria-labelledby")!)!
  expect(legend.tagName).toBe("DIV")
  expect(legend.textContent).toBe("Profile")
  const input = root.querySelector("input")!
  const label = root.querySelector("label")!
  expect(label.htmlFor).toBe(input.id)
  expect(input.getAttribute("aria-labelledby")).toBe(label.id)
  await expect.poll(() => input.getAttribute("aria-describedby")!.split(" ").map(id => document.getElementById(id)?.textContent))
    .toEqual(["Public", "Too short"])
  expect(input.getAttribute("aria-invalid")).toBe("true")
  expect(input.hasAttribute("data-invalid")).toBe(true)
  expect(input.closest("div[data-invalid]")).not.toBeNull()
  expect(input.required).toBe(true)
  expect(input.name).toBe("nickname")
  expect(input.value).toBe("old")
  expect(input.placeholder).toBe("Enter nickname")
  expect(root.querySelectorAll("input")).toHaveLength(2)
})

test("Input exposes native wrapping label and explicit ARIA labelling", () => {
  const root = render(<>
    <label>Wrapped<Input /></label>
    <Input aria-label="Explicit" />
    <span id="external-text">External</span>
    <Input aria-labelledby="external-text" />
  </>)
  const [wrapped, named, referenced] = root.querySelectorAll("input")
  expect(wrapped.labels?.[0]?.textContent).toBe("Wrapped")
  expect(named.getAttribute("aria-label")).toBe("Explicit")
  expect(referenced.getAttribute("aria-labelledby")).toBe("external-text")
})

test.each([false, true])("Input setter plus input event updates state (controlled=%s)", async controlled => {
  const changed = vi.fn()
  function Example() {
    const [value, setValue] = useState("old")
    return <Input {...(controlled ? { value } : { defaultValue: "old" })} onValueChange={(next, details) => {
      changed(next, details)
      setValue(next)
    }} />
  }
  const input = render(<Example />).querySelector("input")!
  input.value = "tracked"
  input.dispatchEvent(new Event("input", { bubbles: true }))
  expect(changed).not.toHaveBeenCalled()
  const event = write(input, "next")
  await expect.poll(() => input.value).toBe("next")
  expect(changed).toHaveBeenCalledExactlyOnceWith("next", expect.objectContaining({ reason: "none", trigger: undefined }))
  expect(changed.mock.calls[0][1].event).toBe(event)
})

test("Field.Control cancellation keeps an uncontrolled input edit; scripted input bypasses readonly and disabled", () => {
  const canceled = vi.fn()
  const readonly = vi.fn()
  const disabled = vi.fn()
  const root = render(<>
    <Field.Root validationMode="onChange" validate={canceled}>
      <Field.Control defaultValue="old" onValueChange={(_, details) => details.cancel()} />
    </Field.Root>
    <Input readOnly onValueChange={readonly} />
    <Fieldset.Root disabled><Fieldset.Legend>Off</Fieldset.Legend><Input onValueChange={disabled} /></Fieldset.Root>
  </>)
  const [input, ro, off] = root.querySelectorAll("input")
  write(input, "next")
  expect(input.value).toBe("next")
  expect(canceled).not.toHaveBeenCalled()
  expect(ro.readOnly).toBe(true)
  expect(off.matches(":disabled")).toBe(true)
  write(ro, "next")
  write(off, "next")
  expect(readonly).toHaveBeenCalledOnce()
  expect(disabled).toHaveBeenCalledOnce()
})

test("Field actionsRef validates; disabled Field propagates to native input", () => {
  const actionsRef = { current: null } as { current: Field.Root.Actions | null }
  const validate = vi.fn(() => "Invalid")
  const root = render(<>
    <Field.Root actionsRef={actionsRef} validate={validate}><Field.Control defaultValue="bad" /></Field.Root>
    <Field.Root disabled><Field.Control /></Field.Root>
  </>)
  expect(Object.keys(actionsRef.current!)).toEqual(["validate"])
  actionsRef.current!.validate()
  expect(validate).toHaveBeenCalledWith("bad", expect.anything())
  expect(root.querySelectorAll("input")[1].disabled).toBe(true)
})

test("Input controlled value restores if consumer declines the callback", () => {
  const changed = vi.fn()
  const input = render(<Input value="old" onValueChange={changed} />).querySelector("input")!
  const event = write(input, "next")
  expect(changed).toHaveBeenCalledExactlyOnceWith("next", expect.objectContaining({ event }))
  expect(event.isTrusted).toBe(false)
  expect(input.value).toBe("old")
})
