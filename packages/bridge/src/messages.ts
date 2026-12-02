// Adapted from UI SDK page/agent/agent.ts at b5468c6.
import { quoted } from "./text"
import type { Entry } from "./scan"
import type { AgentAction } from "./types"

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const stepShape = '{ "ref": "…", "action": "…", "args": […] }'

// What is wrong with the shape of an `act` call, checked on every step before the first runs:
// a step run on half of what was meant, like a set with its value under another key, can't be
// taken back. Models and scripts on the page both guess at the shape.
export function malformed(input: unknown) {
  const fail = (step: number, message: string) => ({
    step,
    message: `${message} No step ran.`,
  })
  if (!isRecord(input) || !Array.isArray(input.steps) || !input.steps.length) {
    const given = Array.isArray(input)
      ? "a list on its own"
      : isRecord(input) && ("ref" in input || "action" in input)
        ? "a step on its own"
        : quoted(input)
    return fail(0, `act takes { "steps": [${stepShape}] }, not ${given}.`)
  }
  const extra = Object.keys(input).find((key) => key !== "steps")
  if (extra !== undefined) {
    return fail(0, `act takes "steps" and nothing else, not "${extra}".`)
  }
  for (const [index, step] of input.steps.entries()) {
    const at = `steps[${index}]`
    if (!isRecord(step)) {
      return fail(index, `${at} is ${quoted(step)}, not ${stepShape}.`)
    }
    const { ref, action, args } = step
    const unknown = Object.keys(step).find(
      (key) => key !== "ref" && key !== "action" && key !== "args"
    )
    if (unknown !== undefined) {
      const given = step[unknown]
      return fail(
        index,
        `${at} has "${unknown}", which a step doesn't take: a step is ${stepShape}.${args === undefined ? ` A value goes in "args", like "args": ${quoted(Array.isArray(given) ? given : [given])}.` : ""}`
      )
    }
    if (typeof ref !== "string" || !ref.trim()) {
      return fail(
        index,
        `${at} needs a ref: a component's ref from snapshot, or its label.`
      )
    }
    if (typeof action !== "string" || !action) {
      return fail(index, `${at}, on "${ref}", needs an action, like "press".`)
    }
    if (args !== undefined && !Array.isArray(args)) {
      return fail(
        index,
        `${at} takes "args" as a list, like "args": ${quoted([args])}, not ${quoted(args)}.`
      )
    }
    if (
      (/^set[A-Z]/.test(action) || action === "expect") &&
      args?.[0] === undefined && !(action === "setValue" && ref.includes(">"))
    ) {
      return fail(
        index,
        `${action} on "${ref}" needs ${action === "expect" ? "what to check" : "its value"}, as "args": [value].`
      )
    }
  }
}

export const nameOf = (entry: Entry) => `${entry.label ?? entry.found.kind} (${entry.ref})`
export const messageOf = (error: unknown) => error instanceof Error ? error.message : String(error)
export function fail(message: string): never {
  throw new Error(message)
}
export const unavailable = (ref: string) => `${ref} isn't available to agents now.` // 3078
export const hidden = (ref: string) => `"${ref}" isn't available to agents here. Ask the person.` // 1334
export const covered = (entry: Entry, cover?: Entry) =>
  `${nameOf(entry)} is behind ${cover ? `${nameOf(cover)}, which is open` : "what is open"}. Finish that or close it first.` // 2382
export const disabled = (entry: Entry, label?: string) =>
  label ? `"${label}" in ${entry.ref} is disabled now.` : `${entry.found.kind} ${entry.ref} is disabled now.` // 1721, 3088
export const unsupported = (entry: Entry, action: string, actions = entry.actions) =>
  `${entry.found.kind} ${entry.ref} takes no ${action} now. It takes: ${actions.join(", ") || "nothing"}.` // 2504
export const forbiddenCheck = (entry: Entry) => `${nameOf(entry)} is private, so expect can't check it.` // 2361
export const unreadableValue = (entry: Entry, closed: boolean) =>
  `${nameOf(entry)} has a value that can't be read now.${closed ? " Open it first." : ""}`
export const expectMismatch = (entry: Entry, now: unknown, asked: unknown) =>
  `${nameOf(entry)} is ${JSON.stringify(now ?? null)}, not ${JSON.stringify(asked)}.` // 2370
export const noTake = (entry: Entry, action: string, now: unknown, changedNothing = false) =>
  `${action} on ${nameOf(entry)} ${changedNothing ? "changed nothing" : "didn't take"}: it is still ${JSON.stringify(entry.secret ? "[redacted]" : now ?? null)}.` // 3223, 3305
export const cleanupChanged = (ref: string, action: string) =>
  `${action} on ${ref} didn't last after closing the verification popup.`
