import { afterEach, vi } from "vitest"
import { createRoot } from "react-dom/client"
import "../../../../benchmarks/agent/src/styles.css"
import { mount } from "../../../../benchmarks/agent/src/screens/react-base-ui"
import { until } from "../../src/dom"

const cleanup: (() => void)[] = []
afterEach(() => {
  for (const dispose of cleanup.splice(0).reverse()) dispose()
})

export async function benchmark() {
  const container = document.createElement("div")
  document.body.append(container)
  mount(container)
  const root = vi.mocked(createRoot).mock.results.at(-1)?.value as ReturnType<typeof createRoot>
  cleanup.push(() => {
    root.unmount()
    container.remove()
  })
  if (!await until(() => !!container.querySelector("input"))) throw new Error("Benchmark did not mount")
  return container
}
