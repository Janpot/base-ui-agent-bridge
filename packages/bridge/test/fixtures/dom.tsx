import { afterEach } from "vitest"
import type { ReactNode } from "react"
import { mount as mountReact } from "../../../../probes/shared/mount"

const cleanups: (() => void)[] = []
afterEach(() => {
  for (const dispose of cleanups.splice(0).reverse()) dispose()
  window.scrollTo(0, 0)
})

export function html(markup: string) {
  const root = document.createElement("div")
  root.innerHTML = markup
  document.body.append(root)
  cleanups.push(() => root.remove())
  return root
}

export function mount(children: ReactNode) {
  const root = mountReact(children)
  cleanups.push(root.unmount)
  return root.container
}

export function get(root: ParentNode, selector: string) {
  const element = root.querySelector<HTMLElement>(selector)
  if (!element) throw new Error(`Missing ${selector}`)
  return element
}
