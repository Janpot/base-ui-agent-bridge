import { Button } from "@base-ui/react/button"
import { Checkbox } from "@base-ui/react/checkbox"
import { CheckboxGroup } from "@base-ui/react/checkbox-group"
import { Field } from "@base-ui/react/field"
import { Radio } from "@base-ui/react/radio"
import { RadioGroup } from "@base-ui/react/radio-group"
import { Switch } from "@base-ui/react/switch"
import { Toggle } from "@base-ui/react/toggle"
import { ToggleGroup } from "@base-ui/react/toggle-group"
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

function click(element: Element) {
  const event = new PointerEvent("click", { bubbles: true, cancelable: true })
  element.dispatchEvent(event)
  return event
}

test.each([
  { name: "Checkbox", Part: Checkbox.Root, role: "checkbox" },
  { name: "Switch", Part: Switch.Root, role: "switch" },
])("$name projects a native checkbox and forwards root clicks as new events", async ({ Part, role }) => {
  const changed = vi.fn()
  const root = render(<label><Part name="setting" value="yes" uncheckedValue="no" required onCheckedChange={changed} />Setting</label>)
  const visible = root.querySelector<HTMLElement>(`[role="${role}"]`)!
  const hidden = root.querySelector<HTMLInputElement>('input[type=checkbox]')!
  const wrap = root.querySelector("label")!
  expect(visible.getAttribute("aria-labelledby")).toBe(wrap.id)
  expect(hidden.getAttribute("aria-hidden")).toBe("true")
  expect(hidden.tabIndex).toBe(-1)
  expect(visible.id).toBeTruthy()
  expect(hidden.id).toBeTruthy()
  expect(hidden.required).toBe(true)
  expect(root.querySelector<HTMLInputElement>('input[type=hidden]')?.value).toBe("no")
  expect(visible.hasAttribute("data-unchecked")).toBe(true)
  const original = click(visible)
  await expect.poll(() => visible.getAttribute("aria-checked")).toBe("true")
  expect(visible.hasAttribute("data-checked")).toBe(true)
  expect(hidden.checked).toBe(true)
  expect(hidden.value).toBe("yes")
  expect(changed.mock.calls[0]).toEqual([true, expect.objectContaining({ reason: "none", trigger: undefined })])
  expect(changed.mock.calls[0][1].event).not.toBe(original)
  expect(changed.mock.calls[0][1].event.target).toBe(hidden)
  const direct = click(hidden)
  await expect.poll(() => visible.getAttribute("aria-checked")).toBe("false")
  expect(changed.mock.calls[1][1].event).toBe(direct)
})

test.each([
  { name: "Checkbox", Part: Checkbox.Root, role: "checkbox" },
  { name: "Switch", Part: Switch.Root, role: "switch" },
])("$name supports controlled updates and rejects canceled or readonly changes", async ({ Part, role }) => {
  const changed = vi.fn()
  const blocked = vi.fn()
  function Example() {
    const [checked, setChecked] = useState(false)
    return <>
      <Field.Root><Field.Label>Field name</Field.Label><Part checked={checked} onCheckedChange={next => setChecked(next)} /></Field.Root>
      <Part aria-label="Veto" onCheckedChange={(next, details) => { changed(next); details.cancel() }} />
      <span id="choice-name">External</span>
      <Part readOnly aria-labelledby="choice-name" onCheckedChange={blocked} />
      <Part disabled onCheckedChange={blocked} />
    </>
  }
  const root = render(<Example />)
  const [controlled, veto, readonly, disabled] = root.querySelectorAll<HTMLElement>(`[role="${role}"]`)
  expect(controlled.getAttribute("aria-labelledby")).toBe(root.querySelector("label")!.id)
  expect(veto.getAttribute("aria-label")).toBe("Veto")
  controlled.click()
  await expect.poll(() => controlled.getAttribute("aria-checked")).toBe("true")
  veto.click()
  readonly.click()
  disabled.click()
  root.querySelectorAll<HTMLInputElement>("input")[2].click()
  expect(changed).toHaveBeenCalledExactlyOnceWith(true)
  expect(veto.getAttribute("aria-checked")).toBe("false")
  expect(root.querySelectorAll<HTMLInputElement>("input")[1].checked).toBe(false)
  expect(readonly.getAttribute("aria-readonly")).toBe("true")
  expect(readonly.getAttribute("aria-labelledby")).toBe("choice-name")
  expect(disabled.getAttribute("aria-disabled")).toBe("true")
  expect(blocked).not.toHaveBeenCalled()
})

