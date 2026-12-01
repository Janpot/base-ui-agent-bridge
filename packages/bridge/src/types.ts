export type Allow = (step: AgentAction, context: { signal: AbortSignal }) => boolean | Promise<boolean>
export type AgentStep = { ref: string; action: string; args?: unknown[] }
export type AgentAction = { ref: string; component: string; label?: string; action: string; args: unknown[]; confirm?: string }
export type AgentChange = { component: string; label?: string; key: string; value: unknown }
export type StepResult = { step: number; ref: string; result?: unknown; changes?: AgentChange[]; gone?: string[] }
export type ActResult = {
  ok: boolean
  error?: { step: number; message: string }
  steps: StepResult[]
  open?: AgentComponent[]
  appeared: AgentComponent[]
  values: Record<string, unknown>
}
export type Query = { text?: string; within?: string; kind?: string; closed?: boolean; from?: number }
export type Kind = "input" | "textarea" | "select" | "switch" | "checkbox" | "radio" | "tabs"
  | "accordion" | "collapsible" | "menu" | "dialog" | "alert-dialog" | "button"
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
  pending?: boolean
  error?: string
  source?: string
  actions: string[]
}
