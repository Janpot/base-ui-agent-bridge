# base-ui-agent-bridge: spec and MVP plan

Status: Revision 4 (2026-12-01) is implemented as an experimental MVP. The plan went through three review rounds. None of the three rounds approved it. Revision 4 applies the changes requested in the third round and has yet to receive another review. See §15 for limits and Changes during implementation for deviations from the plan.

**Evidence.** All paths below are in this repo unless marked otherwise.

| Short form | Means |
|---|---|
| `[SDK §n]` | `docs/research/ui-sdk-bridge.md`, section n. The 40 conformance cases are in §9. |
| `[FORMS: X]` | `docs/research/base-ui-forms.md`, section X |
| `[STRUCT: X]` | `docs/research/base-ui-structure.md`, section X |
| `probes/…:N > name` | A passing Vitest browser test in `probes/`. The workspace pins `@base-ui/react` 1.9.0, React 19.3.1, Vitest 5.1.2 and Playwright 1.65.1. |
| `golden` | `docs/research/golden-act-call.json`: the `act` call Sonnet sent to UI SDK's bridge. `act` receives its `input` member. |
| `agent.ts:N`, `registry.ts:N`, `marks.ts:N` | UI SDK `packages/core/src/page/{agent/agent.ts, observe/registry.ts, observe/marks.ts}` at commit b5468c6, in the external repo github.com/vercel-labs/ui |
| `BUI path:N` | Base UI v1.9.0 `packages/react/src/path`, in github.com/mui/base-ui |

**(verified)** means the line was opened while writing this spec.

## 1. Purpose and non-goals

**Purpose.** A page creates a bridge with `createAgent()`. An AI agent then gets three tools, `snapshot`, `query` and `act`, that read Base UI components and change them directly, the way UI SDK's `@ui-sdk/core/agent` does for UI SDK components. The app does not change.

The bridge reads the live DOM: ARIA roles and links, Base UI `data-*` attributes and native elements. It changes components by scripting DOM events, so each component's own callbacks run. It imports neither React nor Base UI.

**Success** means three things:

1. The `golden` input, unchanged, completes the benchmark task on the unmodified `benchmarks/agent/src/screens/react-base-ui.tsx` with exactly one correct save.
2. The tests in §12 pass in real Chromium.
3. The fourth benchmark arm runs, and its results are committed with a report (§13).

**Non-goals:** every Base UI component (§11 lists what is deferred), UI SDK's kernel behaviour, frameworks other than React, browsers other than Chromium, shadow DOM, iframes, npm publishing, CI, undo, history and `subscribe`.

## 2. The contract

### 2.1 Public API

```ts
export function createAgent(options?: { allow?: Allow; timeout?: number /* ms, default 300_000 */ }): {
  snapshot(): AgentComponent[]
  query(input: { text?: string; within?: string; kind?: string; closed?: boolean; from?: number }):
    Promise<AgentComponent[] | { error: string }>
  act(input: { steps: AgentStep[] }, options?: { signal?: AbortSignal }): Promise<ActResult>
  tools: typeof agentTools
}
export const agentTools: readonly { name: "act" | "query" | "snapshot"; description: string; inputSchema: object }[]
export function registerTools(agent: ReturnType<typeof createAgent>, options: { allow: Allow }): () => void
export function currentAgentStep(): AgentAction | undefined

type Allow = (step: AgentAction, context: { signal: AbortSignal }) => boolean | Promise<boolean>
type AgentStep = { ref: string; action: string; args?: unknown[] }
type AgentAction = { ref: string; component: string; label?: string; action: string; args: unknown[]; confirm?: string }
type AgentChange = { component: string; label?: string; key: string; value: unknown }
type ActResult = {
  ok: boolean
  error?: { step: number; message: string }
  steps: { step: number; ref: string; result?: unknown; changes?: AgentChange[]; gone?: string[] }[]
  open?: AgentComponent[]
  appeared: AgentComponent[]
  values: Record<string, unknown>
}
```

`AgentComponent` has UI SDK's fields (`agent.ts:51–87`): `ref`, `component`, `label?`, `row?`, the state keys `value`, `checked` and `open`, `required?`, `placeholder?`, `items?`, `more?`, `text?`, `buttons?`, `section?`, `confirm?`, `disabled?`, `offPage?` and `actions`.

In the MVP, `offPage: true` appears only on entries that `query({closed: true})` read behind a closed place (§7). The fields `pending`, `error` and `source` are never set.

### 2.2 Tool definitions

`agentTools` copies UI SDK's three definitions from `agent.ts:3973–4020`. It keeps the names, order (`act`, `query`, `snapshot`) and input schemas. `src/tools.ts` credits UI SDK and lists the description changes.

These are the description changes:

| Tool | UI SDK sentence | Ours | Why |
|---|---|---|---|
| `snapshot` | "What left the page follows with offPage: true and the state it had." | removed | The bridge remembers no entries across calls (§11). |
| `snapshot` | Added | "Links are counted here and can be pressed by name with act or listed with query." | §10 |
| `query` | Added | 'Use kind: "link" or matching text to list links by name.' | §10 |
| `query` | "…returns up to 50 of its items, from its data or the page, with more…" | "…returns up to 50 of its items, from the page, with more…" | There is no data source. |
| `act` | "So a last step that saves only runs when every change before it is in place…" | "So a last step that saves only runs when readable values set since the previous press still hold…" | The bridge rechecks readable writes up to the next press (§6.5). |
| `act` | "It finds the component wherever it is, on another tab or in a closed section, and opens what it is behind." | "It can look behind closed tabs and sections. When an open popup dismisses on outside interaction, it searches only inside the frontmost such popup. It may skip a place to preserve unsaved input." | The walk has popup and draft guards (§7). |
| `query` | "closed: true reads other tabs and closed sections too, and alone, as { \"closed\": true }, it lists the whole page in one call, every tab and section, each component with its section: use it once when your task depends on what is there now." | "closed: true can read other tabs and closed sections, gives each off-page component's section, and reports what it skipped to keep a popup open or preserve unsaved input: use it once when your task depends on what is there now." | A closed query follows the same guards and reports skips (§7). |
| `snapshot` | "What a closed tab or section holds isn't listed: query with closed: true reads those too." | "What a closed tab or section holds isn't listed: query with closed: true can look behind it and reports what it skips." | A closed query can skip places (§7). |
| `snapshot` | "A page with closed tabs or sections ends with a \"closed\" entry naming them: one act reaches the components in them by label." | "A page with closed tabs or sections ends with a \"closed\" entry naming them: act can look for the components in them by label." | The listed places are candidates for the walk (§7). |

### 2.3 Parity with UI SDK

| Area | Status | Notes |
|---|---|---|
| `createAgent`, `snapshot`, `query`, `act`, `tools`, the call queue | same | `act` and `query` share one FIFO queue; `snapshot` is synchronous (`agent.ts:3710–3758`). |
| `agentTools` | same schemas | Description changes are listed in §2.2. |
| `registerTools` | same | §9 |
| Marks and redaction | same rules | They also apply through portal owners (§4.7). |
| Result shapes | extended | `values` holds no fields remembered from earlier calls. Number inputs and sliders expose numeric `min`, `max` and `step` when present. A literal `step="any"` is returned as `"any"`. |
| Resolution, press ladder, `Place > Name`, open-owner fallback | same lookup methods | The lookup tiers and fallback rules in §6.2–6.4 are specific to this bridge. |
| Looking behind closed places | same traversal with guards | The holders are tabs and accordions. The walk respects open popups and edited fields (§7). |
| Link presses | **different** (decision) | The bridge can press links by name. It cancels a navigation that would leave the document, for a link and for any button, tab or menu trigger rendered on an `a[href]` (§5, §6.5). |
| Validation, stop at first failure without rollback, "didn't take" after about 1 s | same | §6.1, §6.5 |
| Error wording | mostly the same | Secret errors omit private text (§6.7). |
| Which controls are visible | **different** (decision) | Native `button`, `input`, `textarea`, `select`, checkbox and radio are components too. Base UI's Button and Input render native elements (`[FORMS: Input]`, `[FORMS: Button]`), so the bridge cannot tell them apart from the app's own. The bridge covers the whole document; `data-agent-hidden` excludes a region. |
| Item values | **different** | Base UI option, tab, accordion and menu values are not in the DOM (`[FORMS: Select]`). An item's `value` is its label unless a native input carries a value. |
| `source: "agent"` | **different** | Replaced by `currentAgentStep()` (§8). |
| Keeping the person's tab mounted while looking; opening without focus | **different** | Not possible from the DOM (`[SDK §8]`, §15). |
| `subscribe`, remembered off-page entries, `source`, pending/error, numeric string coercion, custom primitives | not in MVP | §11 |

## 3. Approach and the alternatives rejected

**Chosen: recognise components in the DOM and drive them with scripted events.** `probes/overlays/benchmark-task.test.tsx:72` completes the task on the byte-identical screen with `el.click()`, the native value setter, `aria-controls` links and waits **(verified)**. Scripted events bypass several guards, so the bridge adds its own (§4.6).

| Alternative | Decision | Evidence |
|---|---|---|
| Wrapper components or a provider registry | Rejected | Needs app changes; Base UI exports no store or DOM-to-Root lookup (`[STRUCT: Shared internals and open risks]`). |
| Walking React fibers into private stores | Rejected | The stores are private, and a walk would skip guards and the focus, commit and close side effects (`[FORMS: Private access across components]`). |
| `actionsRef` / `createHandle` | Deferred | They need app wiring and only offer open, close, unmount and validate, with no value setters (`[STRUCT: Dialog]`, `[FORMS: Select]`). |
| Select hidden-input autofill | Rejected | Single select only. It silently ignores unknown values and lists no items for errors (`probes/forms/select.test.tsx > Select hidden input autofill sets a value while closed…`). |

## 4. Architecture

### 4.1 Modules (`packages/bridge/src`)

| File | Responsibility |
|---|---|
| `index.ts`, `types.ts` | Public entry point and tool types |
| `agent.ts` | Agent creation, call queue and snapshot |
| `act.ts`, `query.ts` | Step orchestration and results for `act`, listing and filtering for `query` |
| `find.ts`, `behind.ts` | Target and button matching, walk and restore of closed panels |
| `perform.ts`, `dispatch.ts` | Select a driver's action implementation, plan field writes, guard dispatch and verify results |
| `press.ts` | Open, close and press popup controls |
| `scan.ts`, `describe.ts` | Driver passes, refs, and public component descriptions |
| `dom.ts`, `marks.ts`, `text.ts` | DOM reads, hit testing and events, portal ownership and marks, text matching |
| `permissions.ts`, `messages.ts` | Approval, cancellation and event attribution, error text |
| `tools.ts`, `webmcp.ts` | Tool definitions and WebMCP registration |
| `drivers/*.ts` | Recognize and read controls, declare their actions and item panels, and register drivers in scan order |

### 4.2 Driver interface

```ts
interface Driver {
  selector: string
  group(el: HTMLElement, claimed: ReadonlySet<Element>): Found | undefined
  read(found: Found, reader: Reader): State
  items?(found: Found, reader: Reader): Item[] | undefined
  buttons?(found: Found, claimed: ReadonlySet<Element>): HTMLElement[]
  text?(found: Found, reader: Reader): string[]
  actions: Readonly<Record<string, Perform>>
  restrictActions?(found: Found): readonly string[] | undefined
  aliases?: Readonly<Record<string, { requires: string; perform: Perform }>>
  panels?: ItemPanels
  popupPress?: "buttons" | "menu-items"
  item?: { rememberValue: boolean; gate(el: HTMLElement): HTMLElement | undefined }
  gates?(found: Found): HTMLElement[]
}

interface ItemPanels {
  find(item: HTMLElement): HTMLElement | undefined
  state: "aria-selected" | "aria-expanded"
  enter: string
  exit?: string
}
```

A `Found` holds the kind, ref anchor and owned parts, plus optional naming, trigger, popup and group member nodes. An `Item` holds a node, label, value, selection and disabled state. The scanner uses the order in `drivers/controls.ts` and takes the anchor as the default gate.

Action names map to shared implementations. Aliases name the advertised action they require, and item panels declare how the walk finds them, enters them, and restores them. The action and walk modules plan operations from fresh entries. Each operation supplies the target, optional chosen and displaced nodes, and a synchronous event or write. `Dispatch.run` checks approval and reachability before performing it (§8).

### 4.3 Scan, ownership and refs

1. **Pass 1** runs every control driver in this order, each over matching candidates in document order: `select`, `tabs`, `accordion`, `radio`, `native-radio`, `toggle`, `native-toggle`, `native-select`, number inputs, sliders, comboboxes, `text`, `navigation-menu`, `collapsible`, then menu triggers and dialog triggers. A driver claims its `parts`, items and companion inputs. A Select trigger inside an open dialog is claimed here before any popup claims buttons.
2. **Pass 2** handles open menus, dialogs, alert dialogs and NavigationMenu content. A shown menu without a recognised trigger is claimed unless its trigger is a submenu item. Each popup with a buttons collector claims its unclaimed buttons, menu items and shown links in `buttons`. The `button` driver claims any remaining buttons. When a result needs links, the `link` driver finds unclaimed links outside options and secret component parts. The trailer counts them using listing, guard and cover checks. A link query or an action that resolves or checks links builds their entries.
3. **Logical owner, through the portal.** Let `P` be an element's nearest `[data-base-ui-portal]`. A recognised popup trigger (a Select, Combobox, Menu, Dialog or NavigationMenu trigger, or a Combobox input) owns `P` only when both of these hold:
   - the trigger is outside `P`;
   - the trigger's `aria-controls`, or for a menu the `aria-labelledby` backlink of a `role=menu`, resolves to a popup or list whose own nearest portal is `P`. The NavigationMenu trigger links directly to the NavigationMenu popup.

   If no trigger qualifies, `P` is unowned, as with a triggerless alert. If more than one qualifies, ownership is ambiguous and every component inside `P` is off-limits. A component's **owner chain** is its ancestors, then its owner's owner chain. The walk stops when it revisits a portal.

   Why this works: a menu trigger points at an inner `Menu.List` (`BUI menu/store/MenuStore.ts:100–104`), so a filter input beside the list is owned too. A child portal sits inside its parent's portal node (`BUI floating-ui-react/components/FloatingPortal.tsx:104–107`), so a Select inside a Dialog owns only its own portal, and tabs inside a dialog never qualify as owners. **(verified)**
