import { afterEach, expect } from "vitest"
import { mount as mountReact } from "../shared/mount"
import type { ReactNode } from "react"

const cleanup: Array<() => void> = []

afterEach(() => {
  for (const dispose of cleanup.splice(0).reverse()) dispose()
})

export function mount(ui: ReactNode) {
  const view = mountReact(ui)
  cleanup.push(view.unmount)
  return view.container
}

export function find(root: ParentNode, selector: string) {
  return root.querySelector<HTMLElement>(selector) ?? undefined
}

export function get(root: ParentNode, selector: string) {
  const element = find(root, selector)
  if (!element) throw new Error(`Missing ${selector}`)
  return element
}

export function linked(trigger: HTMLElement) {
  const id = trigger.getAttribute("aria-controls")
  return id ? document.getElementById(id) : null
}

export function frame() {
  return new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
}

export async function until<T>(description: string, read: () => T | undefined | null | false) {
  const deadline = performance.now() + 1500
  do {
    const value = read()
    if (value) return value
    await frame()
  } while (performance.now() < deadline)
  throw new Error(`Timed out waiting for ${description}`)
}

export async function measure<T>(description: string, read: () => T | undefined | null | false,
  start = performance.now()) {
  const result = await until(description, read)
  console.log(`${description}: ${(performance.now() - start).toFixed(1)} ms`)
  return result
}

export function click(element: HTMLElement) {
  const event = new MouseEvent("click", { bubbles: true, cancelable: true, composed: true })
  element.dispatchEvent(event)
  return event
}

export function key(element: HTMLElement, value: string) {
  const event = new KeyboardEvent("keydown", {
    key: value, bubbles: true, cancelable: true, composed: true,
  })
  element.dispatchEvent(event)
  return event
}

export interface Change {
  reason: string
  event: Event
  cancel: () => void
  isCanceled: boolean
  trigger?: Element
}

export function record<T>() {
  const calls: Array<{ value: T; details: Change }> = []
  return {
    calls,
    cancel: false,
    change(value: T, details: Change) {
      calls.push({ value, details })
      if (this.cancel) details.cancel()
    },
    expectLast(value: T, reason: string, event: Event, canceled = false) {
      const call = calls.at(-1)
      expect(call?.value).toEqual(value)
      expect(call?.details.reason).toBe(reason)
      expect(call?.details.event).toBe(event)
      expect(call?.details.event.isTrusted).toBe(false)
      expect(call?.details.isCanceled).toBe(canceled)
    },
  }
}
