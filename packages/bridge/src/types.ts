import type { Kind } from "./drivers/controls"

export type Allow = (step: AgentAction, context: { signal: AbortSignal }) => boolean | Promise<boolean>
export type AgentStep = { ref: string; action: string; args?: unknown[] }
export type ActInput = { steps: AgentStep[] }
export type AgentAction = { ref: string; component: Kind; label?: string; action: string; args: unknown[]; confirm?: string }
export type AgentChange = {
  component: Kind
  label?: string
  key: "value" | "checked" | "open" | "row"
  value: string | string[] | boolean | null | undefined
}
export type StepResult = { step: number; ref: string; result?: string; changes?: AgentChange[]; gone?: string[] }
export type ActResult = {
  ok: boolean
  error?: { step: number; message: string }
  steps: StepResult[]
  open?: AgentComponent[]
  appeared: AgentComponent[]
  values: Record<string, string | string[] | boolean | number | null>
}
export type Query = { text?: string; within?: string; kind?: string; closed?: boolean; from?: number }
export type { Kind } from "./drivers/controls"
export interface State {
  value?: string | string[] | null
  checked?: boolean | "mixed"
  open?: boolean
  required?: boolean
  placeholder?: string
}
export interface AgentComponent extends Omit<State, "checked"> {
  checked?: State["checked"] | "[redacted]"
  ref: string
  component: string
  label?: string
  row?: string
  items?: { value: string; label: string }[]
  more?: number
  use?: "query"
  closed?: string[]
  note?: string
  text?: string[]
  buttons?: string[]
  section?: string
  confirm?: string
  disabled?: boolean
  offPage?: boolean
  // These mirror UI SDK fields and are never set by the bridge.
  pending?: boolean
  error?: string
  source?: string
  actions: string[]
}