4. **Listed.** A component is listed when one of its parts is `shown` (§4.6) and no element on any part's owner chain is `[data-agent-hidden]`. An element that itself carries `aria-hidden="true"` is never a component, which excludes Base UI's companion inputs and NumberField's hidden input (`BUI number-field/root/NumberFieldRoot.tsx:533`). Off-limits components are kept only to produce the "isn't available" error.
5. **Refs.** A `WeakMap<anchor, ref>` gives each new control anchor `c${++count}` on first sighting, in document order. Link anchors use a separate `l` sequence and keep the ref for the life of the anchor. When a listed public control anchor disconnects, its identity key `kind|label|row|sections.join(">")` joins a FIFO queue for that key. The queues hold at most 500 keys, oldest evicted first. A new control anchor with a queued key takes the oldest ref in that queue (`[SDK §1]`). Base UI remounts panel content on every open (`[STRUCT: Tabs]`), so this keeps control refs stable across look-behind.
6. A scan is cached until the next `await` (`agent.ts:1189–1198`).

### 4.4 Naming

`nameOf(el)` ports UI SDK's mark-aware name (`marks.ts:87–140`) **(verified)** over the standard order: `aria-labelledby` targets, `aria-label`, native `labels`, fieldset legend, content (for button, tab, menuitem*, option, heading and link), then `title`. A public input or textarea can use its `placeholder` after these sources. A secret field uses only the preceding sources. A source that sits inside a `[data-agent-secret]` region not containing `el`, or inside `[data-agent-hidden]`, contributes nothing. Marked descendants of a source are skipped.

**One text reader.** Every text output goes through `textOf`: names, rows, sections, dialog `text`, error and description text, and button text. `textOf` skips these subtrees:

- `input, select, textarea, [hidden]`;
- `aria-hidden="true"`;
- `[data-ending-style]`, which is an exiting subtree such as a `Field.Error` keeping its last message during exit (`BUI field/error/FieldError.tsx:103–129`);
- `[data-agent-hidden]`;
- the scan's **private-node set** (§4.7).

Labels are cut to 80 characters.

**Base UI fallback.** A `role=switch|checkbox|radio` span that has no name yet takes the text of its closest `label`. Base UI attaches the wrapping-label `aria-labelledby` in a layout effect after commit (`BUI internals/labelable-provider/useAriaLabelledBy.ts:22–35`, `BUI switch/root/SwitchRoot.tsx:111–126`) **(verified)**, so the result is identical once the link exists.

### 4.5 Rows and sections

**Row.** These rules port `registry.ts:555–592` **(verified)**.

1. Take the closest `li, tr, [role=row], [role=listitem]` to the anchor. If the anchor has no row, fall back to the trigger, then to the first part.
2. Drop the row when it is a header row (inside `thead`, or made only of header cells), or when **one of the component's own parts contains the row**.
3. Read the row with `textOf`, also skipping the component's own parts and their labels.
4. Join the trimmed pieces with single spaces and cut to 200 characters.

The benchmark's menu triggers sit inside their member's `<li>` (`benchmarks/agent/src/screens/react-base-ui.tsx:85–94`), so Priya's menu has row `"Priya Shah Member"`. The `⋯` is the trigger's own text and is skipped. When consecutive listed components share a row element, every component after the first shows `brief(row)` (80 characters).

**Sections.** Named ancestors of the anchor matching `[role=tabpanel], [role=region], [role=group], fieldset, section`, listed outermost first and cut to 80 characters each. A popup's sections come from its owner; a triggerless popup has none.

Base UI names the benchmark's panels by back-links. A tab panel's `aria-labelledby` points at its tab (`BUI tabs/panel/TabsPanel.tsx:69–72`). An accordion panel is a `role=region` labelled by its trigger (`BUI accordion/panel/AccordionPanel.tsx:117–118`). **(verified)**

`section` (the joined path) appears on an entry when another listed entry has the same `component|label|row`, and always on `offPage` entries (`agent.ts:1374–1395`).

### 4.6 Visibility, reachability and guards

**Shown.**

```text
shown(el) = el.isConnected
         && el.checkVisibility({ visibilityProperty: true, checkVisibilityCSS: true })
         && !el.closest("[data-ending-style]")
         && !el.closest('[aria-hidden="true"]')
```

There is one exception. A component that an earlier scan of this bridge listed, while it had no `aria-hidden` ancestor, stays listed as long as every `aria-hidden` ancestor it has now also carries `data-base-ui-inert`. That is how a modal hides its background (`BUI floating-ui-react/utils/markOthers.ts:102–145`) **(verified)**.

A component first seen under `aria-hidden` is omitted, because Base UI keeps an app's own `aria-hidden` and can add its marker to it (`markOthers.ts:114–128`). So a bridge created while a modal is open sees only the modal until it closes.

**Advisory cover.** An *active backdrop* is a connected `[role=presentation][data-base-ui-inert]` element that is not `[inert]` (`BUI utils/InternalBackdrop.tsx:19–33`, `dialog/portal/DialogPortal.tsx:36–38`, `select/positioner/SelectPositioner.tsx:228`, `menu/positioner/MenuPositioner.tsx:264–275`) **(verified)**.

When **exactly one** native `dialog:modal` exists, `snapshot` and `query` list components outside it with `disabled: true` and `actions: []`. A dialog opened with `show()` does not count as a modal. With no native modal, the same advisory applies outside the portal of exactly one active backdrop, excluding the portal's owner. With multiple native modals or multiple backdrops in the absence of a native modal, entries keep their intrinsic actions (compare `agent.ts:515–529`).

The advisory value shapes listings and helps the walk rank popups that dismiss on outside interaction (§7). Native modals restrict dispatch through the hit test.

**Intrinsic actions** are the driver's actions. They are empty when a gate element matches `:disabled`, `[aria-disabled="true"]` or `[data-disabled]` (disabled), or `readOnly`, `[readonly]`, `[aria-readonly="true"]` or `[data-readonly]` (read-only).

**Reachable: the hit test.** This is the authority at dispatch time, applied to the element actually clicked or written, or to the popup that receives Escape. `reach(target)`:

1. **Surface.** The surface is the target's box. If the target is a zero-size role element with a wrapping or externally associated native `label`, the label's box is used. A zero-size surface is unreachable.
2. **Points.** Up to five points: the centre, then four points inset 20% from the corners. A hit on or inside a native modal dialog only counts when the target is that dialog or is inside it. Subject to that boundary, a hit is valid when it is the target or inside it. A hit is also valid when it is inside a `label` whose `.control` is the target or the target's Base UI companion input, provided the hit is not on or inside another interactive element (`a[href], button, input, select, textarea, [role=button], [tabindex]`). The bridge still dispatches on the target.
3. **Order.**
   1. Test the points where the target already is, without scrolling.
   2. If no point is valid and a native modal or an active backdrop blocks the target, the target is unreachable and nothing scrolls.
   3. Otherwise, call `scrollIntoView({ block: "center", inline: "center", behavior: "instant" })` and test once more. This is how a scrollable list inside the owning popup, or the idle page's 24-row list, is reached.

On the benchmark screen, `probes/overlays/hit-test.test.tsx` shows idle controls reachable (a row below the fold after scrolling), only the popup's own controls reachable while a Select, menu or alert is open, and an `aria-live` Dialog trigger unreachable under its modal **(verified)**. Select and Menu close with Escape on the popup, so nothing depends on the backdrop's cut-out (`probes/forms/select-close.test.tsx:12,55`).

**Why the bridge guards itself.** Scripted writes ignore `readonly` and `disabled`, read-only native checkboxes and radios toggle, a disabled Base UI switch toggles through its hidden input, and covered or CSS-hidden buttons still run their handlers (`probes/forms/text.test.tsx:88`, `docs/research/probe-round-2.md` A5, `probes/forms/choices.test.tsx:301,325`, `probes/overlays/popups.test.tsx:94`). The final guard (§8) checks all of this in one synchronous task with the dispatch.

A failed hit test reports the cover message (§6.7) when a native modal or an active backdrop's portal covers the target. Otherwise it reports `{ref} isn't available to agents now.` (`agent.ts:3078`).

### 4.7 Marks and redaction

These rules follow UI SDK (`marks.ts:22–43`, `registry.ts:183–190,231–282`) **(verified)**. Marks are looked up along the owner chain (§4.3).

- **`data-agent-hidden`.** The component is off-limits and absent from all three tools. A step that names it fails with `"{ref}" isn't available to agents here. Ask the person.`
- **Secret.** A component is secret when any of these holds:
  - `data-agent-secret` is on its owner chain;
  - one of its parts matches `/\b(password|current-password|new-password|one-time-code|cc-[a-z-]+)\b/i` against `type + " " + autocomplete` (`registry.ts:231–235`);
  - it is an `input[data-length]` in a Base UI OTP Field group. The group's rendered root can wrap the group and is followed by the field's hidden companion input. This also covers slots without `autocomplete="one-time-code"`.

  Secret status is sticky for the life of the anchor. Tool results redact filled secret values and omit secret item lists and numeric bounds. The displayed value of a secret Select or combobox is excluded from its component name. Errors on secret items omit their labels, values and supplied arguments. `expect` refuses secret fields. Text writes in secret inputs and textareas skip value comparison. Other actions on secret controls use their normal postconditions.
