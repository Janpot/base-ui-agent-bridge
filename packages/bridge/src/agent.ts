import { act } from "./act"
import { places, search } from "./behind"
import { closedOf, listings, moreOf } from "./describe"
import { query } from "./query"
import { Scanner } from "./scan"
import type { AgentStep, Query } from "./types"

export function createAgent() {
  const scanner = new Scanner()
  let queue: Promise<unknown> = Promise.resolve()
  function enqueue<T>(run: () => Promise<T>) {
    const next = queue.then(run)
    queue = next.catch(() => {})
    return next
  }

  return {
    act: (input: { steps: AgentStep[] }, options?: { signal?: AbortSignal }) =>
      enqueue(() => act(scanner, input, options?.signal, undefined, undefined, search)),
    query: (input: Query) => enqueue(() => query(scanner, input)),
    snapshot() {
      const entries = scanner.scan().filter(entry => entry.listed)
      const listed = listings(entries)
      const closed = places(entries).map(place => place.label)
      const open = listed.filter(entry => entry.open)
      const kept = new Set([...open, ...listed.filter(entry => !entry.open)].slice(0, 100))
      return [
        ...listed.filter(entry => kept.has(entry)),
        ...(listed.length > 100 ? [moreOf(listed.length - 100)] : []),
        ...(closed.length ? [closedOf(closed)] : []),
      ]
    },
  }
}
