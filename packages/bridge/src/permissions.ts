// Adapted from UI SDK page/agent/agent.ts at b5468c6.
import * as msg from "./messages"
import type { AgentAction, Allow } from "./types"

let current: AgentAction | undefined

export function currentAgentStep() {
  return current
}

export function asAgent(step: AgentAction, run: () => void) {
  const prior = current
  current = step
  try {
    run()
  } finally {
    current = prior
  }
}

export class Refused extends Error {}
export class ApprovalTimeout extends Error {}

export function asking(checks: (Allow | undefined)[], timeout: number, signal?: AbortSignal) {
  const allows = checks.filter((allow): allow is Allow => !!allow)
  return async (step: AgentAction, what: string) => {
    // An already-aborted signal will never notify a new listener.
    if (signal?.aborted) return msg.fail(msg.cancelled(step.ref, step.action))
    if (!allows.length) {
      if (step.confirm) msg.fail(msg.needsPerson(step, what))
      return
    }
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    let cancel!: () => void
    const cancelled = new Promise<"cancelled">(resolve => {
      cancel = () => {
        controller.abort()
        resolve("cancelled")
      }
      signal?.addEventListener("abort", cancel, { once: true })
    })
    const late = new Promise<"late">(resolve => {
      timer = setTimeout(() => {
        controller.abort()
        resolve("late")
      }, timeout)
    })
    const answer = async () => {
      for (const allow of allows) {
        if (controller.signal.aborted || !await allow(step, { signal: controller.signal })) return false
      }
      return true
    }
    try {
      const result = await Promise.race([cancelled, late, answer()])
      if (signal?.aborted || result === "cancelled") msg.fail(msg.cancelled(step.ref, step.action))
      if (result === "late") throw new ApprovalTimeout(msg.noAnswer(step, timeout))
      if (!result) throw new Refused(msg.refused(step))
    } finally {
      clearTimeout(timer)
      signal?.removeEventListener("abort", cancel)
    }
  }
}