- **Native options.** `setValue` matches only the listed value and label, which omit marked descendant text from options that derive their value from their text (§5).
- **Private-node set.** Each scan computes this set once. It holds every element inside `[data-agent-secret]`, links in a secret component's parts, and every element referenced by `aria-describedby` or `aria-errormessage` of a secret field, together with their descendants. When a combobox is secret, the set also covers everything in its Root's own markup that can carry selection text (chips however they are wrapped, also chips that come before the input, the trigger's content, an inline or popup list), except the field's own label. A label that wraps the input keeps its own words; the chips in it are private. Base UI's Field error is such a referenced node (`BUI field/error/FieldError.tsx:59–69`) **(verified)**. `textOf` skips the set wherever it runs (§4.4), so a secret field's error is absent from its name, from the row around it and from a dialog's `text`. A secret field's own `text` reads `"[redacted]"` when it has any.
- **Final check before returning.** Before a result is returned, every ref it mentions in `steps[].changes`, `gone`, `open`, `appeared`, `values` and error messages is checked against the current scan. A ref that is now off-limits is dropped from all of them. A ref that is now secret is redacted, including earlier captures (`agent.ts:1482–1493`). Text is checked for marks when it is captured, not later (§15).
- **`data-agent-confirm`.** For each affected element, the closest mark on its owner chain supplies `confirm`. The affected elements include the component root, the dispatch target, the chosen item, and the displaced items (§8). Each mark is trimmed and cut to 200 characters; an empty mark becomes `This needs a person.` Distinct marks are joined with `; `.

## 5. Drivers in the MVP

**Click** means `HTMLElement.prototype.click.call(el)`. Select options reject a detail-1 `MouseEvent` (`probes/overlays/benchmark-task.test.tsx:162 > the benchmark needs a tab commit and a compatible Select activation event`) **(verified)**.

**Write** means the value setter from `Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value")`, then `new Event("input", { bubbles: true })`.

**Every absolute action reads its state first.** If the state already matches the request, the step succeeds with no dispatch. This is re-read after every await (§8). Only `toggle` inverts unconditionally.

- **Radio and tabs:** "matches" means the resolved item is the selected one.
- **Base UI Select:** the closed trigger never establishes a match (see its row).
- **Secret text field:** a `setValue` skips this check and value verification, so the success flag cannot confirm a guess (`agent.ts:3172–3186`).

**Cleanup.** After a failure, the driver closes only a popup that this step opened and that a fresh read shows is still open. A popup that was already closed, or one the person opened, is left alone.

**Open wait** is up to 60 frame pairs. It waits for the popup to be shown with nonzero opacity. A DOM mutation can wake the first pair as soon as the popup meets that condition. **Take wait** is up to 30 frame pairs. Both waits cross a task boundary before their first readiness check (§6.5).

| Kind | Recognised by | State, items | Actions and how they are driven | Readiness / postcondition | Evidence and caveats |
|---|---|---|---|---|---|
| `combobox` | Recognised only from Base UI 1.9.0 markup. `Combobox.Root` renders no element: its children, then a hidden companion (`input` with `aria-hidden=true` and `tabindex=-1`), then one `input[type=hidden]` per selected value of a named multiple Root (`BUI combobox/root/AriaCombobox.mjs:1204–1296`) **(verified)**. The anchor is an `input[role=combobox][aria-haspopup=listbox]` (input outside the popup) or a `button[role=combobox][aria-haspopup=dialog]` (`Combobox.Trigger` with the input inside a `role=dialog` popup, `BUI combobox/trigger/ComboboxTrigger.mjs:138–147`), followed by such a companion with no other combobox in between; the input of the trigger's own popup, portalled into a container there, does not count. A container belongs to the combobox only inside the Root's own markup, which never contains the companion, and only if it holds this one input: the chips container is a `role=toolbar` (`Combobox.Chips` once it holds a chip, `BUI combobox/chips/ComboboxChips.mjs:33`) or `data-slot=combobox-chips` (shadcn), and stays recognised when emptied. A chip is a descendant with `tabindex=-1`, no role, and not an input, button or link (`BUI combobox/chip/ComboboxChip.mjs:97`); chips that read empty while hidden value inputs or the marker show a selection give no value. A `role=group` there is `Combobox.InputGroup`; its `button[aria-haspopup=listbox]` triggers are claimed but never clicked. Mode is a fact, taken from the first of: the open list, multiple with `aria-multiselectable=true` (`BUI combobox/list/ComboboxList.mjs:75`) and single without it; a companion with a `name` or a value, single (a multiple Root's companion has neither); chips, or hidden value inputs, multiple. Hidden value inputs count only after a companion with neither name nor value, and only while they share one `name`, so a form's own hidden input after the Root is not a value. An empty unnamed Root shows neither until its list opens. | `value`, `open`, `required`, `placeholder` and items from the open list. Single: the input's text (none for a closed popup-mounted input). Chips: the chip labels. Multiple without chips: `[]` when `data-placeholder` is on the trigger or input group (`BUI combobox/trigger/ComboboxTrigger.mjs:128`), or, where there is neither, a named Root has no hidden value inputs; otherwise the selected options of an open list with no search typed; otherwise none. Unknown mode: no value. | An action that needs the mode opens the list first to read it. `setValue(label)` clicks a unique folded-exact option, named by its `aria-labelledby` targets, `aria-label` or content, typing a real `InputEvent` to filter only where the result stays readable: an outside single input, a popup-mounted single input whose option is not shown, or chips. Autocomplete accepts unmatched text when its form companion follows it, and is satisfied with no dispatch when its closed input and companion already hold that text. With chips, a string adds one option and a list replaces the selection through verified individual changes. Without chips, a string adds an option shown in the unfiltered list, provided the list shows as many selected options as the hidden value inputs hold, and `clear` or `setValue([])` deselects the shown selected options. `setOpen(bool)` opens with the anchor (a click on the trigger, ArrowDown on an outside input) and closes with Base UI's hidden Dismiss control or Escape. Triggers, options, chip removal buttons and the Dismiss control that are links or inside links are refused. `clear` is listed for an outside input that is single or whose mode is not yet known (the action opens the list to find out), chips, or a multiple picker whose empty selection can be shown (marker or named Root); never for a popup-mounted input until its list has shown it multiple, since Base UI cannot clear a single one from its list. | Never from typed text or an unchanged stored value. Outside single: the companion changed (or the option was already selected) and the input shows the option's label. Popup-mounted single: the companion changed, then the reopened, unfiltered list shows the option selected; an option already selected must leave the companion as it was. A popup display does not show which option is selected, so a repeated request opens the list to read it. Chips: the chip labels, compared as a multiset. Without chips: the open list's selected labels, compared as a multiset; a clear also needs the empty marker or no hidden value inputs. Where hidden value inputs or the empty marker can re-check the result, including an addition that was already selected, the step closes the list it opened; otherwise the list stays open and the step result says so, so that later steps re-check it there. A step that changed nothing closes what it opened. A failed write puts back the search text it typed and reports a changed selection (for a multiple Root, its hidden value inputs), remaining search text (also in an input that was replaced), or a popup now closed or still open. | `test/components.test.tsx` mounts Combobox and Autocomplete in every layout, including bare and dialog-mounted inputs. |
| `number-input` | A native `input[type=number]`, or a NumberField display input whose nearest root is immediately followed by its matching Base UI companion. Match any explicit display name or form association, and require a unique display input for that root. Base UI can assign an external form directly to the companion. | Numeric `value` or `null`, `required`, and available bounds and step. | `setValue(number)` writes to the native number input and fires `input`. For NumberField, `focusout` on the visible field commits the change. Base UI stepper buttons remain buttons. | Read the exact numeric value from the native input or the NumberField companion. Report a clamp as a value mismatch. | `test/components.test.tsx` covers commits, locale, bounds and native inputs. |
| `slider` | `input[type=range]`. Base UI thumbs carry `aria-orientation` and `aria-valuenow` below a thumb with `data-index`. Use the oriented group as the hit surface for these thumbs or a linked, clipped React Aria range. | Numeric `value` or a list of thumb values, and available bounds and step. | `setValue(number)` or `setValue([numbers])` writes native values and fires `input`. Range values must be in ascending order. | Read each thumb after the event. Report clamped or snapped values as mismatches. | `test/components.test.tsx` covers native, single and range sliders. |
| `input`, `textarea` | `textarea`, or an `input` whose type is not checkbox, radio, hidden, number, range, file, submit, button, reset, image or color, with no `role=combobox` and no `aria-roledescription` | `value`, `required`, `placeholder`, and `text` from `aria-describedby` targets | `setValue(text)`, `clear`: write | `el.value === text` | `probes/forms/text.test.tsx:69`, `probes/forms/native.test.tsx:79` (textarea). Number fields and comboboxes have their own drivers. |
| `button` | Unclaimed `button`, `[role=button]`, or `input[type=submit\|button]` | none | `press`: click. On non-HTML elements dispatch a bubbling click event. | settle (§6.5) | `probes/forms/choices.test.tsx:229` |
| `link` | Unclaimed `a[href]` or `[role=link]`, named like a button. | none | `press`: click. Check the matched element and any backing anchor for non-self targets and download attributes. Refuse these and `javascript:`, `mailto:` and `tel:` URLs before dispatch. Without the Navigation API, only a fragment link to the current document can be pressed. | Listen for `navigate` from before the click through settle and the result window. Cancel any cancelable event whose destination is another document and fail the step. Same-document navigation passes. | A handler can traverse to another document through history. The browser does not allow the guard to cancel that traversal and the pending call is lost (§15). A button, tab, accordion trigger or NavigationMenu trigger that is, or is inside, an `a[href]` keeps its own kind and is clicked under the same listener, without the refusals (§6.5). |
| `select` | `button[role=combobox][aria-haspopup=listbox]`, named via `aria-labelledby` (`BUI select/trigger/SelectTrigger.tsx:84,141`) **(verified)** | `value` (display only): `null` with `data-placeholder` (`BUI select/trigger/SelectTrigger.tsx:218–226`), otherwise the trigger text. `open`: `aria-expanded`. Items: `role=option` in the linked listbox while open. | `setValue(label)`: if closed, ask, open and record the opening. Then: `aria-multiselectable="true"` means clean up and fail with `select {ref} takes no setValue now. It takes: setOpen.` Resolve the option. If it has `aria-selected="true"`, clean up and succeed with no click. Otherwise click it. `setOpen(false)`: Escape on the listbox. | The display verifies the change when the list is closed and the trigger text changed to a folded match for the requested option's label. If the trigger initially matched the selected option and stays unchanged, fail conservatively. Otherwise read the requested option's `aria-selected`, including when the trigger text already matched the requested label before the click. Reopen the list if needed and close it with Escape if the step reopened it. | `probes/forms/select.test.tsx:42,126` (a veto closes the list and keeps the value). `select-close.test.tsx:12`. `BUI select/popup/SelectPopup.tsx:442`, `select/value/SelectValue.tsx:47–57` (arbitrary display) **(verified)**. Verifying a custom `Select.Value` by its option can require an extra open and close. |
| `select` (native) | `select:not([multiple])` | `value`: the selected option's label. Items use `option.value`. For an implicit value, omit marked descendant text from the listing. | `setValue`: resolve the option using its listed value or label, write its DOM value with the `HTMLSelectElement` value setter, then dispatch a bubbling `change`. `input` alone does not reach React. | selected option matches | `probes/forms/native.test.tsx:91` |
| `switch`, `checkbox` | `[role=switch]`, `[role=checkbox]`, excluding native checkbox inputs | `checked` from `aria-checked` (`"mixed"`) | `setChecked(bool)`: click the role element | `aria-checked === String(bool)` | `probes/forms/choices.test.tsx:28,58`. Gates: the root and its companion input. |
| `checkbox` (native) | `input[type=checkbox]` that is not `aria-hidden` (§4.3) | `checked`: `.indeterminate ? "mixed" : .checked` | `setChecked(bool)`: click. **Mixed:** one click clears `.indeterminate` and flips `.checked`, so the bridge clicks only if `bool === !.checked`. Otherwise it fails before any click with `setChecked on {name} didn't take: it is still "mixed".` | `.indeterminate === false && .checked === bool` | `probes/forms/native.test.tsx:117,128` |
| `radio` | `[role=radiogroup]`, named by the group | `value`: the checked member's item value. Items: `role=radio` members; `value` is the companion `input.value`, otherwise the label. | `setValue(value or label)`: click the member | `aria-checked="true"` | `probes/forms/choices.test.tsx:125,173` |
| `radio` (native) | `input[type=radio]:not([aria-hidden=true])` outside any `[role=radiogroup]`. **Group:** same `name`, same `.form` (or both null), same root node. **An unnamed radio is its own one-member group.** The anchor is the first member in document order. Named by the accessible name of a fieldset that contains every member, including a Base UI Fieldset labelled by a `div`. | as `radio`. Items take their value from `.value` and their label from the radio's `labels`. Read back through `.checked`. | as `radio` | the `.checked` property | `probes/forms/native.test.tsx:140,151` (equal names in two forms, a `form=` owner, unnamed radios) |
| `tabs` | `[role=tablist]` | `value`: the label of the `aria-selected` tab. Items: `role=tab`. | `setValue(label)`: click the tab | `aria-selected="true"`. Wait for a linked panel (§6.5). | `probes/overlays/panels.test.tsx:8`. The panel attaches one commit later (`probes/overlays/benchmark-task.test.tsx:184–189`) **(verified)**. Reveal holder, replacing. |
| `accordion` | The parent of elements with `data-index` whose header holds `button[aria-expanded][data-index]`; named by the root's own ARIA label when the app gives it one, otherwise unnamed | `value`: labels of the open items. Items: the triggers. | `open(label)`, `close(label)`: click only if the state differs. `toggle(label)`: click. | `aria-expanded="true"` for open and `"false"` for closed. Wait for a linked panel (§6.5). | `probes/overlays/panels.test.tsx:78,175`. `BUI accordion/trigger/AccordionTrigger.tsx:61–62` **(verified)**. Reveal holder. |
| `navigation-menu` | Triggers carrying `data-base-ui-navigation-menu-trigger`, grouped by their list. The active trigger links to its popup. | `open`, `value` as the active trigger label or null, triggers as items and links in the open content as buttons. | `setValue(label)` clicks the requested trigger if inactive. `close` clicks the active trigger. `setOpen(bool)` sets the state of an item named by its label. `press` opens a named item or clicks a named link in the open content. A ref naming an item with press text opens that item if needed and limits link matching to its content. A miss closes the item if the step opened it and reports it as open if the app refuses the close. With press text and a closed menu, a ref naming the menu prompts for an item. | Verify `aria-expanded` and wait for linked content. | Base UI 1.9.0 sets the trigger marker and exposes `aria-controls` while active. An explicit step opens or closes an item (§7). A click on a link-backed trigger runs under the navigation guard. |
| `collapsible` | Unclaimed `button[aria-expanded]` without `aria-haspopup` or the NavigationMenu trigger marker, named by itself | `open` | `setOpen(bool)` is listed and clicks only if the state differs. Bare `press` and `click` are toggle aliases. | As accordion. If the trigger disappears on close, its prior panel must be detached or hidden. If no panel was linked, the trigger's disappearance counts as closed. | A closed Base UI collapsible trigger carries no Base UI-specific attribute (`BUI collapsible/trigger/CollapsibleTrigger.tsx:49–62`, `BUI utils/collapsibleOpenStateMapping.ts:13–24`) **(verified)**. It could be any app button, so it is **never** a reveal holder: only an explicit step on it clicks it. |
| `menu` | `[aria-haspopup=menu]` on a trigger, including a direct menuitem child of a menubar. A shown, unclaimed menu popup is its own component. A submenu linked by its trigger's `aria-controls` or the menu's `aria-labelledby` is excluded. | `open` | `press(text)` follows the ladder in §6.3. If the menu is already open, its items are matched first and the trigger is not clicked: a second click would close it (`BUI menu/trigger/MenuTrigger.tsx:195–202`, `probes/forms/select-close.test.tsx:55`). If it is closed, ask, click the trigger, record that this step opened it, open-wait, and match `menuitem` / `menuitemcheckbox` / `menuitemradio`. `setOpen(false)`: Escape on the popup. A triggerless menu can be used or closed while open. | Open: `aria-controls` names an element inside a shown popup. Closed: the popup is detached or hidden. **Radio item:** its `aria-checked="true"`. **Checkbox item:** `aria-checked` inverted. | `probes/overlays/menus.test.tsx:14`. The 24 row menus are told apart by trigger id (`probes/overlays/benchmark-task.test.tsx:97–110`). A radio item is checked when its value equals the group's (`BUI menu/radio-item/MenuRadioItem.tsx:50`) **(verified)**. |
| `dialog`, `alert-dialog` | Open: a shown native `dialog[open]`, or a shown `[role=dialog]` or `[role=alertdialog]` whose `aria-modal` is not `"false"` (that excludes toasts, `[STRUCT: Toast]`). Closed: a trigger with `aria-haspopup=dialog`. Named by the popup's `aria-labelledby` when open, else by the trigger. | `open`. `text`: the title, the description, then body text up to 1,500 characters. | `press(text)`: if closed and there is a trigger, ask, click the trigger, open wait, then click the match. `setOpen(true)`: click the trigger. `setOpen(false)`: send Escape to an ARIA popup. For a native dialog, dispatch a cancelable `cancel` event and call `close()` if allowed. | Open: a shown popup. Closed: detached or hidden. A native dialog is closed when detached or its `open` property is false. | `probes/overlays/popups.test.tsx:15`. The benchmark's alert has no trigger (`probes/overlays/benchmark-task.test.tsx:112–117`) **(verified)**. A Popover looks the same and lists as `dialog`, closed or open (`test/components.test.tsx`). |

## 6. `act`

### 6.1 Validation

The whole call is validated before anything runs, using UI SDK's checks and messages (`agent.ts:847–919`, `[SDK §4]`). Each message ends with ` No step ran.` The call must satisfy all of these:

- The input is exactly `{ steps: [...] }`, and the list is not empty.
- Each step is an object with a non-blank string `ref` and a non-empty string `action`.
- `args`, when present, is an array.
- A step has no keys other than `ref`, `action` and `args`. An extra key gets the hint `A value goes in "args"…`.
- `/^set[A-Z]/` actions and `expect` have a first argument. A scoped `setValue` may omit it when naming a menu radio item.

`quoted` renders JSON, cut at 60 characters with `…`. Argument types are checked when the step runs.

### 6.2 Resolution order

Each step resolves its target in this order. The order ports `agent.ts:1227–1370`, `1767–1794`, `2091–2228` and `2331–2340` **(verified for 1227–1370 and 1767–1794)**.

0. **Quiet.** Wait for `quiet()` (§6.5).
1. **Live refs and labels.** Scan and try an exact live ref, including link refs. If no ref matches and `ref` has no `>`, try these control tiers in order:
   - a folded exact label from a source other than a placeholder;
   - the contiguous whole words of `label + " " + row`, using only the row when the label comes from a placeholder;
   - a folded exact label of one of the component's public `items`;
   - the folded kind, or a kind ending in `-{ref}`.

   Use the first tier with candidates. Break ties within that tier with these rules, in order:
   1. keep the candidates whose own actions include the action. If none do, keep candidates that take it through an alias, when there are any. A plain button wins a `press` tie with a collapsible.
   2. keep the one open popup, if all candidate labels match exactly or none do;
   3. take an own button that is the sole trigger of the other candidates;
   4. take the one exact label whose row every other candidate shares;
   5. for a press with text, take the own button whose text contains the words.

   If a tie remains, fail with `"{ref}" names {n} components: …`. For a standalone button named without its ref, a text `setValue` alias requires matching press text to end the lookup.
2. **`Place > Name`, live** (only when `ref` has `>`). Try these in order:
   1. A component whose label folds equal to the whole string. Nothing else is tried here: no whole words, no rows, no items, no kind. A row that happens to contain the words cannot capture a scoped step (`agent.ts:2160–2178`) **(verified)**.
   2. The live tiers for `Name`, restricted to components in a matching section or tab. `Place` can name one section, give a `>` path, or combine complete labels of enclosing sections.
3. **Whitespace split, live** (only when `ref` has no `>`). Try each split into `Place Name` where `Name` is an exact label inside a matching live section.
4. **Late arrival.** If the immediately preceding step of this call pressed a button, menu item or link, the step has a deadline of 500 ms after that press step ended. The bridge retries the following checks every frame pair until that deadline.
   - steps 1–3;
   - a value, checked state or row-text mismatch for `expect` on a resolved target (§6.4);
   - matching the requested button in an owner that is already open (§6.3);
   - a failed hit test on the resolved target (§4.6).

   A popup opened within a step also gives the remaining hit test a 500 ms window.

   App timers can fire after `quiet()` returns. In the original probe, a dialog opened from a 150 ms timer after the settle (`docs/research/probe-round-2.md` C4, `probes/overlays/quiet.test.tsx:112`). A component first seen during the retry has its name and state recorded at that moment, and it joins the step's `gone` baseline (§6.6).
5. **Open-owner fallback.** For `press` with no args: the exact-text non-link button inside the unique innermost open popup that passes the hit test without scrolling. Naming the owner and passing the button text lets dispatch scroll after approval.
6. **Exact link names for a press.** When no live control matches, try an exact name on a visible link, including links listed under an open popup's buttons. A match by live ref already resolved in step 1. An ambiguous link name gives the standard ambiguity error. A control that resolved with an item still to look up goes through the control lookup in steps 7–8.
7. **Look behind** (§7). Apply steps 1–3 to the controls each place reveals. A `>` ref stays literal-or-scoped. Save any revealed links for the end of step 8.
8. **Fallback lookup.** After look-behind, try the following rules. Each requires a unique match. `expect` skips these rules.
   - A public text field can match by its placeholder.
   - A public item can match when its label contains the ref or argument as contiguous whole words and no exact item matches. This lookup order applies when the item match determines which component to use. Multiple matches in one component are an item ambiguity (§6.4).
   - When the ref names a tab or accordion item and the holder has no exact item for the argument, look inside the named panel for a unique public component that accepts the action and has the requested item. Prefer an exact item inside the panel, then a whole-word item on the holder, then a whole-word item inside the panel. Use the look-behind guards to enter the panel and include any safety skips in a miss. Restore a panel entered for this lookup if the lookup misses or is ambiguous.
   - In a revealed popup, or one that gained buttons when a place was entered, a bare press can use step 5 to match an exact non-link button.
   - For `Place > Name`, search sections and tabs before popup owners. When a unique closed menu or dialog owner matches `Place`, use the press ladder on its buttons. A menu can also supply `Name` for `setChecked` or `setValue`. Prefer an exact owner or trigger label over whole words, and ask before opening the popup (§6.3).

   After the section and tab search, a scoped ref can also use the live tiers for `Name` inside one component matched by `Place`, including an open popup owner. For `expect`, match that component by exact label or kind. Links cannot be owners.

   For a press, once the control lookups have found nothing, try an exact link name in a revealed place. Then try the contiguous whole words of a live or revealed link's name, requiring a unique match.
9. **Miss.** The error lists labels, places and cover as in `agent.ts:1324–1369`. A guessed name also gets the outline (§7).

### 6.3 Press matching

This ports `agent.ts:1621–1735` **(verified)**.

- **No text:** click the own button (the button itself, the trigger of a closed popup, or the trigger of a collapsible). A collapsible press verifies the toggled state as for `setOpen`. A collapsible press with text toggles it only if the text folds to the same value as its label or repeats the step's exact `ref`. Other text fails with the no-button error.
- **With text:** search `buttons(found)` plus the own button, in three tiers: folded exact text; contiguous whole words; then a button of at least two words whose first word matches and whose remaining words appear in order in the request. Two matches in the same tier fail with `"{text}" names {n} buttons in {ref}. Use the whole text of one.` A link among a popup's buttons is matched by its accessible name. Within one tier a button or menu item is taken ahead of a link, so a link never makes an existing match ambiguous. Across tiers the better match wins, so a link named exactly is pressed ahead of a button that only contains the words: both labels are listed in `buttons`, and the name is the only handle a popup button has.
- **Order:** an open owner's buttons are matched first, retrying until the late-arrival deadline (§6.2). Only a closed owner is opened: ask, click its trigger, then rematch every frame pair until the open wait ends. If nothing matches, clean up (§5) and fail with `No button "{text}" in {ref}. Buttons: {list|none}.`
- **Disabled match:** clean up, then fail with `"{button}" in {ref} is disabled now.`
- **Aliases:** `click` means `press`. `setValue(text)` on a press-only control means a press. Links accept `press` and its `click` alias. A tab, accordion or NavigationMenu item named by its label with a bare `press` becomes `setValue` or `open` on its holder (`docs/research/ui-sdk-bridge.md` §4). Pressing an already-open NavigationMenu item leaves it open. On a named NavigationMenu item, `setOpen(true)` opens that item and `setOpen(false)` closes it if open. On an accordion, `setValue` accepts a single item or a list and issues an `open` for each requested item that is closed. The bridge issues no closes and verifies that the requested items are open. In a single-open accordion, the page itself can close an item when another opens.
- **Scoped popup buttons:** Use the same press ladder on the owner's buttons only. A secret owner's buttons require exact matching in this scope. For ambiguous public matches, the error also names the matching buttons. `setChecked(bool)` on a named menu checkbox satisfies the request if it already has that checked state and otherwise presses it. `setChecked(true)` and `setValue` select a named menu radio item by the same rule. In a scoped `setValue`, the name after `>` identifies the item. The argument may be omitted or must fold equal to that item’s label. A mismatch fails with the no-item error and the menu’s items. A popup opened for a satisfied or failed request is cleaned up. A successful press may leave the popup open if the button keeps it open.
- **Result:** `Pressed "{text}"`, plus `, after opening {ref}` if the press opened it, plus `. {ref} is closed now.` if the component ended closed or gone, otherwise `.` (`agent.ts:3311–3349`) **(verified)**.

### 6.4 Set, check and other actions

| Action | Accepts | Errors (UI SDK templates) |
|---|---|---|
| `setValue` on input or textarea | A string, or a number stored as text, up to `maxLength` | `setValue on {name} takes text, not {json}.` / `…takes at most {n} characters, not {m}.` |
| `setValue` on a combobox | A folded-exact option label. Autocomplete also accepts free text. Multiple chips accept a label to add or a list for the desired selection, including an empty list. A multiple combobox without chips accepts a label to add, or an empty list where it lists `clear`. | `No item "{arg}" in {name}. Its items: {first 20}.` |
| `setValue` on a number input or slider | A finite number, or for a range slider one finite number per thumb, in ascending order. | `setValue on {name} takes a number, not {json}.` / `…takes a list of {n} numbers, not {json}.` / `{name} needs slider values in ascending order.` |
| `setValue` on select, radio or tabs | An exact item value, a unique folded exact label, or a unique label containing the argument as contiguous whole words, in that order. Secret items require an exact value or label. When the argument would change which component is chosen, the exact lookups in §6.2 run first. A list is refused. | `"{arg}" names {n} items in {name}: …` / `No item "{arg}" in {name}. Its items: {first 20}.` / `"{label}" in {name} is disabled now.` |
| `setChecked`, `setOpen` | `true` or `false` | `{action} on {name} takes true or false, not {json}.` |
| `open`, `close`, `toggle` on an accordion | One item, matched as for `setValue` above. An argument-free call on the holder uses its sole item when it has exactly one. | `{action} on {name} takes one of its items: {labels}.` / `…takes one item, not a list.` |
| `clear` | nothing | — |
| `expect` | The value, checked state, open state, or row text it must have now | `{name} is {now}, not {asked}.` / `{name} is private, so expect can't check it.` |

`expect` compares `checked` first, then `value`. When `open` is the only state, a boolean argument checks `open`. Strings compare folded. The complete list of selected labels may stand for the selected values. When the complete value is unreadable, a visible selected item can satisfy a string argument. Empty string, `null` and `[]` are equal, and a one-element list equals its scalar. A state mismatch reports that state as `{now}`. When a control has a checked state or value that cannot be read, `expect` reports that it is unreadable and suggests opening the control if it is closed. For controls with neither checked state nor value, `expect` checks strings against whole words of `label + row` and reports the row text on a mismatch. An action outside the component's intrinsic actions (§4.6) fails with `{component} {ref} takes no {action} now. It takes: {actions|nothing}.` (`agent.ts:2504`). Advisory cover never causes this error.

### 6.5 Waits and verification

- **`frames()`.** Two animation frames, or a 32 ms timer when `document.hidden` (`agent.ts:160–170`). A single-frame wait uses a 16 ms timer when hidden.
- **Readiness.** Cross one task boundary before the first readiness check so the app has a chance to commit the dispatched event.
- **`quiet()`.** Returns immediately after a successful settle if there has been no relevant mutation or dispatch since that settle and no element is starting, ending or closing. Otherwise it resolves after one frame pair where all three conditions hold.
  - no relevant DOM mutation was observed (a `MutationObserver` on `document` watches child-list and attribute mutations throughout the subtree and ignores `style` changes);
  - no element matches `[data-starting-style], [data-ending-style]`;
  - no open native dialog or `role=dialog|alertdialog|menu|listbox` element with `data-closed` is still connected and visible.

  The agent creates the observer with the bridge, connects it during `act` or a closed walk, and disconnects it when the operation finishes. Each dispatch marks the page dirty immediately. The wait is capped at 60 frame pairs, about 2 s. At the cap the step proceeds. `quiet()` runs before each step resolves and before the result is assembled.

  The original two-pair settle probe took 3 frame pairs for the alert to mount, 3 for it to leave, 2 when idle, and 12 for a 300 ms styled exit (`probes/overlays/quiet.test.tsx:61,112,153`, `docs/research/probe-round-2.md` C1–C6).
- **Verify.** When `run` returns `expect`, poll `read` every frame pair for up to 30 pairs (`patience`, `agent.ts:173`). A controlled parent can accept within that window. Verified changes, including explicit popup `setOpen` dispatches, settle for at least two frame pairs and cross a task boundary before checking the postcondition again. A later step starts after another task boundary. Select choices, tab and accordion changes, collapsible changes, and menu radio or checkbox presses also allow at least two frame pairs in their initial settle. If the value is unchanged or has returned to its prior state, fail with `{action} on {name} didn't take: it is still {json}.` If it changed to something else, fail with `…took {now}, not {asked}. It is {now} now.` A NumberField clamp to its existing bound also reports this mismatch.
- **Recheck earlier values.** Before running each step and after the final settle, use the current scan to check the values written since the last dispatched press or, until the first press, since the start of the call. Check the text of non-secret inputs and textareas, combobox values, number inputs, slider values, checkbox and switch state, radio group values, native Select choices, and Base UI Select choices whose trigger text identifies the option. Skip secret controls, controls no longer listed, and Select choices that need the list reopened to verify. Tab selection, accordion and collapsible state, popup open state, and menu item state are outside this check. A later action on the same control supersedes the earlier one. `expect` leaves the earlier check in place. If another control changes a tracked value, the earlier step fails. For example, unchecking one item may clear an earlier request to check “Select all.” Check tracked values before dispatching a press. Stop tracking the earlier writes after a button, collapsible trigger, menu item or link click dispatched for a `press` or `click` step. Setting a menu item via `setChecked` or `setValue` keeps those checks in place and still starts the late-arrival window when it dispatches a press. The check adds no wait or dispatch.
- **Linked panels.** The control's state in §5 decides the result. Within the verification window, wait for a panel linked by `aria-controls` or reverse `aria-labelledby` to be shown on open, or detached or hidden on close. When there is no link or the window ends, the requested control state is enough.
- **Remounts.** Select and holder verification may read the replacement of a disconnected control when it reclaims the original ref.
- **Presses.** A press with no state uses `quiet()` to settle the step. Menu radio and checkbox readback uses the pressed node while it remains in the menu. A remounted replacement must have a unique exact label and role in the same group and position. A checkbox item that does not invert fails with `press on {name} changed nothing: it is still {json}.`
- **Verification cleanup.** After closing a menu or Select reopened to verify a choice, allow two frame pairs and a task boundary before checking for changes. Compare the Select companion input after verifying the choice and after closing, when available. Compare the Select trigger display or the menu trigger's text, label and row text in the two closed states. If the Select choice commits during the reopen, use the verified trigger text when it is comparable across open and closed states. Fail the step if cleanup changed that evidence.
- **Result window.** When the last dispatching step pressed a button or menu item, wait six frame pairs, then run `quiet()` before assembling the result. One navigation listener guards all covered clicks in a step. Once it cancels a navigation, the step stops dispatching, including cleanup. The step runs the result window and quiet settle before removing the listener. A cancelled navigation fails the step, and the error reports any partial execution.

### 6.6 Result assembly

This follows `agent.ts:1398–1616` and `3421–3499` **(verified)**.

- **`steps[i]`** is `{ step, ref, result?, changes?, gone? }`. `result` is omitted when it is `null` or `true`.
- **`changes`** diffs `value`, `checked`, `open` and `row` between the step's start and its end, for every component listed at the end. A component not listed at the start uses the state it had the first time this step saw it, which includes the look-behind walk. A popup that was open and has left the page reports `open: false`.
- **`gone`** lists refs listed at the step's start (or first seen during the late-arrival retry, §6.2) and not at its end, each as `{ref} {label}, {brief(row)}`. With more than 10, it lists the first 10 bare refs, then `and {n} more`.
- **`open`** lists components a step acted on that are still open. **`appeared`** lists components listed at the end but not at the start of the call, excluding those listed as disabled.
- **`values`** has one key per field: `"{ref} {label}"`, or `"{ref} {section} > {label}"` when labels collide.
  - It covers every listed component that has `checked` or `value` and is not open.
  - It also covers fields that were listed during this call and have since left, other than those seen only while looking behind. These report the last value read.
  - With more than 100 fields, it keeps first the fields that were acted on or changed, then adds `more`.
- **Before return,** the result goes through the final check in §4.7.
- **Failure:** the result is `ok: false` with `error: { step, message }`. The message adds ` The steps before this one stay done.` from step 1 onwards, and ` Send it again with the {step|N steps} after it, {N+1} steps in one call.` when steps remain.
- **Lost change:** `error.step` is the zero-based index of the earliest step whose value failed the recheck. `steps` still holds the steps that ran, including that step and any completed later steps. The message reports the value at the failed recheck, subject to §4.7, identifies which later steps already ran and were left in place, and gives the count of steps that did not run.

### 6.7 Error templates

Errors in `messages.ts` follow UI SDK templates. Secret errors omit or replace private text. `{name}` stands for `{label ?? component} ({ref})`. A failed hit test covered by a native modal or an active backdrop uses `{name} is behind {cover}, which is open. Finish that or close it first.` Here `{cover}` names the listed modal or the popup in the backdrop's portal, or reads `what is open` when there is none (`agent.ts:2382`).

A missing public item adds ` It is in {name}.` when its argument exactly matches an item of one other listed public component. The remaining-step instruction follows as usual.

A refused link press uses `"{label}" leaves this page. Ask the person to open it.` After more than one guarded click in a step, a cancelled navigation names the step without attributing it to a particular click. Tool listings and errors omit link destinations.

A lost change uses `The change to {name} didn't last: it is {now} now.` If later steps ran, add `Step {n} already ran and was left in place.` or `Steps {first}–{last} already ran and were left in place.` These step numbers are one-based. If steps remain, add `{count} {step|steps} didn't run.` The message is under 300 characters.

## 7. Looking behind what is closed

The algorithm follows UI SDK (`agent.ts:1796–2049`, `[SDK §5]`). The reveal holders are **tabs and accordions**. An explicit step opens a NavigationMenu item before a later step can find its content by label. The miss hint lists closed NavigationMenu items as places a step can open first.

1. **Holders.** List every live holder with intrinsic actions that is not off-limits, in page order. Skip any holder whose current selection or destination item carries a confirm mark (`agent.ts:1856`). When open popups can dismiss on outside interaction, only explore places whose trigger is inside the frontmost of them. This applies to listed open menus, listboxes and popups in Base UI portals, including Popover. The walk can explore outside inline ARIA dialogs and native dialogs opened with `show()`. Native modals block background dispatch in the hit test (§4.6). Nested popups take precedence over their owners, then uncovered popups take precedence over covered ones. For overlapping popups, use browser hit order, with popup DOM order as the fallback.
   The walk skips items whose trigger is or is inside an `a[href]`, including when restoring the current selection would click one. The exception is a tab linked to a fragment in the same document, with a target in the current context and no download attribute.
2. **Additive places first.** These are closed accordion items in holders with no other item open. Opening one cannot displace anything, whatever the accordion's single or multiple mode, because the DOM does not expose that mode.
3. **Replacing places next.** These are unselected tabs, and closed items in an accordion that already has an open item, because single mode closes the open one (`BUI accordion/root/AccordionRoot.tsx:74`).
4. **Nested passes.** Each newly revealed holder gets its own pass.
5. **Budget.** A step probes at most 24 places before re-entering the matching route. When an open popup restricts the walk, places outside it are excluded before the walk spends this budget.

**Each enter** runs through `Dispatch.run` as a speculative op (§8):

1. Ask `setValue [label]` on tabs, or `open [label]` on an accordion. **Approving an enter also approves its exact inverse.**
2. Read `before`, dispatch, then apply the control and linked-panel waits in §6.5. After a linked panel is shown, wait one frame pair and cross a task boundary before reading the destination. A place without a shown linked panel waits one animation frame.
3. Record the transition as `Entered`:
   - `holder`: the holder's node;
   - `before`;
   - `after`: the tab selected, or the item open;
   - `displaced`: items open in `before` that the bridge's click closed.

   Once the control reports the requested state, read what the transition revealed, including when a linked panel's wait reaches its cap.
4. Read: test for a match, or capture entries for a `closed` query.
5. Restore, in `finally`.

**Restore** runs only when all of these hold:

- the entered item is still selected or open in `holder`, and nothing is selected or open there that `after` did not hold (a person closing another item does not stop the restore);
- no element the restore would touch has gained a confirm mark;
- every element it needs resolves uniquely;
- the restore trigger is inside the frontmost popup that dismisses on outside interaction, when one is open;
- the restore trigger passes the same link check as an enter;
- the click displaces no panel holding edited text input as defined below.

Otherwise it is skipped (compare `agent.ts:3100`). Restore asks nothing.

- **Tabs:** click the `before` tab.
- **Accordion:** click the opened item's trigger, then reopen only the `displaced` items that are still closed.

After each restore click, wait for the control and any linked panel as in §6.5. Wait one animation frame after the final readiness wait.

**Outcome.**

- **One route matches.** Re-enter it, asking `allow` again for each holder that needs a change. Match the original step against the entries revealed by the route and leave it open. A place that is already selected and ready needs no click or restore.
- **Several routes match.** Fail with `"{name}" is in {n} closed sections: {paths}. Put the one you mean first, like "{leaf} > {name}".`
- **A guessed name misses.** Fail with the outline `Behind what is closed: {place}: {first 8 labels}[ and N more].` Each place lists newly revealed labels up to the number of occurrences it adds compared with the start of the walk. Omit a place when it adds no label occurrences.
- **A safety guard skips a place.** A lookup failure appends a sentence naming the skipped place and the open popup, panel with unsaved input, or link trigger that caused the skip. If the walk skips a restore, it names the blocked restore. The note stays under 200 characters and omits secret labels.

**`query({closed: true})`** follows the same walk guards and 24-place budget. It captures each newly listed entry once per ref, keeping the first capture, as `{...entry, offPage: true, section: full path, actions: []}`. If a place adds buttons or links to an already listed public owner, it captures that owner's added buttons in an off-page entry for the place. Matching text can find that entry by a revealed button's label. Within controls and within links, live entries come first, then captures in walk order. Use `kind: "link"` or matching `text` to return individual standalone links. When a query returns both controls and links, all controls come first before applying the 100-result cap. A `closed: true` query without `text` or `kind` counts the current links in a trailer. Without `text` or `kind`, each section keeps its first 3 distinct rows. The rows dropped are counted into the `more` entry (`agent.ts:3658–3682`) **(verified)**. On the benchmark page this returns:

- the 4 live General entries;
- 3 member menus (Ada, Ben, Chloé), each with `section: "Members"`;
- the accordion, with `section: "Notifications"`;
- 3 Email switches, with `section: "Notifications > Email"`;
- 2 Slack switches, with `section: "Notifications > Slack"`;
- `{ref: "more", component: "more", more: 21, use: "query", actions: []}`.

When a safety guard skips an enter or restore, the closed query appends a `closed` trailer naming the skipped places in `closed` and giving the same reason in `note`.

**Base UI specifics.**

- **Closed content is unmounted** (`[STRUCT: Tabs]`, `[STRUCT: Accordion]`). Reading it means entering it, which runs the app's callbacks with `currentAgentStep()` set.
- **Leaving a panel can unmount it** and reset uncontrolled state inside. Before every speculative enter and its inverse clicks, the bridge checks every panel linked to a control the click could displace, through `aria-controls` or reverse `aria-labelledby`. It skips the click if a textarea or eligible input's value differs from its browser-normalized default. Checkboxes, radios, selects, hidden inputs and button inputs are excluded. Both controlled and uncontrolled toggles can have `checked` different from `defaultChecked`, so that signal also flags toggles whose state survives a remount. Additive enters displace nothing. The guard is checked again after any approval await.
- **Explicit destinations** can still displace a panel with edited input. This includes actions resolved directly on a live holder, such as a tabs `setValue` or an accordion `open`, and an enter whose destination label is a complete segment of a scoped ref like `Billing > Auto renew`. The latter still goes through walk approvals and popup checks. Any other enter along the route, and every restore, still checks for edited input.
- **Kept-mounted closed content** is not `shown`, so it is entered like any other closed place.

## 8. Permissions and attribution

**`allow`** behaves as in UI SDK (`[SDK §6]`):

- **When it is asked:** before a mutation, a press that opens a popup or an enter during the walk, unless an approval covers the dispatch.
- **The approval key** records the resolved `ref` and the DOM nodes for the anchor, dispatch target, chosen items and displaced items. It includes:
  - `ref` and its anchor node;
  - `target`: the node receiving the event, such as the popup being closed;
  - `action`;
  - `args`;
  - `chosen`: what the dispatch selects or presses;
  - `displaced`: what it can deselect, close or unmount;
  - `confirm`: the marks of the affected nodes, including the root and target (§4.7).

  For a select, radio or tab, `displaced` is the selected item. For an accordion, it is every open item because the DOM does not expose its mode (`BUI accordion/root/AccordionRoot.tsx:73–87`) **(verified)**. For a menu radio group, it is the checked `menuitemradio` when another member is pressed. An explicit approval covers its exact key for one step. For a single combobox `setValue`, approval of the step as sent also covers clicking a newly resolved option whose label folds equal to the step's argument, when the anchor and confirmation remain the same. Before typing, a single combobox asks about confirmed selections that typing may displace or filter out. If the mark node first observed on such a selection, or the selection itself, disappears before the typing can be approved, the step needs a person, also when an ancestor's mark still applies. A click on a different option or with a different confirmation needs its own approval. The dispatched choice's approval also covers reopening its popup to verify that choice when the anchor, trigger node and trigger confirmation are unchanged. Approval for a walk enter also covers its recorded inverse (§7).

  A multiple combobox asks with the original action and args for `setValue` and `clear`. One approval covers the changes on that anchor that move the selection toward the request, including removing unrequested values and adding requested ones. A target with a confirmation outside that approval asks separately and includes the mark's text. If a target, chosen item or displaced item changes during an approval wait, the normal re-plan and re-ask rules apply.
- **`Dispatch.run` asks first, then guards and dispatches in one synchronous task.**
  1. **Ask** when the key needs approval.
  2. **After any await,** take a fresh scan and recompute the target and affected items by node. If the operation’s postcondition now holds, return `"satisfied"` with zero dispatches. If the key changed, an explicit step asks again (a third change fails with `{ref} kept changing while it was being approved.`), and a speculative op returns `"skipped"`.
  3. **Guard and dispatch,** synchronously in one task: the target is connected, not off-limits, `shown`, its gates are enabled and not read-only, the key is unchanged, `reach(target)` passes, then `op.run(target)`.

  Each walk enter asks on its own (`agent.ts:1856–1932`).
- **Without `allow`,** every step runs except one with `confirm`, which fails with `Needs a person: "{confirm}". Ask them to {press "X"|make this change} themselves.`
- **Refusals:** `The person said no to "{confirm}".` when the step has a confirm, otherwise `The app refused {action} on {ref}.`
- **Timeout:** after `timeout`, the signal aborts and UI SDK's "No answer to …" message is returned. An aborted `act` signal fails the waiting step with `{action} on {ref} was cancelled.` Calls queue FIFO.

**Q2, stricter answer.** If the owner wants mutations refused when `allow` is absent, `permissions.ts` changes one condition. The benchmark page then passes `createAgent({ allow: () => true })`, and the golden input stays untouched.

**Attribution.** Base UI change details have no `source`. So:

```ts
/** The bridge step being dispatched right now, while Base UI runs its callbacks; otherwise undefined. */
export function currentAgentStep(): AgentAction | undefined
```

The dispatch sets a module-level value for the synchronous duration of `run()` and clears it in `finally`. The MVP's paths all fire their callbacks synchronously inside the dispatch: input, clicks on switch, checkbox, radio, tab, accordion, menu item and option, and Escape (`[FORMS]` intro and `[STRUCT]` act rows). A set of dispatched events was rejected, because Checkbox, Switch and Radio forward a new event to the callback (`probes/forms/choices.test.tsx:28 > Checkbox projects a native checkbox and forwards root clicks as new events`).

## 9. WebMCP

This ports `agent.ts:3901–3967` **(verified)**.

- `registerTools(agent, {allow})` throws ``registerTools needs an `allow` that decides each step.`` when `allow` is not a function.
- It registers each tool with `document.modelContext?.registerTool({...tool, annotations, execute}, {signal})`.
- **Annotations:** `readOnlyHint` is true for `snapshot` only, `untrustedContentHint` is true for all three, and `consequentialHint` is true for `act` only.
- **Execution:** `snapshot` runs directly. `act` and `query` run the agent's own `allow` and then the registration's `allow`, through an internal `WeakMap`.
- **Errors:** a thrown error becomes `{ok: false, error: {step: 0, message}}` for `act`, or `{error}` otherwise. `NotAllowedError` and `AbortError` registration rejections are ignored.
- **Cleanup:** it returns `() => controller.abort()`. Without `document.modelContext`, it does nothing.

## 10. Limits and constants

| Name | Value | Source |
|---|---|---|
| Entries per snapshot or query | 100, then `{ref:"more", component:"more", more, use:"query", actions:[]}` | `agent.ts:727`, `3769–3791` |
| `links` trailer | Snapshot, and a `closed: true` query without `text` or `kind`, append `{ref:"links", component:"links", more, use:"query", actions:[]}` outside the cap, where `more` is the count of shown, enabled and uncovered links. Individual links appear in link-kind or matching-text queries, with controls taking the first slots in the normal cap. A link gets no separate entry if a control claims it, if it is or is inside an option, or if it is inside a secret component's parts. Open popup `buttons` include their link labels when public. | §5, §7 |
| `closed` trailer | `{ref:"closed", component:"closed", closed, note, actions:[]}`. Snapshot lists candidate places with the UI SDK note. A closed query lists safety skips with a note under 200 characters. | `[SDK §2]`, §7 |
| `within` items | 50 plus `more`; `from` skips | `[SDK §7]` |
| Places per step / rows sampled per closed place | 24 / 3 | `[SDK §1]`, `agent.ts:730` |
| Dialog body text | 1,500 characters plus `…` | `agent.ts:733` |
| Label and section / row / brief row / confirm | 80 / 200 / 80 / 200 characters | `[SDK §2]`, `[SDK §6]` |
| Retired identity keys | 500 | `[SDK §1]` |
| Labels in a miss / items in an item error / refs in `gone` | 30 / 20 / 10 | `[SDK §3–4]` |
| Take wait / open wait / quiet cap | 30 / 60 / 60 frame pairs | `agent.ts:173`, `1676–1697`; quiet is ours |
| Late-arrival retry | 500 ms after the immediately preceding press step ended | ours (§6.2) |
| Result window | 6 frame pairs if the last dispatching step pressed a button or menu item | ours (§6.5) |
| Hidden-document frame pair | 32 ms | `agent.ts:163–170` |
| `allow` timeout / quoted argument | 300,000 ms / 60 characters | `[SDK §4, §6]` |

## 11. MVP scope and what is deferred

**In the MVP:** the drivers in §5, including NavigationMenu and links; `snapshot`, `query` and `act` as specified in §6–§7; the marks; `allow`; `registerTools`; `currentAgentStep`; ref reclaim.

| Deferred | Reason |
|---|---|
| Collapsible as a look-behind holder | There is no positive Base UI signal on a closed trigger (§5). Explicit `setOpen` works. |
| Multiple Select, CheckboxGroup as one component, ToggleGroup | List semantics; values not in the DOM. A multiple Select fails safely (§5). Single checkboxes and toggles work as `checkbox` and `button`. |
| Clearing a chipless multiple Combobox with no empty-selection marker and no named Root; replacing a chipless selection with a non-empty list; clearing a single Combobox whose input is in its popup | Nothing in the DOM would show the result. These comboboxes list `setValue` and `setOpen` (§5); a list argument fails with `takes one item, not a list`. An empty `Combobox.Chips` without `data-slot` renders a plain `div`, so it is chipless until its first chip. |
| Popover, Toolbar, Toast, Tooltip, submenus | Not modelled. Their buttons are `button` components, except a Popover's: a Popover lists as `dialog` (§5), so the buttons inside an open one belong to that dialog. |
| `subscribe`, history, remembered off-page entries across calls | These need observation beyond `currentAgentStep`. |
| Reading kept-mounted closed content in place; Field blur validation | Optimisation; validation is left to the app. |
| Limiting the bridge to part of the page | It needs rules for which outside and unowned portals belong to a root (§4.3). |

## 12. Test plan

```sh
bun install                                   # repo root
bunx playwright@1.65.1 install chromium       # once
cd packages/bridge && bun run typecheck && bun run test       # vitest run, real Chromium
cd ../../benchmarks/agent && bun run typecheck && bun run smoke
```

**Fixtures.** Tests import the benchmark screen from `benchmarks/agent/src/screens/react-base-ui.tsx` and do not copy it. They read `docs/research/golden-act-call.json` and pass its `input` member. `test/fixtures/correct.ts` mirrors `isCorrect` from `harness/task.mjs:57–80`, because that file imports `node:path`.

**Case numbers** refer to the 40 cases in `docs/research/ui-sdk-bridge.md` §9, where cases are numbered 1–40 in order (four per bullet).

| File | Cases | Assertions the research text leaves open |
|---|---|---|
| `golden.test.tsx` | 1–12 | (a) `ok: true`. (b) `window.__saved.length === 1` and `isCorrect`. (c) The result matches the Appendix, with refs normalised to their labels. (d) Priya's row is `"Priya Shah Member"` before step 2 and `"Priya Shah Admin"` after it. (e) A click listener on every `role=tab` records exactly the walk clicks in the Appendix, and none during Appendix steps 4 and 5. (f) A variant screen opens the alert 150 ms after the menu click and mounts its Remove button 100 ms after the alert; its dialog and backdrop have a 300 ms exit transition. The same eight steps pass with zero premature tab clicks and one save, and the named alert appears exactly once in `gone`. |
| `resolution.test.tsx` | 13–18, 33 | Collision text includes both refs. A row trigger whose `aria-label` lacks the member's name still resolves by row. An open menu with "Remove" and a closed tab with a "Remove" button: the menu's is pressed, and no tab is clicked. `"Email Weekly digest"` works from General. **`Billing > Auto renew`** with an unrelated row whose text is "Billing Auto renew" outside Billing: the row's control gets 0 callbacks, and the scoped one is set. |
| `behind.test.tsx` | 21–24, 31 | Additive places come before replacing ones. The test moves a tab during the `allow` wait, and again after the dispatch: no restore. A restore target marked mid-walk is not clicked. **Multiple accordion,** open on A: the walk opens B, the test closes A, and restore closes B without reopening A. The golden walk restores General after Members. An unrelated `button[aria-expanded]` with a counting `onClick` stays at 0 after a miss and after `query({closed:true})`. The full `query({closed:true})` response equals §7. `c2` and `c3` survive a General remount. |
| `guards.test.tsx` | 19, 20, 29, 30 | **Gates:** disabled and read-only input, textarea, native select, native checkbox and radio, switch, Select and tab give an error and 0 callbacks. A CSS-hidden button. **Hit test:** <ul><li>Background Save under an open Select, a click-opened Menu, and a modal Dialog with Save in `aria-live` is refused.</li><li>A Dialog trigger in `aria-live` under its own modal is refused.</li><li>A Dialog's Close works while its trigger is hidden.</li><li>Dialog buttons are refused while a nested Select is open.</li><li>Two sibling modal dialogs: `act` on the front Close succeeds; the rear one gets 0 callbacks.</li><li>On a page with no modal, every listed control is reachable.</li><li>A zero-size target is refused.</li><li>A sticky header over a button's centre still lets the button be reached.</li><li>A link inside a wrapping label is not accepted as a hit.</li><li>An unstyled zero-width switch is reached through its wrapping label, and through an external `htmlFor` label.</li><li>With a row menu open, a background row trigger vertically aligned with the open trigger is refused: 0 callbacks, and `scrollY` is unchanged.</li></ul> **Visibility:** an app `aria-hidden` wrapper around a filled input stays omitted while a modal is open, including for a bridge created during the modal. **Ownership:** <ul><li>A person-opened menu whose trigger is in `data-agent-hidden`, with an input beside its `Menu.List`: the input is absent from all tools.</li><li>A Dialog whose trigger is hidden, containing an open Select and a sibling input: both are off-limits.</li><li>An open Dialog containing a Select lists it as its own `select`.</li></ul> **Canary:** a single string, placed in each of these, appears nowhere in `JSON.stringify` of `snapshot`, `query({closed:true})` or `act` results and errors: <ul><li>a password value;</li><li>a `billing cc-number` value;</li><li>a `type=text autocomplete="current-password"` value;</li><li>a secret span in a label and in a row;</li><li>an external secret `aria-labelledby` target;</li><li>a secret field's error, inside a public row and inside a dialog body;</li><li>an exiting `Field.Error` read by a `snapshot` during its exit;</li><li>a field made secret by a step.</li></ul> A public field that a step marks `data-agent-hidden` appears in none of `changes`, `gone`, `appeared` or `values`. |
| `drivers.test.tsx` | 37, 38 | Read and set every §5 row. Already-satisfied `setOpen(false)`, `open(item)` and `close(item)` dispatch 0 clicks. **Mixed native checkbox,** both booleans: the reachable one is clicked; the other is refused with 0 clicks. **Select:** <ul><li>A veto through `act` fails with "didn't take" and ends closed; the open callbacks are open, then close.</li><li>A placeholder string fails with "No item", and the following Save does not run.</li><li>An already-selected option: no option click, and the list ends closed.</li><li>A display that differs from the option (option "Germany", trigger shows `de`) verifies by reopening.</li><li>A closed multiple Select opens and closes once to detect multiple mode. It fails without changing selection or calling the value callback.</li><li>A person-opened list stays open.</li><li>An unknown option closes the list the step opened.</li></ul> **Menu:** a person-opened menu takes one item press with no trigger click. An already-selected radio item succeeds. A vetoed different radio fails with "didn't take". **Secret text:** a controlled secret field that refuses a write still reports success, so the result reveals nothing. |
| `permissions.test.tsx` | 25–28 | Two tablists that both have "Settings": the second enter asks separately. **During `allow`:** <ul><li>a third tab selected: the explicit step asks again; the walk skips;</li><li>the person checks the box being set to true: `"satisfied"`, 0 clicks;</li><li>the field turns read-only: refused, 0 callbacks.</li></ul> A marked option revealed when a Select opens asks again. An accordion `open` with a marked open sibling asks with that mark. Pressing a menu radio while a marked one is checked asks with that mark. Two native radios with the same label and different values resolve by value. Timeout and abort release the queue. `currentAgentStep()` is defined inside each driver's callback and undefined in a callback the person triggers. |
| `validation.test.tsx`, `results.test.tsx` | 32, 34–36, 39 | Every §6.1 template verbatim. The golden wrapper with `note` and `tool` is rejected. `changes`, `gone` and `appeared` on a removal. A native select with 60 options, for `within` and `from`. The closed-Select note. |
| `webmcp.test.tsx` | — | A stubbed `document.modelContext`: annotations, both `allow`s, error shapes, cleanup. |

**Test hygiene.** The benchmark screen's React root outlives its container, so a test that leaves a menu open leaves its backdrop behind, and the next test's targets are correctly refused (`probes/overlays/hit-test.test.tsx`). Every test closes what it opens and unmounts its root.

Case 40 (numeric ranges) does not apply until NumberField lands.

## 13. Benchmark plan

**The arm.** Add `{ screen: "react-base-ui", tools: "agent", library: "Base UI", bridge: "base-ui" }` at the end of `frameworks.react` in `harness/app.mjs`. Both callers, `harness/bench.mjs:74` and `harness/smoke.mjs:31`, pass `bridge: arm.bridge` to `openScreen`. `browser.mjs:75` appends `&agent=${bridge}` when `bridge` is set, and plain `&agent` otherwise.

In `src/main.ts`, `params.get("agent") === "base-ui"` imports `base-ui-agent-bridge`; anything else keeps `@ui-sdk/core/agent`. `package.json` gains `"base-ui-agent-bridge": "workspace:*"`.

Smoke checks each arm's snapshot through the HTTP tool server. The Base UI agent arm also runs the golden `act` input on the benchmark page at 480 × 900 with its banner, then calls `done` and checks for one correct save. `calls.jsonl` records each tool result's text (Q5). See `UPSTREAM.md` for port changes.

**Runs.** Three rounds, all four arms per round, headless, model `sonnet`, run as a script so that `set -e` stops it. Use a fresh output directory for every attempt, because `calls.jsonl` is appended (`browser.mjs:115`) and `results.json` is overwritten (`bench.mjs:204`).

```sh
cd benchmarks/agent
set -e
mkdir -p results
OUT="results/$(date +%F)-attempt-1"   # bump N for every attempt
mkdir "$OUT"                          # fails, and stops the script, if it already exists
CLEAN="$(mktemp -d)"
env -i PATH="$PATH" HOME="$HOME" ANTHROPIC_BASE_URL="$ANTHROPIC_BASE_URL" \
  ANTHROPIC_AUTH_TOKEN="$ANTHROPIC_AUTH_TOKEN" CLAUDE_CONFIG_DIR="$CLEAN" \
  node harness/bench.mjs --headless --runs 3 --out "$OUT"
```

The clean environment halved a probe's tokens in baseline run 1. Commit every attempt's directory, and write `docs/benchmark.md`, linked from the README.

**The report must contain:**

- every round's row, and the median and range for each arm;
- the model id, the date, the repo commit, UI SDK b5468c6 and Base UI 1.9.0;
- the command;
- correctness by `isCorrect`;
- every attempt and rerun with its cause (infrastructure errors may be rerun; model mistakes may not);
- what each agent arm's calls were.

**Caveats the report must state:**

1. The MVP was built against this screen and the golden call, so the benchmark does not measure generality; the conformance suite is the evidence for that.
2. The tool descriptions come from UI SDK with the changes listed in §2.2.
3. Our timing includes frame and quiet waits and tab probes.
4. Three rounds is a small sample.
5. The bridge is an experimental MVP (§15).

## 14. Repo layout and tooling

```text
packages/bridge/
  package.json      name "base-ui-agent-bridge", type module, exports "./src/index.ts", no dependencies;
                    scripts: test (vitest run), typecheck (tsc --noEmit)
  tsconfig.json     strict; the benchmark's compiler options; jsx react-jsx for tests
  vitest.config.ts  @vitest/browser-playwright, chromium, headless; resolve.dedupe react, react-dom;
                    server.fs.allow the repo root
  src/  test/
docs/spec.md, docs/benchmark.md, docs/research/, probes/
```

**Dev dependencies,** pinned exactly as in `probes/` and the benchmark: `@base-ui/react@1.9.0`, `react@19.3.1`, `react-dom@19.3.1`, `@types/react@19.3.3`, `@types/react-dom@19.3.0`, `vitest@5.1.2`, `@vitest/browser-playwright@5.1.2`, `playwright@1.65.1`, `vite@8.4.0`, `@vitejs/plugin-react@6.3.0`, `typescript@7.0.2`.

**Conventions:** TypeScript strict, no `any`, comments only where the reason is not obvious, no build step.

**Order of work:**

1. **PR 1, the package:**
   1. scaffold;
   2. `dom`, `marks`, `text`, `scan`, `describe` with read-only drivers;
   3. `act` with validation, `find`, press, set, verify and results;
   4. `behind`, `query`;
   5. permissions, `currentAgentStep`, `registerTools`;
   6. the §12 suite.
2. **PR 2, the benchmark:** the arm, smoke, the runs and the report.

## 15. Maturity, known limitations and open questions

**Maturity.** This is an experimental MVP. It is unpublished, and it is built and tested against Base UI 1.9.0 in Chromium only. Its safety checks are best effort. They have not been hardened against the page or a person changing state at the same moment a step runs, beyond the specific cases §12 tests.

**Known limits:**

- **Mark timing.** Marks are read when text is captured. A `data-agent-secret` or `data-agent-hidden` mark added to a node in the middle of a call does not retract a row, label, result or closed-query string captured from that node earlier in the same call. Refs are re-checked (§4.7); derived text is not.
- **Scrolling and focus.** An approved dispatch can scroll the viewport or a scrollable container, even if its final hit test fails. A modal prevents scrolling to background targets. Opening and closing popups can move focus and lock or unlock scrolling.
- **Hit test.** A control covered at all five points, a zero-size control outside a label, and a control with `pointer-events: none` are refused, as they would be for a pointer.
- **Bridge created during a modal.** It omits the background until the modal closes (§4.6).
- **NumberField ownership.** The bridge trusts the structure Base UI renders. A hand-built lookalike followed by another form's hidden number input can write under the wrong name.
- **NumberField formatting.** The app formats the visible text. Write verification uses only the companion input’s exact value.
- **Combobox form values.** A single Combobox with an outside input is verified by its changed companion and displayed label. If the app stores a different option's opaque ID while showing the requested label, it can report success.
- **Combobox evidence the app takes away.** A multiple Combobox with an outside input and no `Combobox.InputGroup` that loses its `name` after the bridge saw it still counts a missing hidden input as an empty selection. Chips given their own role are not read as chips; without hidden value inputs or a marker that contradict an empty read, `clear` sees nothing to remove. An unnamed, empty single Combobox followed by a form's own hidden inputs that share one name reads as multiple until its list opens.
- **Chipless multiple Combobox.** Without hidden value inputs, the selection is readable only while the list is open, so a successful change leaves the list open. While it is open, Base UI hides the rest of the page, and a later step outside the list fails until it closes.
- **Select cost.** A Select whose `Select.Value` renders something other than the option label can take one extra open and close per change. If a custom display exactly matched the old option label and remains unchanged, the bridge cannot distinguish it from a veto and stops the batch.
- **Navigation.** The navigation guard covers explicit clicks on or inside an `a[href]` and a press on a `role=link`. Buttons whose handlers navigate and forms that submit can still leave the page when clicked outside an anchor. Same-document fragment tabs are eligible for look-behind and can run app handlers. Without the Navigation API, only same-document fragments are pressed as links (§5). If a link handler uses `history.back()`, `forward()` or `go()` to traverse to a different document, the browser cannot cancel that traversal and the pending call is lost. A traversal within the current document passes through the guard. A router that takes a navigation over with the Navigation API's `intercept()` looks the same to the guard as a navigation that leaves, so the bridge cancels it and reports that the link leaves the page; a router that calls `history.pushState()` is followed.
- **Timing.** App timers can fire after `quiet()` returns. Late-arrival retries run within 500 ms of the immediately preceding press step. `quiet()` gives up after about 2 s on a page that never stops mutating.
- **Scan cost.** Verification polls rebuild the document-wide scan on each frame pair. The scan rebuilds ownership, refs and marks and reads names and rows, including computed display styles for text spacing. The cost on large pages has yet to be measured.
- **Events and look-behind.** Scripted clicks, field edits and Escape run the app's event handlers. Looking behind tabs and accordions, including in a closed query, can move focus, run state-change callbacks and remount panels. The walk stays inside the frontmost open popup that dismisses on outside interaction. NavigationMenu items open and close through explicit steps (§7). The walk preserves linked panels with edited text inputs. Checked state cannot identify uncontrolled drafts. Uncontrolled checkbox, radio and select edits can reset on remount.
- **State after success.** When a successful `act` finds a target behind a closed tab or accordion section, it leaves that route open, even for a read-only `expect` step.
- **State after failure.** Earlier writes stay applied. A resolved route stays open even if its action fails. A walked panel may stay open if its restore is skipped or vetoed. A popup may stay open if it was already open, its opening never reached readiness, or cleanup is blocked or vetoed.
- **Scope of recognition.**
  - Pages that check `event.isTrusted` refuse scripted events.
  - Recognition depends on Base UI 1.9.0 markup: `data-index`, `aria-controls` only while open, and `data-base-ui-portal`.
  - Custom `render` props or wrappers that drop those links break grouping.
  - Ambiguous portal ownership makes its contents off-limits.
- **Secret field after a remount.** A secret field never takes back an old ref. If the tab or section that holds it is already open when a step replays its route, and its panel remounted after the walk found it, the step fails with the miss error although the field is on the page. Sending the step again succeeds.
- **Accordion lists.** `setValue` opens items one by one. A single-open accordion may close an earlier item as the next opens. The step then fails and reports what is open.
- **Item visibility.** Whole-word uniqueness covers items rendered in the DOM. An unmounted option in a virtualized list or a closed Base UI Select cannot count against it.
- **Tab press text.** A `press` with text on a tab list selects the unique tab whose label contains the requested words after exact item matching.
- **Deferred components and features:** §11.

**Owner questions** are listed with their defaults in `questions.md`. Q2 uses the default of running unmarked steps without an `allow` callback (§8). Q3 is decided (§2.3). Q4 uses the edited-field guard in §7.

## Appendix: the golden input on the Base UI screen

**Starting state.** The General tab is selected. The first scan lists `c1` tabs "Settings" (value "General"), `c2` input "Project name" ("Apollo"), `c3` select "Visibility" ("Private") and `c4` button "Save settings".

Later refs are numbered by first sighting. Tests normalise refs to labels. Every step begins with `quiet()`.

1. **`Project name` setValue ["Atlas"].**
   - Resolve: a live exact label finds `c2`.
   - Ask with key `{c2, setValue, ["Atlas"]}`.
   - Dispatch: the guards and the hit test pass on the input. Write "Atlas" and fire `input`.
   - Verify: `value === "Atlas"`.

2. **`Visibility` setValue ["Internal"].**
   - **Resolve:** a live exact label finds `c3`. A closed Select never counts as already matching, so the step proceeds.
   - **Ask** with key `{c3, setValue, ["Internal"], chosen: [], displaced: []}`. Nothing is resolved yet.
   - **Open:** the trigger passes the hit test in place. Click it, record the opening, and open-wait.
   - **Decide after opening.**
     - The listbox has no `aria-multiselectable`.
     - "Internal" resolves to an option node without `aria-selected="true"`, so a click is needed.
     - The recomputed key has `chosen: [option Internal]` and `displaced: [option Private]`. This differs from the approved key, so the step asks again. The benchmark has no `allow` and no marks, so that ask passes at once.
     - The synchronous guard passes. The option is hit in place, inside the Select's own portal. Click it.
   - **Verify:** fast path. The list is closed and the trigger reads "Internal". Nothing to clean up.

3. **`Priya Shah` press ["Admin"].**
   - **Resolve:** the live tiers miss. The preceding step set a value, so the walk can begin immediately. The step has args, so no open-owner fallback applies.
   - **Walk** from `c1`. There are no additive places.
     1. **Members.**
        - Enter: ask `setValue ["Members"]`, which also approves its inverse. `before` is General; click; `after` is Members, and it holds.
        - Read: this lists menus `c5`–`c28`. The whole-word label and row tier matches `c20`: label "Actions for Priya Shah", row "Priya Shah Member".
        - Restore: `c1` still reads Members, the General tab has no mark, and both resolve uniquely, so click General. `c2` and `c3` reclaim their refs.
     2. **Notifications.**
        - Enter (after Notifications): this lists the accordion `c29`.
        - Nested additive places: Email (before `[]`, after `[Email]`, displaced `[]`) and Slack, the same way. Each restore finds its item still open and unmarked, so it clicks that trigger again.
        - No match. Restore: `c1` reads Notifications, so click General.
   - **Re-enter** Members, asking again, and leave it open.
   - **Press:**
     - The menu is closed, so ask and open it. Its trigger is below the fold and no backdrop is active, so it is scrolled to the centre and passes.
     - "Admin" matches "Make admin" by whole words.
     - That item is hit in place inside the menu's portal. Click it.
   - Tab clicks in this step: Members, General, Notifications, General, Members.

4. **`Tom Becker` press ["Remove"].**
   - Resolve: the live whole-word label and row tier finds `c24`.
   - Open, match "Remove" exactly, and click. The menu closes, and the app sets `removing`.

5. **`dialog` press ["Remove"].**
   - The alert `c35` "Remove Tom Becker?" mounts with its Remove button. This took 3 frame pairs in the original settle probe. The alert has no trigger.
   - Resolve: the kind tier matches `alert-dialog` by its suffix `-dialog`. Its open buttons match "Remove" exactly.
   - The hit test passes on Remove. Click it.
   - **Variant (f):** the button match retries until the late-arrival deadline, and the late alert joins the `gone` baseline.

6. **`Email notifications > Deploy failures` setChecked [true].**
   - The alert and Tom's row detach and the background markers clear (3 frame pairs in the original settle probe).
   - Resolve: no component's label is literally the whole string. The scoped live lookup misses on the Members page.
   - **Walk** from Members, using the same enter and restore rule as step 3:
     1. **General.** Enter (before Members, after General). No match. Restore: `c1` reads General, so click Members. The 23 menus reclaim their refs.
     2. **Notifications.** Enter, then Email nested. Under Email, `c30` "Deploy failures" sits in sections `Notifications > Email`, which contain every word of "Email notifications". The Slack one lacks "email". Restore Email, then Slack, then click Members.
   - **Re-enter** Notifications, then Email, asking each time.
   - `c30` is false. The hit test passes on the switch span. Click it, and verify `aria-checked="true"`.

7. **`Email notifications > Weekly digest` setChecked [false].**
   - Resolve: the scoped live lookup finds `c31`.
   - Click it and verify.

8. **`Save` press.**
   - Resolve: live whole words find `c4` "Save settings". It is reachable now that no backdrop is active.
   - Click it. `save(settings)` runs once.

Expected result. The entries in `appeared` are shown abbreviated; the real result holds the full `AgentComponent`s.

```json
{
  "ok": true,
  "steps": [
    { "step": 0, "ref": "c2", "changes": [{ "component": "input", "label": "Project name", "key": "value", "value": "Atlas" }] },
    { "step": 1, "ref": "c3", "changes": [{ "component": "select", "label": "Visibility", "key": "value", "value": "Internal" }] },
    { "step": 2, "ref": "c20", "result": "Pressed \"Make admin\", after opening c20. c20 is closed now.",
      "changes": [{ "component": "tabs", "label": "Settings", "key": "value", "value": "Members" },
                  { "component": "menu", "label": "Actions for Priya Shah", "key": "row", "value": "Priya Shah Admin" }],
      "gone": ["c2 Project name", "c3 Visibility"] },
    { "step": 3, "ref": "c24", "result": "Pressed \"Remove\", after opening c24. c24 is closed now." },
    { "step": 4, "ref": "c35", "result": "Pressed \"Remove\". c35 is closed now.",
      "changes": [{ "component": "alert-dialog", "label": "Remove Tom Becker?", "key": "open", "value": false }],
      "gone": ["c24 Actions for Tom Becker, Tom Becker Member", "c35 Remove Tom Becker?"] },
    { "step": 5, "ref": "c30",
      "changes": [{ "component": "tabs", "label": "Settings", "key": "value", "value": "Notifications" },
                  { "component": "accordion", "key": "value", "value": ["Email"] },
                  { "component": "switch", "label": "Deploy failures", "key": "checked", "value": true }],
      "gone": ["c5", "c6", "c7", "c8", "c9", "c10", "c11", "c12", "c13", "c14", "and 13 more"] },
    { "step": 6, "ref": "c31", "changes": [{ "component": "switch", "label": "Weekly digest", "key": "checked", "value": false }] },
    { "step": 7, "ref": "c4", "result": "Pressed \"Save settings\"." }
  ],
  "appeared": [
    { "ref": "c29", "component": "accordion", "value": ["Email"],
      "items": [{ "value": "Email", "label": "Email" }, { "value": "Slack", "label": "Slack" }],
      "actions": ["open", "close", "toggle"] },
    { "ref": "c30", "component": "switch", "label": "Deploy failures", "checked": true, "actions": ["setChecked"] },
    { "ref": "c31", "component": "switch", "label": "Weekly digest", "checked": false, "actions": ["setChecked"] },
    { "ref": "c32", "component": "switch", "label": "Mentions", "checked": true, "actions": ["setChecked"] }
  ],
  "values": {
    "c1 Settings": "Notifications", "c29 accordion": ["Email"],
    "c30 Deploy failures": true, "c31 Weekly digest": false, "c32 Mentions": true,
    "c2 Project name": "Atlas", "c3 Visibility": "Internal"
  }
}
```

There is no `open` key, because nothing a step acted on is still open. No entry has a `row` except the menus, and the switches' `label.choice` wrappers are not row elements.


## Changes during implementation

- **§4.2, driver interface.** The revision placed `run` and `reveal` on each driver. Drivers describe and read their DOM parts while the shared action and reveal modules plan operations through the same re-resolution and dispatch guard. This keeps the approval, cleanup and hit-test path common to the cases in `drivers.test.tsx`, `permissions.test.tsx` and `behind.test.tsx`.
- **§5 and §12, multiple Select.** The original test called for unchanged callbacks, while §5 requires opening the list to inspect `aria-multiselectable`. The bridge opens and closes once and never selects an option. `drivers.test.tsx` asserts the open/close pair, unchanged selection and zero value callbacks.
- **§5 and §12, Select verification.** The original fallback always reopened if the new display did not match the option. A canceled write can detach the list or retain it hidden, with the old display unchanged. When the old display matched the old option and still does, the bridge stops without reopening, as required by the veto test. `drivers.test.tsx` also covers a custom display that reproduces that same DOM state after accepting the write. The bridge conservatively stops before Save in that case, and still reopens to verify a distinguishable custom display.
- **§7, walk budget.** The original wording counted all enters. The implementation counts exploratory enters and replays the chosen route afterward, following the UI SDK walk. The golden test asserts the exploratory and replay clicks independently of selection readback.
- **§4.6 and §12, zero-width switch.** The surface rule originally mentioned wrapping labels only, while §12 also requires an external `htmlFor` label. The bridge follows the companion input’s native labels and still rejects hits on unrelated interactive descendants. The three label fixtures in `guards.test.tsx` exercise both usable surfaces and the link refusal.
- **§5, popup readiness.** Base UI first mounts anchored popups at the viewport origin with opacity zero. The bridge waits for visible positioning before trying to reach the popup. The sticky banner test in `golden.test.tsx` covers the intermediate position.
- **§5, native switches.** A native checkbox with either toggle role reads native state and keeps its announced component kind.
- **§4.7 and §6.7, secret items.** The bridge uses redacted errors for secret item matching and verification, including vetoed native select and radio writes. A secret Select's component name excludes the trigger's displayed item.
- **§7, walk restoration and replay.** Restore can run after selection moves even if the new panel never becomes ready. Replay treats an already-selected, ready place as entered.
- **§6.2, open-owner fallback.** Resolution uses an in-place hit test. Only dispatch can scroll.
- **§13, smoke coverage.** The Base UI agent arm's smoke now runs the unchanged golden input through the real benchmark tool server and checks the saved settings.
- **§5, §7 and §11, wording corrected against tests.** Tests added after the MVP showed four sentences that did not describe the code, and in each case the code was right: a closed query shares the 24-place budget as UI SDK's does, an accordion takes its root's ARIA label, an open Popover's buttons belong to its `dialog` entry, and a restore still runs after a person closes a different item (§12 already required that).
- **§4.7, OTP Field.** Base UI only sets `autocomplete="one-time-code"` on the first visible slot by default. The bridge treats every slot as secret.
- **§§4.6, 5, 6 and 7, action verification.** Control state decides whether a tab, accordion or collapsible changed. Linked panels affect waiting. Verification follows reclaimed refs, retries hits after opening a popup, recognises native dialogs, scripts SVG clicks and omits marked text from listed implicit option values.
- **§§2.2, 4.6, 7, 10 and 15, look-behind safety.** Walks stay inside the frontmost open popup, protect edited native fields on speculative enter and restore, and report safety skips in lookup errors and closed-query trailers.
- **§6.5, action verification.** The bridge checks a verified postcondition again after the step settles and stops the batch on a mismatch.
- **§5, Select verification.** A display that already matched the requested option requires verifying that option's selection.
- **§6.4, `expect`.** Controls with state compare that state and the selected label and report the actual state on a mismatch. Row and label words apply to controls without state.
- **§§5 and 6.5, readiness.** The first check follows a task boundary. A DOM mutation can wake the first popup-open pair when the popup is ready.
- **§6.5, quiet.** An observer connected during the operation lets clean pages skip redundant waits. Settling requires one clean pair, with the longer windows retained for the stateful verification paths.
- **§§6.2, 10 and 15, late arrivals.** A press grants a 500 ms retry window to the next step only.
- **§§6.5 and 10, result window.** When the last dispatching step pressed a button, the bridge waits six frame pairs and settles before assembling the result.
- **§7, walk timing.** Enter and restore wait one frame after readiness.
- **§§2.2 and 6.5–6.7, lost changes.** `act` rechecks earlier values before later steps and in the final scan, then reports any lost change and which steps ran.
- **§6.5, settled verification.** The second check of a verified change, including explicit popup setters, follows two frame pairs and a task boundary. A later step starts in another task.
- **§6.2, late expectations.** A read-only expectation can retry within the preceding press's late-arrival window.
- **§7, linked panels.** An enter waits a frame pair and task boundary after its linked panel is shown.
- **§6.5, verification cleanup.** Read available Select or menu evidence after the cleanup Escape and fail if it changed.
- **§6.5, menu readback.** Verify the pressed node or its exact replacement in the same group and position.
- **§4.7, secret verification.** Only text writes skip value comparison.
- **§6.4, list expectations.** Compare complete lists of selected values or labels.
- **§8, reopen approval.** The choice's approval can cover a verification reopen on the same anchor with unchanged trigger confirmation.
- **§4.7, OTP Field.** The hidden companion identifies the rendered root even when it wraps the role group.
- **§8, approval identity.** The approval key includes the dispatch target node, including the popup when closing it.
- **§4.6, native modals.** A hit inside a native modal cannot authorize dispatch on its outer ancestor.
- **§7, linked draft panels.** The guard checks every panel linked by `aria-controls` or reverse `aria-labelledby` that a click could displace.
- **§7, field defaults.** The guard compares input and textarea values with the defaults normalized by the browser.
- **§§2.2, 4.6, 7 and 15, popup walk guard.** Only popups that dismiss on outside interaction restrict the walk.
- **§§4.7 and 5, native Select.** Resolve options through listed values and labels, then write the chosen option's DOM value.
- **§5, collapsible verification.** The disappearance of a trigger with no prior linked panel confirms close.
- **§§2.2, 6.5, 7 and 15, value checks and look-behind.** A dispatched press ends rechecks of earlier writes, Select cleanup uses evidence from the verified choice, and the walk guards edited text input.
- **§§2.3, 6.2 and 6.4, item words.** Match a unique public item by contiguous whole words after exact matching.
- **§6.2, action tie-break.** Prefer a control that takes the action directly.
- **§4.4, text field names.** Use the placeholder after the title.
- **§§6.3–6.4, accordion actions.** Infer a sole item and accept `setValue` as a series of opens.
- **§§6.2–6.3, scoped popups.** Resolve named buttons in menu and dialog owners, including stateful menu item aliases.
- **§6.2, nested items.** Look for an item inside the named tab or accordion panel when its holder does not have the argument.
- **§6.7, missing items.** Name the single other listed public component with an exact match.
- **§§2.3, 4.4, 6.1–6.5 and 15, resolution order.** Keep whole-word component matching in the live tiers, defer the new fallback rules until after look-behind, preserve earlier writes through menu setters, and report safety skips for a named panel.
- **§§4.3, 5, 6 and 8, Combobox and Autocomplete.** Verify committed values and share approval for typing and the named choice.
- **§§5 and 6, multiple comboboxes.** Read and update chip selections one choice at a time. Verify non-chip selections through the open list.
- **§§2.3, 5 and 6, NumberField.** Expose numeric values and bounds and verify commits.
- **§§2.3, 5 and 6, Slider.** Expose single and range values and verify ordered thumb updates.
- **§§2.3, 5 and 6, native numbers and ranges.** Write and verify through the native input.
- **§§5 and 6.3, collapsibles.** Verify bare `press` and `click` as toggles.
- **§§5, 6.2, 8 and 11, driver review.** List `setOpen` for collapsibles and give buttons precedence over their press alias. Approve multiple combobox changes with the original step args and verify chipless additions through the option's selected state.
- **§6.4, expectations.** Check `open` on controls whose only state is open or closed.
- **§§4.3 and 5, menus.** Recognise menubar triggers and let an already open context menu be used or closed.
- **§5, radio labels.** Read the accessible name of the containing fieldset.

- **§§2.2–2.3, 4.3, 5–7, 10 and 15, links.** Links are counted in `snapshot` and in a closed query, reachable by query or a press, and guarded through the Navigation API where available. The same listener guards an explicit click on a button, tab or menu trigger rendered on an `a[href]`: Base UI gives such an element `role=button`, and its click still navigates.
- **§§2.3, 4.3, 5 and 7, NavigationMenu.** Its marked triggers identify a reveal holder and its open content contributes popup buttons. Look-behind skips triggers backed by links, including when restoring the active item would click one.
- **§§4.3, 4.7, 5–7, 10 and 15, link review.** Live refs precede labels. The bridge finishes control lookup before partial link matches, uses one navigation listener for a step, skips link-backed reveal triggers except same-document fragment tabs, lists controls before links, lists owned links through their components, and supports `setOpen` on named NavigationMenu items.
- **§§4.7, 5, 6.3, 8 and 15, driver review.** Protect secret chips, check combobox selection and ownership, preserve approval evidence, restore or report changed search text, require NumberField companion markup, exclude linked submenus, and allow a collapsible's own label as press text. Document the verification limit for opaque combobox IDs.
- **§4.3, lazy links.** Share control candidate discovery, read standalone link entries on demand, count trailer links without naming them, and reserve retired refs for controls.
- **§§4.7, 5, 8, 11 and 15, Combobox evidence.** Recognise layouts, mode and owned containers from Base UI's own markup, verify only from the selection (options, chips, hidden inputs), never click an unproven trigger, list `clear` only where its result can be shown, keep approval evidence by mark node, and protect all selection text of a secret combobox.
- **§6.3, collapsible press text.** Accept the folded label or the exact step ref.
- **§§6.2–6.3, revealed popup matches.** Look behind for newly visible buttons on open owners, and keep the element matched for a scoped link press.
- **§6.5, cancelled navigation.** Stop dispatching within the step and report partial execution.
- **§6.7, navigation errors.** Use a step-level message after multiple guarded clicks.
- **§§4.3, 7 and 10, closed listings and links.** Keep unclaimed public links discoverable and list buttons added to existing owners by closed places.
- **§5, NumberField.** Verify companion ownership and the settled visible value, where the display is a plain number.
- **§5, nested role links.** Check navigation attributes on both the matched role link and its backing anchor.
- **§6.4, expectations.** An open-only control compares boolean arguments with its open state and uses the label and row text for other arguments.
- **§§2.3, 5, 7 and 15, NavigationMenu.** Look-behind visits tabs and accordions. NavigationMenu items open explicitly and appear in the miss hint.
- **§7, miss outline.** The outline leaves out labels already visible at the start of the walk and places that reveal no new labels.
- **§§5 and 15, NumberField formatting.** Recognise NumberField by its structure and verify writes through the companion alone.
- **§6.4, unreadable state.** Report an unreadable value without comparing the control’s label and row text.
- **§5, NavigationMenu presses.** Use the item named by the ref for content link presses.
- **§7, miss outline counts.** Count label occurrences so a newly revealed control can share a visible control’s label.
- **§5, NavigationMenu cleanup.** Report an item that remains open after a failed link press.
- **§6.4, visible selections.** Accept a string matching a visible selected label when the full value is unreadable.
- **§§4.7, 5 and 15, Combobox review.** Protect chips before the input and in a wrapping label, let the open list and a named companion settle the mode before hidden inputs, name options by `aria-labelledby`, list `clear` on an outside input of unknown mode but not on an unknown popup, read a popup single's selection in its list instead of remembering it, and record or report changes an app makes around a satisfied or failed write.
