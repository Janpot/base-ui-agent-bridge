import { setItem } from "../perform"
import { elements } from "../dom"
import { item, radioItem, required, single } from "./driver"
import type { Driver, Found } from "./driver"
import type { Reader } from "../dom"

const selector = 'input[type=radio]:not([aria-hidden=true],[role=radiogroup] *)'
function items({ members }: Found, reader: Reader) {
  return (members as HTMLInputElement[]).map(el => item(el, reader, el.checked, el.value))
}

export const nativeRadio: Driver = {
  selector,
  group(el) {
    const radio = el as HTMLInputElement
    const members = radio.name ? elements(el.ownerDocument, selector).filter(member => {
      const input = member as HTMLInputElement
      return input.name === radio.name && input.form === radio.form && input.getRootNode() === radio.getRootNode()
    }) : [radio]
    // The first member anchors the group even if an earlier pass claimed it.
    if (members[0] !== el) return
    let fieldset = el.closest<HTMLElement>("fieldset")
    while (fieldset && (!fieldset.matches("[aria-label],[aria-labelledby],:has(> legend)") || members.some(member => !fieldset!.contains(member)))) fieldset = fieldset.parentElement?.closest("fieldset") ?? null
    return { ...single("radio", el), named: fieldset ?? undefined, members, parts: members }
  },
  read: (found, reader) => ({ value: items(found, reader).find(each => each.selected)?.value ?? null, required: found.parts.some(required) || undefined }),
  items,
  gates: () => [],
  actions: { setValue: setItem },
  item: radioItem,
}