test.each([false, true])("CheckboxGroup projects selected values in children (controlled=%s)", async controlled => {
  const changed = vi.fn()
  const childChanged = vi.fn()
  function Example() {
    const [value, setValue] = useState<string[]>([])
    return <Field.Root><Field.Label>Choices</Field.Label>
      <CheckboxGroup {...(controlled ? { value } : { defaultValue: [] })} onValueChange={(next, details) => {
        changed(next, details)
        if (next.includes("b")) details.cancel()
        else setValue(next)
      }}>
        <label><Checkbox.Root value="a" onCheckedChange={childChanged} />Alpha</label>
        <label><Checkbox.Root value="b" onCheckedChange={childChanged} />Beta</label>
        <Checkbox.Root indeterminate />
      </CheckboxGroup>
    </Field.Root>
  }
  const root = render(<Example />)
  const group = root.querySelector('[role=group]')!
  expect(group.getAttribute("aria-labelledby")).toBe(root.querySelector("label")!.id)
  const [a, b, mixed] = group.querySelectorAll<HTMLElement>('[role=checkbox]')
  expect(mixed.getAttribute("aria-checked")).toBe("mixed")
  expect(mixed.hasAttribute("data-indeterminate")).toBe(true)
  a.click()
  await expect.poll(() => a.getAttribute("aria-checked")).toBe("true")
  b.click()
  expect(b.getAttribute("aria-checked")).toBe("false")
  expect(changed.mock.calls.map(call => call[0])).toEqual([["a"], ["a", "b"]])
  expect(changed.mock.calls[0][1]).toBe(childChanged.mock.calls[0][1])
  expect([...group.querySelectorAll<HTMLInputElement>("input:checked")].map(input => input.value)).toEqual(["a"])
})

test.each([false, true])("RadioGroup reads inputs, handles activation and honors veto (controlled=%s)", async controlled => {
  const changed = vi.fn()
  function Example() {
    const [value, setValue] = useState("a")
    return <Field.Root><Field.Label>Choice</Field.Label>
      <RadioGroup {...(controlled ? { value } : { defaultValue: "a" })} name="choice" required onValueChange={(next, details) => {
        changed(next, details)
        if (next === "c") details.cancel()
        else setValue(next)
      }}>
        <label><Radio.Root value="a" />Alpha</label>
        <Radio.Root value="b" aria-label="Beta" />
        <Radio.Root value="c" aria-labelledby="radio-c" /><span id="radio-c">Gamma</span>
        <Radio.Root value="d" disabled />
      </RadioGroup>
    </Field.Root>
  }
  const root = render(<Example />)
  const group = root.querySelector('[role=radiogroup]')!
  const [a, b, c, d] = group.querySelectorAll<HTMLElement>('[role=radio]')
  const [ai, bi, ci] = group.querySelectorAll<HTMLInputElement>("input")
  expect(group.getAttribute("aria-labelledby")).toBe(root.querySelector("label")!.id)
  expect(group.getAttribute("aria-required")).toBe("true")
  expect(a.getAttribute("aria-labelledby")).toBe(root.querySelector("label")!.id)
  expect([...ai.labels!].map(label => label.textContent)).toEqual(["Choice", "Alpha"])
  expect(b.getAttribute("aria-label")).toBe("Beta")
  expect(c.getAttribute("aria-labelledby")).toBe("radio-c")
  expect(ai.checked).toBe(true)
  expect(bi.name).toBe("choice")
  expect(bi.getAttribute("aria-hidden")).toBe("true")
  const original = click(b)
  await expect.poll(() => bi.checked).toBe(true)
  expect(b.getAttribute("aria-checked")).toBe("true")
  expect(b.hasAttribute("data-checked")).toBe(true)
  expect(bi.value).toBe("b")
  expect(ai.checked).toBe(false)
  expect(changed.mock.calls[0][1]).toMatchObject({ reason: "none", trigger: undefined })
  expect(changed.mock.calls[0][1].event).not.toBe(original)
  expect(changed.mock.calls[0][1].event.target).toBe(bi)
  const direct = click(ci)
  expect(changed.mock.calls[1][1].event).toBe(direct)
  expect(ci.checked).toBe(false)
  expect(b.getAttribute("aria-checked")).toBe("true")
  b.click()
  d.click()
  expect(changed.mock.calls.map(call => call[0])).toEqual(["b", "c"])
})

