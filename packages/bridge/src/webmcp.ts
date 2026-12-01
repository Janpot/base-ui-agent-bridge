// Adapted from UI SDK page/agent/agent.ts at b5468c6.
import { allowing } from "./agent"
import type { createAgent } from "./agent"
import * as msg from "./messages"
import { agentTools } from "./tools"
import type { Allow } from "./types"

export function registerTools(agent: ReturnType<typeof createAgent>, options: { allow: Allow }) {
  const allow = options?.allow
  if (typeof allow !== "function") msg.fail(msg.registerAllow)
  const context = (globalThis.document as Document & {
    modelContext?: { registerTool(tool: object, options: { signal: AbortSignal }): Promise<void> | void }
  } | undefined)?.modelContext
  const controller = new AbortController()
  for (const tool of agentTools) {
    const execute = async (input: never, context?: { signal?: AbortSignal }) => {
      try {
        if (tool.name === "snapshot") return agent.snapshot()
        return await allowing.get(agent)![tool.name](input, allow, context?.signal)
      } catch (error) {
        const message = msg.messageOf(error)
        return tool.name === "act" ? { ok: false, error: { step: 0, message } } : { error: message }
      }
    }
    const ignore = (error: unknown) => {
      if (typeof error === "object" && error && "name" in error &&
        (error.name === "NotAllowedError" || error.name === "AbortError")) return
      console.warn(msg.registerFailure(tool.name), error)
    }
    try {
      context?.registerTool({
        ...tool, execute,
        annotations: { readOnlyHint: tool.name === "snapshot", untrustedContentHint: true, consequentialHint: tool.name === "act" },
      }, { signal: controller.signal })?.catch(ignore)
    } catch (error) {
      ignore(error)
    }
  }
  return () => controller.abort()
}