export const wrongTake = (entry: Entry, action: string, now: unknown, asked: unknown) =>
  entry.secret ? noTake(entry, action, now) :
    `${action} on ${nameOf(entry)} took ${JSON.stringify(now)}, not ${JSON.stringify(asked)}. It is ${JSON.stringify(now)} now.` // 3243
const privateArg = (entry: Entry, arg: unknown) => entry.secret ? "[redacted]" : arg
export const textType = (entry: Entry, arg: unknown) => `setValue on ${nameOf(entry)} takes text, not ${quoted(privateArg(entry, arg))}.` // 2574
export const numberType = (entry: Entry, arg: unknown, count = 1) =>
  `setValue on ${nameOf(entry)} takes ${count === 1 ? "a number" : `a list of ${count} numbers`}, not ${quoted(privateArg(entry, arg))}.`
export const maxLength = (entry: Entry, max: number, length: number) =>
  `setValue on ${nameOf(entry)} takes at most ${max} characters, not ${length}.` // 2585
export const boolType = (entry: Entry, action: string, arg: unknown) =>
  `${action} on ${nameOf(entry)} takes true or false, not ${quoted(privateArg(entry, arg))}.` // 2633
export const onlyItem = (entry: Entry, action: string) => `${action} on ${nameOf(entry)} takes one item, not a list.` // 2520, 2667
export const itemRequired = (entry: Entry, action: string) =>
  `${action} on ${nameOf(entry)} takes one of its items${entry.secret ? "" : `: ${entry.items?.map(item => item.label).join(", ") || "none"}`}.` // 2514
export const itemStillOpen = (entry: Entry, label: string) => ` "${privateArg(entry, label)}" is still open.`
export const noItem = (entry: Entry, arg: unknown, items: readonly { label: string }[] | undefined = entry.items) =>
  entry.secret ? `No matching item in ${nameOf(entry)}.` :
    `No item "${String(arg)}" in ${nameOf(entry)}. Its items: ${items?.slice(0, 20).map(item => item.label).join(", ") || "none"}${(items?.length ?? 0) > 20 ? ", …" : ""}.` // 2784
export const itemLocation = (entry: Entry) => ` It is in ${nameOf(entry)}.`
export const ambiguousItem = (entry: Entry, arg: unknown, matches: string[]) =>
  `"${String(privateArg(entry, arg))}" names ${matches.length} items in ${nameOf(entry)}${entry.secret ? "" : `: ${matches.join(", ")}`}. Use a value.` // 2764
export const itemDisabled = (entry: Entry, label: string) => `"${privateArg(entry, label)}" in ${nameOf(entry)} is disabled now.` // 2996
export const ambiguousButton = (entry: Entry, label: string, count: number, labels?: string[]) =>
  `"${privateArg(entry, label)}" names ${count} buttons in ${entry.ref}${labels && !entry.secret ? `: ${labels.join(", ")}` : ""}. Use the whole text of one.` // 1663
export const noButton = (entry: Entry, arg: unknown, buttons: string[]) =>
  entry.secret ? `No matching button in ${entry.ref}.` :
    `No button "${String(arg)}" in ${entry.ref}. Buttons: ${buttons.join(", ") || "none"}.` // 1707
export const pressed = (ref: string, label: string, opened: boolean, closed: boolean) =>
  `Pressed "${label}"${opened ? `, after opening ${ref}` : ""}.${closed ? ` ${ref} is closed now.` : ""}` // 3311–3349
export const leavesPage = (entry: Entry, label: string) => `"${privateArg(entry, label)}" leaves this page. Ask the person to open it.`
export const stepLeavesPage = "This step tried to leave the page. Ask the person to open the destination."
export const partialNavigation = " Part of this step already ran and was left in place."
export const cancelled = (ref: string, action: string) => `${action} on ${ref} was cancelled.` // 3442
export const changing = (ref: string) => `${ref} kept changing while it was being approved.` // 3071
export const needsPerson = (step: AgentAction, what: string) => `Needs a person: "${step.confirm}". Ask them to ${what} themselves.` // 2433
export const refused = (step: AgentAction) => step.confirm
  ? `The person said no to "${step.confirm}".` : `The app refused ${step.action} on ${step.ref}.` // 2439–2440
export const noAnswer = (step: AgentAction, wait: number) =>
  `No answer to ${step.action} on ${step.ref} in ${wait < 1000 ? `${wait} ms` : `${Math.round(wait / 1000)} seconds`}, so it didn't run. The page asks before an agent's step and nobody answered: tell the person what you could and couldn't do before trying again.` // 2314
export function finishError(error: string, index: number, rest: number) {
  const completed = index ? " The steps before this one stay done." : ""
  if (!rest) return error + completed
  const remaining = rest === 1 ? "step" : `${rest} steps`
  return `${error}${completed} Send it again with the ${remaining} after it, ${rest + 1} steps in one call.` // 3475
}

