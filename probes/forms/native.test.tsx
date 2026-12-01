import { useState, type ChangeEvent } from "react"
import { describe, expect, test, vi } from "vitest"
import { get, mount } from "../overlays/dom"

type Mode = "controlled" | "uncontrolled"
type Gate = "enabled" | "disabled" | "readonly"
const modes = ["controlled", "uncontrolled"] as const
const gates = ["enabled", "disabled", "readonly"] as const

function ValueControl({ kind, mode, gate, changed }: {
  kind: "textarea" | "select"
  mode: Mode
  gate: Gate
  changed: (value: string) => void
}) {
  const [value, setValue] = useState("first")
  const props = {
    ...(mode === "controlled" ? { value } : { defaultValue: "first" }),
    disabled: gate === "disabled",
    onChange(event: ChangeEvent<HTMLTextAreaElement | HTMLSelectElement>) {
      const next = event.currentTarget.value
      changed(next)
      setValue(next)
    },
  }
  return <>
    {kind === "textarea"
      ? <textarea {...props} readOnly={gate === "readonly"} />
      : <select {...props}><option value="first">First</option><option value="second">Second</option></select>}
    <output>{value}</output>
  </>
}

function Checkbox({ mode, gate, changed, initiallyChecked = false }: {
  mode: Mode
  gate: Gate
  changed: (checked: boolean) => void
  initiallyChecked?: boolean
}) {
  const [checked, setChecked] = useState(initiallyChecked)
  return <input type="checkbox" disabled={gate === "disabled"} readOnly={gate === "readonly"}
    {...(mode === "controlled" ? { checked } : { defaultChecked: initiallyChecked })}
    onChange={(event) => {
      changed(event.currentTarget.checked)
      setChecked(event.currentTarget.checked)
    }} />
}

function Radios({ mode, gate, changed }: {
  mode: Mode
  gate: Gate
  changed: (id: string, checked: boolean) => void
}) {
  const [selected, setSelected] = useState({ first: "a1", second: "b1", unnamedA: "", unnamedB: "" })
  function radio(id: string, group: keyof typeof selected, form?: string) {
    const checked = selected[group] === id
    return <input id={id} type="radio" name={group.startsWith("unnamed") ? undefined : "choice"}
      form={form} value={id} disabled={id === "a2" && gate === "disabled"}
      readOnly={id === "a2" && gate === "readonly"}
      {...(mode === "controlled" ? { checked } : { defaultChecked: id === "a1" || id === "b1" })}
      onChange={(event) => {
        changed(id, event.currentTarget.checked)
        setSelected((previous) => ({ ...previous, [group]: id }))
      }} />
  }
  return <>
    <form id="probe-form-a">{radio("a1", "first")}{radio("a2", "first")}</form>
    <form id="probe-form-b">{radio("b1", "second")}{radio("b2", "second")}</form>
    {radio("external", "first", "probe-form-a")}
    {radio("unnamed-a", "unnamedA")}{radio("unnamed-b", "unnamedB")}
  </>
}

function checkboxState(input: HTMLInputElement) {
  return { checked: input.checked, indeterminate: input.indeterminate, ariaChecked: input.getAttribute("aria-checked") }
}