test("RadioGroup readonly blocks root and hidden-input callbacks", () => {
  const changed = vi.fn()
  const root = render(<RadioGroup readOnly defaultValue="a" onValueChange={changed}>
    <Radio.Root value="a" /><Radio.Root value="b" />
  </RadioGroup>)
  const group = root.querySelector('[role=radiogroup]')!
  expect(group.getAttribute("aria-readonly")).toBe("true")
  group.querySelectorAll<HTMLElement>('[role=radio]')[1].click()
  group.querySelectorAll("input")[1].click()
  expect(changed).not.toHaveBeenCalled()
  expect(group.querySelector('[aria-checked=true]')).toBe(group.querySelector('[role=radio]'))
})

test.each([false, true])("Toggle and ToggleGroup use exact click event and no value attribute (controlled=%s)", async controlled => {
  const pressed = vi.fn()
  const groupChanged = vi.fn()
  const childChanged = vi.fn()
  function Example() {
    const [single, setSingle] = useState(false)
    const [group, setGroup] = useState<string[]>([])
    return <>
      <Toggle {...(controlled ? { pressed: single } : { defaultPressed: false })} onPressedChange={(next, details) => {
        pressed(next, details)
        setSingle(next)
      }}>Standalone</Toggle>
      <ToggleGroup {...(controlled ? { value: group } : { defaultValue: [] })} onValueChange={(next, details) => {
        groupChanged(next, details)
        if (next.includes("key-b")) details.cancel()
        else setGroup(next)
      }}>
        <Toggle value="key-a" onPressedChange={childChanged}>Alpha</Toggle>
        <Toggle value="key-b">Beta</Toggle>
        <Toggle disabled value="key-c">Off</Toggle>
      </ToggleGroup>
    </>
  }
  const root = render(<Example />)
  const group = root.querySelector('[role=group]')!
  const [single, a, b, off] = root.querySelectorAll("button")
  single.click()
  await expect.poll(() => single.getAttribute("aria-pressed")).toBe("true")
  expect(pressed).toHaveBeenCalledOnce()
  expect(a.getAttribute("value")).toBeNull()
  expect(a.closest('[role=group]')).toBe(group)
  const event = click(a)
  await expect.poll(() => a.getAttribute("aria-pressed")).toBe("true")
  expect(a.hasAttribute("data-pressed")).toBe(true)
  expect(groupChanged.mock.calls[0][1]).toBe(childChanged.mock.calls[0][1])
  expect(groupChanged.mock.calls[0][1]).toMatchObject({ reason: "none", trigger: undefined })
  expect(groupChanged.mock.calls[0][1].event).toBe(event)
  b.click()
  off.click()
  expect(b.getAttribute("aria-pressed")).toBe("false")
  expect(groupChanged.mock.calls.map(call => call[0])).toEqual([["key-a"], ["key-b"]])
})

test("Button has native naming and forwards click; disabled variants ignore activation", () => {
  const clicked = vi.fn()
  const blocked = vi.fn()
  const root = render(<>
    <label>Wrapped<Button onClick={clicked} /></label>
    <Button disabled onClick={blocked}>Off</Button>
    <Button disabled focusableWhenDisabled onClick={blocked}>Focusable off</Button>
    <Button nativeButton={false} render={<div />} aria-label="Explicit" />
    <Button aria-labelledby="button-name" /><span id="button-name">Reference</span>
  </>)
  const [wrapped, off, focusable, referenced] = root.querySelectorAll("button")
  const custom = root.querySelector('[role=button]')!
  expect(wrapped.labels?.[0]?.textContent).toBe("Wrapped")
  expect(custom.getAttribute("aria-label")).toBe("Explicit")
  expect(referenced.getAttribute("aria-labelledby")).toBe("button-name")
  const event = click(wrapped)
  expect(clicked).toHaveBeenCalledOnce()
  expect(clicked.mock.calls[0][0].nativeEvent).toBe(event)
  expect(off.disabled).toBe(true)
  expect(focusable.getAttribute("aria-disabled")).toBe("true")
  off.click()
  focusable.click()
  expect(blocked).not.toHaveBeenCalled()
})

test("CheckboxGroup parent is mixed and toggles registered children without submitting a parent value", async () => {
  const changed = vi.fn()
  const root = render(<CheckboxGroup allValues={["a", "b"]} defaultValue={["a"]} onValueChange={changed}>
    <Checkbox.Root parent name="all" aria-label="All" />
    <Checkbox.Root value="a" name="choices" />
    <Checkbox.Root value="b" name="choices" />
  </CheckboxGroup>)
  const [all, a, b] = root.querySelectorAll<HTMLElement>("[role=checkbox]")
  expect(all.getAttribute("aria-checked")).toBe("mixed")
  expect(root.querySelector<HTMLInputElement>("input")!.indeterminate).toBe(true)
  expect(root.querySelector<HTMLInputElement>("input")!.name).toBe("")
  all.click()
  await expect.poll(() => all.getAttribute("aria-checked")).toBe("true")
  expect(a.getAttribute("aria-checked")).toBe("true")
  expect(b.getAttribute("aria-checked")).toBe("true")
  expect(changed.mock.calls[0][0]).toEqual(["a", "b"])
})

