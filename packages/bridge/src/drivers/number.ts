import { companion, setNativeValue, task } from "../dom"
import type { Dispatch } from "../dispatch"
import * as msg from "../messages"
import type { Entry } from "../scan"
import { required, single } from "./driver"
import type { Driver } from "./driver"

const numberField = 'input[aria-roledescription="Number field"]'

function formInput(input: HTMLElement) {
  for (let root = input.parentElement; root; root = root.parentElement) {
    const field = companion(root, "number")
    // NumberFieldRoot renders a clipped number input immediately after its root.
    if (field?.tabIndex === -1 && field.style.clipPath === "inset(50%)" &&
      field.style.width === "1px" && field.style.height === "1px" &&
      root.querySelectorAll(numberField).length === 1) return field
  }
}

function bound(el: Element, name: string) {
  const value = el.getAttribute(name)?.trim()
  return value && Number.isFinite(Number(value)) ? Number(value) : undefined
}

export function numericBounds(el: Element) {
  return { min: bound(el, "min"), max: bound(el, "max"), step: el.getAttribute("step") === "any" ? "any" as const : bound(el, "step") }
}

export function numberOf(input: HTMLInputElement) {
  return Number.isNaN(input.valueAsNumber) ? null : input.valueAsNumber
}

async function setNumber(ctx: Dispatch, entry: Entry, action: string, args: unknown[]) {
  const arg = args[0]
  if (typeof arg !== "number" || !Number.isFinite(arg)) return msg.fail(msg.numberType(entry, arg))
  const status = await ctx.run(entry, action, args, fresh => {
    const field = fresh.found.parts.at(-1)!
    return {
      target: fresh.found.anchor, affected: [field], satisfied: fresh.state.value === arg,
      // NumberField's native companion accepts a number without parsing localized display text.
      run: () => setNativeValue(field, String(arg)),
    }
  })
  const base = entry.found.anchor.matches(numberField)
  if (status === "done" && base) {
    await task()
    await ctx.run(entry, action, args, fresh => ({
      target: fresh.found.anchor, affected: fresh.found.parts,
      run: el => el.dispatchEvent(new FocusEvent("focusout", { bubbles: true })),
    }))
  }
  ctx.writtenValue = { key: "value", expected: arg }
  if (status === "done") {
    const { value, min, max } = entry.state
    const atBound = base && (min !== undefined && value === min && arg < min || max !== undefined && value === max && arg > max)
    ctx.postcondition = await ctx.verify(entry, action, {
      before: atBound ? undefined : value, want: arg, read: () => ctx.live(entry)?.state.value,
    })
  }
}

export const number: Driver = {
  selector: `${numberField},input[type=number]`,
  group(el) {
    const input = el.matches(numberField) ? formInput(el) : el as HTMLInputElement
    if (!input) return
    return { ...single("number-input", el), parts: input === el ? [el] : [el, input] }
  },
  read({ parts }) {
    const field = parts.at(-1) as HTMLInputElement
    return { value: numberOf(field), ...numericBounds(field), required: required(field) }
  },
  gates: ({ parts }) => parts,
  actions: { setValue: setNumber },
}