export function didNotLast(entry: Entry | undefined, now: unknown, step: number, ran: number, rest: number) {
  const firstLater = step + 2
  const completed = ran < firstLater ? "" : ran === firstLater
    ? ` Step ${ran} already ran and was left in place.` : ` Steps ${firstLater}–${ran} already ran and were left in place.`
  const remaining = rest ? ` ${rest} ${rest === 1 ? "step" : "steps"} didn't run.` : ""
  const change = entry ? `The change to ${nameOf(entry)} didn't last: it is ${quoted(now)} now.` :
    `The change at step ${step + 1} didn't last.`
  return change + completed + remaining
}

export function ambiguous(ref: string, entries: Entry[], labels: string[]) {
  const section = entries.map(entry => entry.sections.at(-1)).find(Boolean)
  return `"${ref}" names ${entries.length} components: ${labels.join(", ")}. Use a ref${section ? `, or put its section first, like "${section} > ${ref}"` : ""}. A page tells them apart with a word in one label the other lacks, like a verb or the row's name.` // 1313
}

const openFirst = (closed: string[]) =>
  closed.length ? ` It may be behind one of these, which a step can open first: ${closed.join("; ")}.` : ""

export function missing(ref: string, entries: Entry[], cover?: Entry, looked = false) {
  const labels = [...new Set(entries.flatMap(entry => entry.label ?? []))].slice(0, 30)
  const closed = entries.flatMap(entry => {
    const { panels } = entry.driver
    if (entry.secret || !panels || (looked && !panels.explicitOnly)) return []
    const labels = entry.items?.filter(each => !each.selected).map(each => each.label)
    return labels?.length ? [`${nameOf(entry)}: ${labels.join(", ")}`] : []
  })
  const buttons = cover && !cover.secret ? cover.buttons.map(each => each.label) : []
  const buttonHint = buttons.length ? `, with the buttons ${buttons.join(", ")}` : ""
  const coverHint = cover ? ` ${nameOf(cover)} is open over the rest of the page${buttonHint}: finish it or close it before a step on what it covers.` : ""
  return `No component "${ref}" on the page. Its labels: ${labels.join(", ") || "none"}.${openFirst(closed)}${coverHint}` // 1362–1369
}

export const missingIn = (name: string, place: string, closed: string[]) =>
  `No "${name}" in a section or tab named like "${place}".${openFirst(closed)}` // 2201
export const ambiguousPlaces = (ref: string, paths: string[][]) =>
  `"${ref}" is in ${paths.length} closed sections: ${paths.map(path => path.join(" > ")).join(", ")}. Put the one you mean first, like "${paths[0].at(-1)} > ${ref}".` // 2091–2228
export function outline(places: { path: string; labels: string[] }[]) {
  if (!places.length) return ""
  const sections = places.map(({ path, labels }) => {
    const excess = labels.length > 8 ? ` and ${labels.length - 8} more` : ""
    return `${path}: ${labels.slice(0, 8).join(", ")}${excess}`
  })
  return ` Behind what is closed: ${sections.join(". ")}.` // 2051–2088
}
export const queryShape = "query takes text, within, kind or closed. snapshot lists what is on the page." // 3574
export function skippedForPopup(place: string, popup: string, restoring: boolean) {
  return `Not ${restoring ? "restored" : "searched"} while ${popup} is open: ${place}`
}
export function skippedForLink(place: string, link: string, restoring: boolean) {
  return `Not ${restoring ? "restored" : "searched"}: ${place} (${link} is a link)`
}
export function skippedForDraft(place: string, panel: string, restoring: boolean) {
  const prefix = `Not ${restoring ? "restored" : "searched"}: ${place}`
  const reason = `${panel} has unsaved input`
  const clause = `${prefix}, because ${reason}`
  return clause.length < 198 ? clause : `${prefix} (${reason})`
}
export function walkSkipNote(skips: ReadonlyMap<string, string>) {
  let note = ""
  for (const clause of skips.keys()) {
    const next = note ? `${note}, and ${clause[0].toLowerCase()}${clause.slice(1)}` : clause
    if (next.length >= 199) return ` ${note}…`
    note = next
  }
  return note ? ` ${note}.` : ""
}

export const queryFrom = 'from goes with within and counts the items to skip, like { "within": "Country", "from": 50 }.' // 3583
export const queryClosed = (ref: string) => `Its items show while it's open. act's setValue takes an item's label and opens ${ref} to find it.` // 3606
export const unreadClosed = (message: string) => `${message} What is closed wasn't read.` // 3630
export const registerFailure = (name: string) => `registerTools couldn't register ${name}.` // 3956
export const registerAllow = "registerTools needs an `allow` that decides each step." // 3906