test("Radio wrapping label names a standalone radio; without a group it has no selection setter", () => {
  const root = render(<label><Radio.Root value="a" />Alpha</label>)
  const radio = root.querySelector<HTMLElement>("[role=radio]")!
  expect(radio.getAttribute("aria-labelledby")).toBe(root.querySelector("label")!.id)
  radio.click()
  expect(radio.getAttribute("aria-checked")).toBe("false")
})

test("ToggleGroup registers explicit names and a disabled group blocks its toggles", () => {
  const changed = vi.fn()
  const root = render(<>
    <ToggleGroup aria-label="Modes"><Toggle aria-label="One" /></ToggleGroup>
    <span id="toggle-ext">Disabled modes</span>
    <ToggleGroup aria-labelledby="toggle-ext" disabled orientation="vertical" multiple onValueChange={changed}>
      <Toggle value="one" aria-labelledby="toggle-ext" />
    </ToggleGroup>
  </>)
  const [on, off] = root.querySelectorAll("[role=group]")
  expect(on.getAttribute("aria-label")).toBe("Modes")
  expect(off.getAttribute("aria-labelledby")).toBe("toggle-ext")
  expect(off.getAttribute("data-orientation")).toBe("vertical")
  expect(off.hasAttribute("data-multiple") && off.hasAttribute("data-disabled")).toBe(true)
  const button = off.querySelector("button")!
  expect(button.getAttribute("aria-labelledby")).toBe("toggle-ext")
  expect(button.disabled || button.getAttribute("aria-disabled") === "true").toBe(true)
  button.click()
  expect(changed).not.toHaveBeenCalled()
})

test("CSS-hidden Button can still be clicked by script", () => {
  const clicked = vi.fn()
  const root = render(<div hidden><Button onClick={clicked}>Hidden</Button></div>)
  const button = root.querySelector("button")!
  expect(button.getClientRects()).toHaveLength(0)
  button.click()
  expect(clicked).toHaveBeenCalledOnce()
})

test("Toggle veto preserves its pressed state and prevents group change", () => {
  const groupChanged = vi.fn()
  const pressed = vi.fn()
  const root = render(<ToggleGroup defaultValue={[]} onValueChange={groupChanged}>
    <label>Wrapped<Toggle value="key" onPressedChange={(next, details) => { pressed(next, details); details.cancel() }} /></label>
  </ToggleGroup>)
  const button = root.querySelector("button")!
  expect(button.labels?.[0]?.textContent).toBe("Wrapped")
  const event = click(button)
  expect(pressed).toHaveBeenCalledExactlyOnceWith(true, expect.objectContaining({ reason: "none", trigger: undefined }))
  expect(pressed.mock.calls[0][1].event).toBe(event)
  expect(groupChanged).not.toHaveBeenCalled()
  expect(button.getAttribute("aria-pressed")).toBe("false")
})

test.each([
  { name: "Checkbox", Part: Checkbox.Root, role: "checkbox" },
  { name: "Switch", Part: Switch.Root, role: "switch" },
])("$name disabled input suppresses click() but a directly dispatched click still activates", async ({ Part, role }) => {
  const changed = vi.fn()
  const root = render(<Part disabled onCheckedChange={changed} />)
  const visible = root.querySelector<HTMLElement>(`[role="${role}"]`)!
  const input = root.querySelector("input")!
  expect(input.disabled).toBe(true)
  input.click()
  expect(changed).not.toHaveBeenCalled()
  const event = click(input)
  await expect.poll(() => visible.getAttribute("aria-checked")).toBe("true")
  expect(changed.mock.calls[0][1].event).toBe(event)
})

test("Radio disabled input guards directly dispatched activation", () => {
  const changed = vi.fn()
  const root = render(<RadioGroup defaultValue="a" onValueChange={changed}>
    <Radio.Root value="a" /><Radio.Root value="b" disabled />
  </RadioGroup>)
  const [, input] = root.querySelectorAll("input")
  expect(input.disabled).toBe(true)
  click(input)
  expect(changed).not.toHaveBeenCalled()
  expect(root.querySelectorAll("[role=radio]")[1].getAttribute("aria-checked")).toBe("false")
})
