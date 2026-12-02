import { companion, setNativeValue, task } from "../dom"
import type { Dispatch } from "../dispatch"
import * as msg from "../messages"
import type { Entry } from "../scan"
import { required, single } from "./driver"
import type { Driver } from "./driver"

const numberField = 'input[aria-roledescription="Number field"]'

// Whether the text reads as that number. Undefined when a format hides it, like a percent sign or a unit.
function displaysNumber(text: string, value: number | null) {
  const display = text.normalize("NFKC").replace(/[\p{Cf}\p{Sc}]/gu, "").trim()
    .replace(/[٠-٩۰-۹]/g, digit => String(digit.charCodeAt(0) % 16))
    .replace("−", "-").replace("٫", ",").replace(/٬/g, " ")
  if (value === null) return !display
  const dot = /^[+-]?(?:\d+|\d{1,3}(?:[, '’]\d{3})+)(?:\.\d+)?(?:e[+-]?\d+)?$/i
  const comma = /^[+-]?(?:\d+|\d{1,3}(?:[. '’]\d{3})+)(?:,\d+)?(?:e[+-]?\d+)?$/i
  if (!dot.test(display) && !comma.test(display)) return undefined
  return dot.test(display) && Number(display.replace(/[, '’]/g, "")) === value ||
    comma.test(display) && Number(display.replace(/[. '’]/g, "").replace(",", ".")) === value
}

function rootOf(input: HTMLInputElement) {
  for (let root = input.parentElement; root; root = root.parentElement) {
    const field = companion(root, "number")
    if (field?.tabIndex === -1 && field.style.clipPath === "inset(50%)" &&
      field.style.width === "1px" && field.style.height === "1px" &&
      field.style.overflow === "hidden" && field.style.position === (field.name ? "absolute" : "fixed")) return { root, field }
  }
}

function formInput(input: HTMLInputElement) {
  if (!input.id || input.type !== "text") return
  const pair = rootOf(input)
  if (!pair) return
  const { root, field } = pair
  // Base UI puts name and external form on the companion; check any explicit display association too.
  if (input.hasAttribute("name") && input.name !== field.name ||
    (input.hasAttribute("form") || !field.hasAttribute("form")) && input.form !== field.form ||
    displaysNumber(input.defaultValue, field.defaultValue === "" ? null : Number(field.defaultValue)) === false) return
  if ([...root.querySelectorAll<HTMLInputElement>(numberField)].some(other =>
    other !== input && rootOf(other)?.root === root)) return
  return field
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
  const base = entry.found.anchor.matches(numberField)
  const displayed = (fresh: Entry) => {
    if (!base) return true
    const input = fresh.found.anchor as HTMLInputElement
    return input.value === input.defaultValue && displaysNumber(input.value, arg) !== false
  }
  const status = await ctx.run(entry, action, args, fresh => {
    const field = fresh.found.parts.at(-1)!
    return {
      target: fresh.found.anchor, affected: [field], satisfied: fresh.state.value === arg && displayed(fresh),
      // NumberField's native companion accepts a number without parsing localized display text.
      run: () => setNativeValue(field, String(arg)),
    }
  })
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
    const check = await ctx.verify(entry, action, {
      before: atBound ? undefined : value, want: arg, read: () => ctx.live(entry)?.state.value,
    })
    ctx.postcondition = () => {
      check()
      const current = ctx.live(entry)!
      if (!displayed(current)) msg.fail(msg.numberDisplay(current))
    }
  }
}

export const number: Driver = {
  selector: `${numberField},input[type=number]`,
  group(el) {
    const input = el.matches(numberField) ? formInput(el as HTMLInputElement) : el as HTMLInputElement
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
