import { setText } from "../perform"
import { byLinks } from "../marks"
import { required, single } from "./driver"
import type { Driver } from "./driver"

export const text: Driver = {
  selector: "input:not([role=combobox],[aria-roledescription]),textarea",
  group(el) {
    if (el instanceof HTMLInputElement && /^(checkbox|radio|hidden|range|file|submit|button|reset|image|color)$/.test(el.type)) return
    return single(el instanceof HTMLTextAreaElement ? "textarea" : "input", el)
  },
  read({ anchor }) {
    const field = anchor as HTMLInputElement | HTMLTextAreaElement
    return { value: field.value, required: required(field), placeholder: field.placeholder || undefined }
  },
  text({ anchor }, reader) {
    return byLinks(anchor, "aria-describedby").map(el => reader.textOf(el)).filter(Boolean)
  },
  actions: { setValue: setText, clear: setText },
}
