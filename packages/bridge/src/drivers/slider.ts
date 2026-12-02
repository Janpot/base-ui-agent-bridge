import { elements, setNativeValue } from "../dom"
import type { Dispatch } from "../dispatch"
import * as msg from "../messages"
import type { Entry } from "../scan"
import { same } from "../text"
import { single } from "./driver"
import type { Driver } from "./driver"
import { numberOf, numericBounds } from "./number"

const selector = "input[type=range]"
const baseThumb = `[data-index] > ${selector}[aria-orientation][aria-valuenow]`
function rootOf(el: HTMLElement) {
  const root = el.closest<HTMLElement>("[role=group][data-orientation]")
  if (root && (el.matches(baseThumb) ||
    (root.hasAttribute("data-rac") && root.id === el.getAttribute("aria-labelledby") && el.style.clipPath === "inset(50%)"))) return root
}
const valuesOf = (entry: Entry) => [entry.state.value].flat() as number[]
const asValue = (values: number[]) => values.length === 1 ? values[0] : values

async function setSlider(ctx: Dispatch, entry: Entry, action: string, args: unknown[]) {
  const asked = args[0]
  const count = entry.found.members!.length
  const proposed: unknown[] = count > 1 && Array.isArray(asked) ? asked : [asked]
  if (proposed.length !== count || !proposed.every(value => typeof value === "number" && Number.isFinite(value))) {
    return msg.fail(msg.numberType(entry, asked, count))
  }
  const want = proposed as number[]
  if (want.some((value, i) => i > 0 && value < want[i - 1])) {
    return msg.fail(`${msg.nameOf(entry)} needs slider values in ascending order.`)
  }
  const before = valuesOf(entry)
  const indices = want.map((_, i) => i)
  // Move rising thumbs from the end and falling thumbs from the start to keep them ordered.
  const order = [...indices.filter(i => want[i] > before[i]).reverse(), ...indices.filter(i => want[i] <= before[i])]
  const read = () => ctx.live(entry)?.state.value
  let next = before
  for (const index of order) {
    const status = await ctx.run(entry, action, args, fresh => {
      const members = fresh.found.members!
      if (members.length !== count) return
      const now = valuesOf(fresh)
      const satisfied = now[index] === want[index]
      if (!satisfied && !same(now, next)) msg.fail(msg.wrongTake(fresh, action, fresh.state.value, asValue(want)))
      next = now
      const target = fresh.found.parts[0]
      return { target, chosen: members, satisfied, run: () => setNativeValue(members[index], String(want[index])) }
    })
    if (status !== "done") continue
    const previous = next
    next = next.map((value, i) => i === index ? want[i] : value)
    const intermediate = asValue(next)
    await ctx.verify(entry, action, {
      before: asValue(previous), want: asValue(want), read, matches: now => same(now, intermediate),
    })
  }
  ctx.postcondition = await ctx.verify(entry, action, { before: asValue(before), want: asValue(want), read })
  ctx.writtenValue = { key: "value", expected: asValue(want) }
}

export const slider: Driver = {
  selector,
  group(el) {
    const root = rootOf(el)
    const members = root ? elements(root, selector).filter(thumb => rootOf(thumb) === root)
      .sort((a, b) => Number(a.parentElement!.dataset.index) - Number(b.parentElement!.dataset.index)) : [el]
    if (members[0] !== el) return
    const named = root && (members.length > 1 || !el.matches("[aria-label],[aria-labelledby]")) ? root : el
    return { ...single("slider", el), named, members, parts: root ? [root, ...members] : members }
  },
  read({ anchor, members, parts }) {
    const values = (members as HTMLInputElement[]).map(el =>
      el.matches(baseThumb) && parts[0] !== anchor ? Number(el.getAttribute("aria-valuenow")) : numberOf(el)!)
    return { value: asValue(values), ...numericBounds(anchor) }
  },
  gates: ({ parts }) => parts,
  actions: { setValue: setSlider },
}
