import type { ReactNode } from "react"
import { flushSync } from "react-dom"
import { createRoot } from "react-dom/client"

function mount(ui: ReactNode) {
  const container = document.createElement("div")
  document.body.append(container)
  const root = createRoot(container)
  flushSync(() => root.render(ui))
  return {
    container,
    unmount: () => {
      root.unmount()
      container.remove()
    },
  }
}

export { mount }
