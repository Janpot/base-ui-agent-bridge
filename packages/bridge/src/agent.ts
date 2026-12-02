// Adapted from UI SDK page/agent/agent.ts at b5468c6.
import { act } from "./act"
import { places } from "./behind"
import { closedOf, linkTrailer, listings, moreOf } from "./describe"
import { Settling } from "./dom"
import { cancelled, malformed } from "./messages"
import { asAgent, asking } from "./permissions"
import { query } from "./query"
import { Scanner } from "./scan"
import { agentTools } from "./tools"
import type { ActInput, ActResult, AgentComponent, Allow, Query } from "./types"

export interface Agent {
  act(input: ActInput, options?: { signal?: AbortSignal }): Promise<ActResult>
  query(input: Query): Promise<AgentComponent[] | { error: string }>
  snapshot(): AgentComponent[]
  tools: typeof agentTools
}

export const allowing = new WeakMap<Agent, {
  act(input: ActInput, allow?: Allow, signal?: AbortSignal): Promise<ActResult>
  query(input: Query, allow?: Allow, signal?: AbortSignal): Promise<AgentComponent[] | { error: string }>
}>()

export function createAgent(options: { allow?: Allow; timeout?: number } = {}): Agent {
  const scanner = new Scanner()
  const settling = new Settling()
  const timeout = options.timeout ?? 300_000
  let queue: Promise<unknown> = Promise.resolve()
  function enqueue<T>(run: () => Promise<T>, signal?: AbortSignal, stopped?: () => T) {
    return new Promise<T>((resolve, reject) => {
      const cancel = stopped && (() => resolve(stopped()))
      if (cancel && signal?.aborted) return cancel()
      if (cancel) signal?.addEventListener("abort", cancel, { once: true })
      const next = queue.then(async () => {
        if (cancel) {
          signal?.removeEventListener("abort", cancel)
          if (signal?.aborted) return
        }
        try {
          resolve(await run())
        } catch (error) {
          reject(error)
        }
      })
      // A rejected queue would prevent every later call from running.
      queue = next.catch(() => {})
    })
  }
  const runAct = (input: ActInput, allow?: Allow, signal?: AbortSignal) =>
    enqueue(() => settling.observe(() =>
      act(scanner, settling, input, signal, asking([options.allow, allow], timeout, signal), asAgent)),
      signal, () => {
        const error = malformed(input) ?? { step: 0, message: cancelled(input.steps[0].ref, input.steps[0].action) }
        return { ok: false, error, steps: [], appeared: [], values: {} }
      })
  const runQuery = (input: Query, allow?: Allow, signal?: AbortSignal) =>
    enqueue(() => query(scanner, settling, input, signal, asking([options.allow, allow], timeout, signal), asAgent))

  const agent: Agent = {
    act: (input, options) => runAct(input, undefined, options?.signal),
    query: input => runQuery(input),
    tools: agentTools,
    snapshot() {
      const scan = scanner.scan({ fresh: true })
      const entries = scan.filter(entry => entry.listed && entry.found.kind !== "link")
      const listed = listings(entries)
      const closed = places(entries).map(place => place.label)
      const open = listed.filter(entry => entry.open)
      const kept = new Set([...open, ...listed.filter(entry => !entry.open)].slice(0, 100))
      return [
        ...listed.filter(entry => kept.has(entry)),
        ...(listed.length > 100 ? [moreOf(listed.length - 100)] : []),
        ...(closed.length ? [closedOf(closed)] : []),
        ...linkTrailer(scan),
      ]
    },
  }
  allowing.set(agent, { act: runAct, query: runQuery })
  return agent
}
