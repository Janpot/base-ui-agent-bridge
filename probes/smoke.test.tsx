import { Switch } from "@base-ui/react/switch"
import { expect, test, vi } from "vitest"
import { mount } from "./shared/mount"

test("a scripted click toggles a Base UI Switch in real Chromium", async () => {
  const onCheckedChange = vi.fn()
  const { container, unmount } = mount(
    <label>
      <Switch.Root onCheckedChange={onCheckedChange}>
        <Switch.Thumb />
      </Switch.Root>
      Dark mode
    </label>
  )
  const control = container.querySelector<HTMLElement>('[role="switch"]')!
  control.click()
  await expect.poll(() => control.getAttribute("aria-checked")).toBe("true")
  expect(onCheckedChange).toHaveBeenCalledTimes(1)
  const details = onCheckedChange.mock.calls[0][1]
  console.log("DOM:", container.innerHTML)
  console.log("details keys:", Object.keys(details), "reason:", details.reason)
  console.log("event isTrusted:", details.event?.isTrusted)
  unmount()
})
