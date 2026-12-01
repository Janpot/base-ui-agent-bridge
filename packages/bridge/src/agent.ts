import { act } from "./act"
import type { AgentStep } from "./types"
import { closedOf, listings, moreOf } from "./describe"
import { Scanner } from "./scan"

export function createAgent() {
  const scanner = new Scanner()
  let queue: Promise<unknown> = Promise.resolve()
  return {
    act(input: { steps: AgentStep[] }, options?: { signal?: AbortSignal }) {
      const next = queue.then(() => act(scanner, input, options?.signal))
      queue = next.catch(() => {})
      return next
    },
    snapshot() {
      const entries = scanner.scan().filter(entry => entry.listed)
      const listed = listings(entries)
      const closed = entries.flatMap(entry => ["tabs", "accordion"].includes(entry.found.kind)
        ? entry.items?.filter(item => !item.selected).map(item => item.label) ?? [] : [])
      return [
        ...listed.slice(0, 100),
        ...(listed.length > 100 ? [moreOf(listed.length - 100)] : []),
        ...(closed.length ? [closedOf(closed)] : []),
      ]
    },
  }
}
