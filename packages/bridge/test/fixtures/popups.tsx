import { Dialog } from "@base-ui/react/dialog"
import { Select } from "@base-ui/react/select"
import type { ComponentProps } from "react"

export const countries = [{ value: "us", label: "United States" }, { value: "de", label: "Germany" }]

export function CountryOptions({ marked = false }: { marked?: boolean }) {
  return <Select.Portal><Select.Positioner alignItemWithTrigger={false}>
    <Select.Popup style={{ minWidth: 140 }}>
      {countries.map(item => <Select.Item key={item.value} value={item.value} style={{ padding: 8 }}
        data-agent-confirm={marked && item.value === "de" ? "Change country" : undefined}>
        <Select.ItemText>{item.label}</Select.ItemText>
      </Select.Item>)}
    </Select.Popup>
  </Select.Positioner></Select.Portal>
}

export function Country(props: ComponentProps<typeof Select.Root<string>>, {
  display = false, marked = false, label = "Country",
}: { display?: boolean; marked?: boolean; label?: string } = {}) {
  return <Select.Root items={countries} {...props}>
    <Select.Trigger aria-label={label}><Select.Value placeholder="Pick country">{display ? value => value : undefined}</Select.Value></Select.Trigger>
    <CountryOptions marked={marked} />
  </Select.Root>
}

export function Modal({ title = "Details", onClose, children, trigger = true, triggerHidden = false, front = false }:
  { title?: string; onClose?: () => void; children?: React.ReactNode; trigger?: boolean; triggerHidden?: boolean; front?: boolean }) {
  return <Dialog.Root defaultOpen={!trigger}>
    {trigger && <div data-agent-hidden={triggerHidden ? "" : undefined}><Dialog.Trigger>Open {title}</Dialog.Trigger></div>}
    <Dialog.Portal>
      <Dialog.Backdrop style={{ position: "fixed", inset: 0, zIndex: front ? 3 : undefined }} />
      <Dialog.Popup style={{ position: "fixed", left: front ? 190 : 140, top: 90, background: "white", padding: 20, zIndex: front ? 4 : undefined }}>
        <Dialog.Title>{title}</Dialog.Title>{children}
        <Dialog.Close onClick={onClose}>Close</Dialog.Close>
      </Dialog.Popup>
    </Dialog.Portal>
  </Dialog.Root>
}