describe.each(modes)("native React controls (%s)", (mode) => {
  test.each(gates)("textarea prototype setter + input (%s)", (gate) => {
    const changed = vi.fn()
    const root = mount(<ValueControl kind="textarea" mode={mode} gate={gate} changed={changed} />)
    const textarea = root.querySelector("textarea")!
    expect(textarea.value).toBe("first")
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(textarea, "second")
    textarea.dispatchEvent(new Event("input", { bubbles: true }))
    expect(changed).toHaveBeenCalledExactlyOnceWith("second")
    expect(textarea.value).toBe("second")
    expect(get(root, "output").textContent).toBe("second")
  })

  test.each([
    ["prototype + change", "enabled", "change", true],
    ["prototype + input", "enabled", "input", false],
    ["assignment + change", "enabled", "change", true],
    ["prototype + change", "disabled", "change", true],
    ["prototype + change", "readonly", "change", true],
  ] as const)("single select %s (%s)", (method, gate, event, fires) => {
    const changed = vi.fn()
    const root = mount(<ValueControl kind="select" mode={mode} gate={gate} changed={changed} />)
    const select = root.querySelector("select")!
    if (gate === "readonly") {
      select.setAttribute("readonly", "")
      select.setAttribute("aria-readonly", "true")
      expect(select).not.toHaveProperty("readOnly")
    }
    expect(select.value).toBe("first")
    if (method === "assignment + change") select.value = "second"
    else Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(select, "second")
    select.dispatchEvent(new Event(event, { bubbles: true }))
    if (fires) expect(changed).toHaveBeenCalledExactlyOnceWith("second")
    else expect(changed).not.toHaveBeenCalled()
    expect(select.value).toBe("second")
    expect(select.selectedOptions[0].textContent).toBe("Second")
    expect(get(root, "output").textContent).toBe(fires ? "second" : "first")
  })

  test.each(gates)("checkbox click and property readback (%s)", (gate) => {
    const changed = vi.fn()
    const input = mount(<Checkbox mode={mode} gate={gate} changed={changed} />).querySelector("input")!
    expect(checkboxState(input)).toEqual({ checked: false, indeterminate: false, ariaChecked: null })
    input.click()
    const checked = gate !== "disabled"
    if (checked) expect(changed).toHaveBeenCalledExactlyOnceWith(true)
    else expect(changed).not.toHaveBeenCalled()
    expect(checkboxState(input)).toEqual({ checked, indeterminate: false, ariaChecked: null })
  })

  test.each([false, true])("checkbox click clears indeterminate and toggles underlying checked=%s", (checked) => {
    const changed = vi.fn()
    const root = mount(<Checkbox mode={mode} gate="enabled" initiallyChecked={checked} changed={changed} />)
    const input = root.querySelector("input")!
    input.indeterminate = true
    input.setAttribute("aria-checked", "mixed")
    expect(checkboxState(input)).toEqual({ checked, indeterminate: true, ariaChecked: "mixed" })
    input.click()
    expect(changed).toHaveBeenCalledExactlyOnceWith(!checked)
    expect(checkboxState(input)).toEqual({ checked: !checked, indeterminate: false, ariaChecked: "mixed" })
  })

  test.each(gates)("radio click selects the member or respects disabled (%s)", (gate) => {
    const changed = vi.fn()
    const root = mount(<Radios mode={mode} gate={gate} changed={changed} />)
    const [first, second] = root.querySelectorAll<HTMLInputElement>("#a1, #a2")
    expect([first.checked, second.checked]).toEqual([true, false])
    second.click()
    if (gate === "disabled") expect(changed).not.toHaveBeenCalled()
    else expect(changed).toHaveBeenCalledExactlyOnceWith("a2", true)
    expect([first.checked, second.checked]).toEqual(gate === "disabled" ? [true, false] : [false, true])
  })

  test("radio ownership separates forms, includes external members and keeps unnamed radios independent", () => {
    const changed = vi.fn()
    const root = mount(<Radios mode={mode} gate="enabled" changed={changed} />)
    const [a1, a2, b1, b2, external, unnamedA, unnamedB] = root.querySelectorAll("input")
    expect([a1.name, b1.name, external.name, unnamedA.name, unnamedB.name]).toEqual(["choice", "choice", "choice", "", ""])
    expect(a1.form?.id).toBe("probe-form-a")
    expect(b1.form?.id).toBe("probe-form-b")
    expect(external.closest("form")).toBeNull()
    expect(external.form).toBe(a1.form)
    expect([a1.checked, a2.checked, b1.checked, b2.checked, external.checked, unnamedA.checked, unnamedB.checked])
      .toEqual([true, false, true, false, false, false, false])

    a2.click()
    expect([a1.checked, a2.checked, b1.checked, b2.checked, external.checked]).toEqual([false, true, true, false, false])
    external.click()
    expect([a2.checked, b1.checked, b2.checked, external.checked]).toEqual([false, true, false, true])
    b2.click()
    expect([b1.checked, b2.checked, external.checked]).toEqual([false, true, true])
    unnamedA.click()
    unnamedB.click()
    expect([unnamedA.checked, unnamedB.checked]).toEqual([true, true])
    expect(changed.mock.calls).toEqual([
      ["a2", true], ["external", true], ["b2", true], ["unnamed-a", true], ["unnamed-b", true],
    ])
  })
})
