// A browser tool that reads only the accessibility tree and acts only through
// ARIA roles and names, like the browser arm, but runs a list of steps in one
// call. It knows nothing about Base UI or React and runs no code from the agent.
// "aria-batch-reveal" also looks behind unselected tabs and collapsed sections
// for a target it cannot find.

const settle = (page) => page.waitForTimeout(150)
const timeout = 3000

// The tree without what a reader does not need: unnamed wrappers, aria-hidden
// mirrors of form controls, and cursor hints.
function prune(tree) {
  const out = []
  const stack = []
  for (const line of tree.split("\n")) {
    const indent = line.search(/\S/)
    if (indent < 0) {
      continue
    }
    while (stack.length && indent <= stack.at(-1).indent) {
      stack.pop()
    }
    if (stack.some((entry) => entry.drop)) {
      continue
    }
    const body = line.trim()
    if (body.includes("[aria-hidden]")) {
      stack.push({ indent, drop: true })
      continue
    }
    if (/^- generic(?: \[(?:active|ref=e\d+)\])*:$/.test(body)) {
      stack.push({ indent, drop: false })
      continue
    }
    const shift = stack.length * 2
    out.push(" ".repeat(Math.max(0, indent - shift)) + body.replace(/ \[cursor=pointer\]/g, ""))
  }
  return out.join("\n")
}

const snapshotOf = async (page) =>
  prune(await page.locator("body").ariaSnapshot({ mode: "ai" }))

// One line for an element as the tree shows it, for example
// `switch "Weekly digest" [checked]`. Snapshotting one element clears
// Playwright's table of the page's refs, so the page is snapshotted again after
// it: refs stay the same for elements that are still there.
async function describe(locator) {
  try {
    return await describeOnce(locator)
  } finally {
    await locator.page().locator("body").ariaSnapshot({ mode: "ai" }).catch(() => {})
  }
}

async function describeOnce(locator) {
  try {
    const tree = await locator.ariaSnapshot({ timeout: 500 })
    const lines = tree.split("\n").map((line) => line.trim().replace(/^- /, ""))
    const [head, ...rest] = lines
    const text = rest.filter((line) => !line.endsWith(":")).slice(0, 2)
    return [head.replace(/:$/, ""), ...text].join(" ").slice(0, 160)
  } catch {
    return null
  }
}

const interactiveRoles = [
  "button", "link", "tab", "menuitem", "menuitemcheckbox", "menuitemradio", "option",
  "checkbox", "switch", "radio", "textbox", "searchbox", "combobox", "slider", "spinbutton",
]

function targetText(target) {
  if (typeof target === "string") {
    return target
  }
  const parts = [target.role ?? "element", target.name != null ? `"${target.name}"` : null]
  for (const scope of [target.within ?? []].flat()) {
    parts.push(`within "${scope}"`)
  }
  return parts.filter(Boolean).join(" ")
}

// Only the elements inside a container that matches each scope, the closest
// container to the last scope winning. A container matches by its label (a
// region, group, dialog, tab panel...), or, for a list item or row, by its text,
// and either may contain the other: "Email notifications" matches region
// "Email". A scope that is a container's role, like "dialog", matches by role.
async function scoped(all, within) {
  let kept = all
  const scopes = [within ?? []].flat()
  for (const [index, scope] of scopes.entries()) {
    const distances = await Promise.all(kept.map((locator) => distance(locator, scope)))
    const finite = distances.filter((value) => value !== Infinity)
    if (finite.length === 0) {
      return []
    }
    const last = index === scopes.length - 1
    const best = Math.min(...finite)
    kept = kept.filter((_, at) => (last ? distances[at] === best : distances[at] !== Infinity))
  }
  return kept
}

// Every visible element that matches: an exact name, else a case-insensitive
// part of the name, then scoped by `within`.
async function candidates(page, target) {
  const ref = typeof target === "string" ? target : target.ref
  if (ref) {
    const locator = page.locator(`aria-ref=${ref}`)
    return (await locator.count()) > 0 ? [locator] : []
  }
  const roles = target.role ? [target.role] : interactiveRoles
  const byRole = (exact) =>
    roles
      .map((role) =>
        page.getByRole(role, target.name != null ? { name: target.name, exact } : {})
      )
      .reduce((all, locator) => all.or(locator))
      .filter({ visible: true })
  let matches = byRole(true)
  if (target.name != null && (await matches.count()) === 0) {
    matches = byRole(false)
  }
  const count = await matches.count()
  const all = Array.from({ length: Math.min(count, 50) }, (_, index) => matches.nth(index))
  return target.within ? scoped(all, target.within) : all
}

const distance = (locator, scope) =>
      locator.evaluate((element, text) => {
        const wanted = text.trim().toLowerCase()
        const labelled = ["region", "group", "dialog", "alertdialog", "tabpanel", "form", "menu", "listbox", "radiogroup", "table", "navigation"]
        const byText = ["listitem", "row", "article"]
        const roleOf = (node) =>
          node.getAttribute("role") ??
          { LI: "listitem", TR: "row", SECTION: "region", FIELDSET: "group", FORM: "form", DIALOG: "dialog", ARTICLE: "article", NAV: "navigation" }[node.tagName]
        const labelOf = (node) => {
          const ids = node.getAttribute("aria-labelledby")
          if (ids) {
            return ids
              .split(/\s+/)
              .map((id) => {
                const label = document.getElementById(id)
                return label?.getAttribute("aria-label") ?? label?.textContent ?? ""
              })
              .join(" ")
          }
          return node.getAttribute("aria-label") ?? (node.tagName === "FIELDSET" ? node.querySelector("legend")?.textContent : null) ?? ""
        }
        const matches = (label) => {
          const found = label.trim().toLowerCase()
          return found.length > 0 && (found.includes(wanted) || (found.length >= 3 && wanted.includes(found)))
        }
        const kinds = { dialog: ["dialog", "alertdialog"] }
        const kind = kinds[wanted] ?? (labelled.includes(wanted) || byText.includes(wanted) ? [wanted] : null)
        let depth = 0
        for (let node = element.parentElement; node; node = node.parentElement, depth++) {
          const role = roleOf(node)
          if (kind?.includes(role)) {
            return depth
          }
          if (labelled.includes(role) && matches(labelOf(node))) {
            return depth
          }
          if (byText.includes(role) && matches(node.innerText ?? "")) {
            return depth
          }
        }
        return Infinity
      }, scope, { timeout })

// Waits briefly for an element that an earlier step makes appear.
async function resolve(page, target, wait = 1000) {
  const deadline = Date.now() + wait
  for (;;) {
    const found = await candidates(page, target)
    if (found.length > 0 || Date.now() >= deadline) {
      return found
    }
    await page.waitForTimeout(100)
  }
}

const popupOpen = (page) =>
  ["dialog", "alertdialog", "menu", "listbox"]
    .map((role) => page.getByRole(role))
    .reduce((all, locator) => all.or(locator))
    .filter({ visible: true })
    .count()
    .then((count) => count > 0)

// Looks behind collapsed sections, then behind each unselected tab and its
// collapsed sections. Leaves open what holds the target and puts back the rest.
// With `openMenus`, it first tries the closed menus inside the target's scope,
// like the menu on a named row.
async function reveal(page, target, { openMenus = false } = {}) {
  const found = async () => (await candidates(page, target)).length > 0
  const disclosures = page
    .locator('[aria-expanded="false"]:not([aria-haspopup]):not([role="combobox"])')
    .filter({ visible: true })

  async function tryDisclosures() {
    const count = await disclosures.count()
    for (let index = 0; index < count; index++) {
      const disclosure = disclosures.nth(index)
      const name = (await describe(disclosure)) ?? "section"
      const handle = await disclosure.elementHandle()
      await handle.click({ timeout: 2000 })
      await settle(page)
      if (await found()) {
        return [`expanded ${name}`]
      }
      // Put it back, so the next index is the next collapsed section.
      await handle.click({ timeout: 2000 })
      await settle(page)
    }
    return null
  }

  async function tryMenus() {
    if (!openMenus || !target.within) {
      return null
    }
    const triggers = page
      .locator('[aria-haspopup]:not([aria-haspopup="false"])[aria-expanded="false"]:not([role="combobox"])')
      .filter({ visible: true })
    const count = Math.min(await triggers.count(), 50)
    const inScope = await scoped(
      Array.from({ length: count }, (_, index) => triggers.nth(index)),
      target.within
    )
    for (const trigger of inScope) {
      const handle = await trigger.elementHandle()
      const name = (await describe(trigger)) ?? "menu"
      await handle.click({ timeout: 2000 })
      await settle(page)
      if (await found()) {
        return [`opened ${name}`]
      }
      await page.keyboard.press("Escape")
      await settle(page)
    }
    return null
  }

  async function tryHere() {
    return (await tryMenus()) ?? (await tryDisclosures())
  }

  const inView = await tryHere()
  if (inView) {
    return inView
  }
  const tabs = page.getByRole("tab").filter({ visible: true })
  const names = (await tabs.allTextContents()).map((name) => name.trim())
  const selected = page.getByRole("tab", { selected: true }).filter({ visible: true }).first()
  const original = (await selected.count()) ? (await selected.textContent()).trim() : null
  for (const name of names) {
    if (name === original) {
      continue
    }
    await page.getByRole("tab", { name, exact: true }).first().click({ timeout: 2000 })
    await settle(page)
    if (await found()) {
      return [`opened tab "${name}"`]
    }
    const inTab = await tryHere()
    if (inTab) {
      return [`opened tab "${name}"`, ...inTab]
    }
  }
  if (original) {
    await page.getByRole("tab", { name: original, exact: true }).first().click({ timeout: 2000 })
    await settle(page)
  }
  return null
}

const stateOf = (locator) =>
  locator.evaluate((element) => {
    const aria = element.getAttribute("aria-checked")
    return aria != null ? aria === "true" : Boolean(element.checked)
  }, undefined, { timeout })

// A string is a ref. With `names`, a string that is not a ref is a name with
// its scopes in front: "Email notifications > Deploy failures".
function normalize(target, { names }) {
  if (typeof target !== "string" || /^e\d+$/.test(target.trim())) {
    return target
  }
  if (!names) {
    return target
  }
  const parts = target.split(">").map((part) => part.trim()).filter(Boolean)
  const name = parts.pop()
  return parts.length ? { name, within: parts } : { name }
}

async function runStep(page, step, { revealHidden, names = false }) {
  const { action, value } = step
  const target = step.target != null ? normalize(step.target, { names }) : null
  const notes = []
  let locator = null
  let handle = null
  if (target != null) {
    let found = await resolve(page, target)
    if (found.length === 0 && revealHidden && typeof target !== "string" && !target.ref) {
      if (await popupOpen(page)) {
        throw new Error(`No ${targetText(target)} is visible, and a popup is open, so tabs and sections were not searched.`)
      }
      const opened = await reveal(page, target, { openMenus: names })
      if (opened) {
        notes.push(...opened)
        found = await candidates(page, target)
      }
    }
    if (found.length === 0) {
      throw new Error(
        typeof target === "string" || target.ref
          ? `Ref ${targetText(target.ref ?? target)} is not on the page now. Use a ref from the tree below, or a role and name.`
          : `No visible ${targetText(target)}.`
      )
    }
    if (found.length > 1) {
      const options = (await Promise.all(found.slice(0, 5).map(describe))).filter(Boolean)
      throw new Error(
        `${found.length} elements match ${targetText(target)}: ${options.join("; ")}. Use a ref, an exact name or "within".`
      )
    }
    locator = found[0]
    // A locator finds its element again on every use; keep the one acted on, so
    // the report does not describe whatever matches after it is gone.
    handle = await locator.elementHandle({ timeout })
  }
  const needs = (what) => {
    if (!locator) {
      throw new Error(`${action} needs a target.`)
    }
    if (what && value == null) {
      throw new Error(`${action} needs a value: ${what}.`)
    }
  }

  switch (action) {
    case "click":
      needs()
      await locator.click({ timeout })
      break
    case "fill":
      needs("the text")
      await locator.fill(String(value), { timeout })
      break
    case "select": {
      needs("the option's text")
      const tag = await locator.evaluate((element) => element.tagName, undefined, { timeout })
      if (tag === "SELECT") {
        await locator.selectOption({ label: String(value) }, { timeout })
        break
      }
      await locator.click({ timeout })
      const options = await resolve(page, { role: "option", name: String(value) })
      if (options.length !== 1) {
        await page.keyboard.press("Escape")
        throw new Error(
          options.length ? `${options.length} options match "${value}".` : `No option "${value}".`
        )
      }
      await options[0].click({ timeout })
      break
    }
    case "check": {
      needs("true or false")
      const wanted = value === true || value === "true"
      if ((await stateOf(locator)) !== wanted) {
        await locator.click({ timeout })
        await settle(page)
        if ((await stateOf(locator)) !== wanted) {
          throw new Error(`${targetText(target)} did not change to ${wanted ? "on" : "off"}.`)
        }
      } else {
        notes.push("already set")
      }
      break
    }
    case "press":
      if (value == null) {
        throw new Error("press needs a value: the key.")
      }
      await (locator ? locator.press(String(value)) : page.keyboard.press(String(value)))
      break
    default:
      throw new Error(`Unknown action ${action}. Actions: click, fill, select, check, press.`)
  }
  await settle(page)
  const same = locator
    ? await locator
        .evaluate((element, kept) => element === kept, handle, { timeout: 500 })
        .catch(() => false)
    : false
  const after = same ? await describe(locator) : null
  return [after ?? (target != null ? `${targetText(target)} (gone)` : null), ...notes]
    .filter(Boolean)
    .join("; ")
}

// The tree as nodes, each with the range of lines its subtree spans.
function nodesOf(tree) {
  const lines = tree.split("\n")
  const nodes = lines.map((line, start) => {
    const indent = line.search(/\S/)
    const body = line.trim().replace(/^- /, "")
    const [, role = "", name = ""] = body.match(/^([a-z]+)(?: "((?:[^"\\]|\\.)*)")?/) ?? []
    let end = start + 1
    while (end < lines.length && lines[end].search(/\S/) > indent) {
      end++
    }
    return { start, end, role, name }
  })
  const textOf = (node) => lines.slice(node.start, node.end).join(" ").toLowerCase()
  const show = (node, max = 40) => {
    const part = lines.slice(node.start, node.end)
    const indent = part[0].search(/\S/)
    const shown = part.slice(0, max).map((line) => line.slice(indent))
    if (part.length > max) {
      shown.push(`… ${part.length - max} more lines`)
    }
    return shown.join("\n")
  }
  return { nodes, textOf, show }
}

const popupRoles = ["dialog", "alertdialog", "menu", "listbox"]
const labelledRoles = ["region", "group", "dialog", "alertdialog", "tabpanel", "form", "menu", "listbox", "radiogroup", "table", "navigation"]
const textRoles = ["listitem", "row", "article"]

// What the model needs after a failed step instead of the whole page: an open
// popup, the part of the page each scope of the target names, or the elements
// named like a scope that is not a container. Cut from one tree, so its refs
// work in the next batch. Null when none of these is on the page.
async function failureContext(page, target) {
  const tree = await snapshotOf(page)
  const { nodes, textOf, show } = nodesOf(tree)
  const parts = []
  const inside = (node, outer) => node.start >= outer.start && node.end <= outer.end
  const outermost = (found) => found.filter((node) => !found.some((other) => other !== node && inside(node, other)))
  const innermost = (found) => found.filter((node) => !found.some((other) => other !== node && inside(other, node)))

  const popups = outermost(nodes.filter((node) => popupRoles.includes(node.role)))
  for (const popup of popups.slice(0, 2)) {
    // Escape closes one menu at a time, the innermost first.
    const menus = nodes.filter((node) => (node.role === "menu" || node.role === "listbox") && inside(node, popup)).length
    const close = menus === 1 ? " A press Escape step closes it." : menus > 1 ? ` It is ${menus} menus deep: ${menus} press Escape steps close it.` : ""
    parts.push(`Open now, and in the way of the rest of the page:${close}\n${show(popup)}`)
  }

  const scopes = target && typeof target === "object" && !target.ref ? [target.within ?? []].flat() : []
  if (scopes.length) {
    let within = null
    let missing = null
    for (const scope of scopes) {
      const wanted = scope.trim().toLowerCase()
      const like = (name) => {
        const found = name.trim().toLowerCase()
        return found.length > 0 && (found.includes(wanted) || (found.length >= 3 && wanted.includes(found)))
      }
      const kinds = wanted === "dialog" ? ["dialog", "alertdialog"] : [...labelledRoles, ...textRoles].includes(wanted) ? [wanted] : null
      const found = innermost(
        nodes.filter(
          (node) =>
            (!within || within.some((outer) => inside(node, outer))) &&
            (kinds?.includes(node.role) ||
              (labelledRoles.includes(node.role) && like(node.name)) ||
              (textRoles.includes(node.role) && textOf(node).includes(wanted)))
        )
      )
      if (found.length === 0) {
        missing = scope
        break
      }
      within = found
    }
    if (missing != null) {
      const named = nodes
        .filter((node) => node.role && node.role !== "text" && node.name.toLowerCase().includes(missing.trim().toLowerCase()))
        .slice(0, 5)
      parts.push(
        named.length
          ? `No section, row or dialog on the page now is "${missing}". Named like it:\n${named.map((node) => show(node, 1)).join("\n")}`
          : `Nothing on the page now is named "${missing}". The page now:\n${tree}`
      )
    } else {
      const shown = within.filter((node) => !popups.some((popup) => inside(node, popup)))
      for (const node of shown.slice(0, 3)) {
        parts.push(`In "${scopes.join(" > ")}" now:\n${show(node)}`)
      }
      if (shown.length > 3) {
        parts.push(`${shown.length - 3} more parts of the page match "${scopes.join(" > ")}".`)
      }
    }
  }
  return parts.length ? parts.join("\n\n") : null
}

async function batch(page, input, options) {
  const { steps } = JSON.parse(input || "{}")
  if (!Array.isArray(steps) || steps.length === 0) {
    return "Error: send {\"steps\": [...]}."
  }
  const lines = []
  for (const [index, step] of steps.entries()) {
    const label = `${index + 1}. ${step.action} ${step.target != null ? targetText(step.target) : ""}`.trim()
    try {
      lines.push(`${label}: ok → ${await runStep(page, step, options)}`)
    } catch (error) {
      lines.push(`${label}: failed. ${String(error?.message ?? error).split("\n")[0]}`)
      const kept = index === 1 ? "Step 1 stays done. " : index > 1 ? `Steps 1 to ${index} stay done. ` : ""
      if (index + 1 < steps.length) {
        const rest = index + 2 === steps.length ? `Step ${steps.length} was not run.` : `Steps ${index + 2} to ${steps.length} were not run.`
        lines.push(`${rest} ${kept}Send steps ${index + 1} to ${steps.length} again, fixed, in one batch.`)
      } else if (kept) {
        lines.push(kept.trim())
      }
      const target = step.target != null ? normalize(step.target, { names: options.names ?? false }) : null
      const context = await failureContext(page, target).catch(() => null)
      lines.push("", ...(context ? [context] : ["The page now:", await snapshotOf(page)]))
      return lines.join("\n")
    }
  }
  lines.push(`All ${steps.length} steps done.`)
  return lines.join("\n")
}

// Matching lines of the tree, each under the lines of its ancestors.
async function find(page, input) {
  let text
  try {
    ;({ text } = JSON.parse(input || "{}"))
  } catch {
    text = input
  }
  if (!text) {
    return "Error: send {\"text\": \"...\"}."
  }
  const lines = (await snapshotOf(page)).split("\n")
  const wanted = String(text).toLowerCase()
  const groups = []
  for (const [index, line] of lines.entries()) {
    if (!line.toLowerCase().includes(wanted)) {
      continue
    }
    const path = [line]
    let indent = line.search(/\S/)
    for (let back = index - 1; back >= 0 && indent > 0; back--) {
      const above = lines[back].search(/\S/)
      if (above < indent) {
        path.unshift(lines[back])
        indent = above
      }
    }
    groups.push(path.join("\n"))
    if (groups.length === 20) {
      break
    }
  }
  return groups.length ? groups.join("\n\n") : `Nothing matches "${text}".`
}

const targetSchema = {
  description:
    'A ref from the snapshot like "e12", or {"role", "name", "within"}. role is an ARIA role: button, link, tab, menuitem, option, textbox, combobox, checkbox, switch, radio and so on. name is the accessible name: an exact match first, then a case-insensitive part of it. within picks among elements with the same name: the label of a section, region or dialog the element is in, or the text of its row or list item.',
  anyOf: [
    { type: "string" },
    {
      type: "object",
      properties: {
        role: { type: "string" },
        name: { type: "string" },
        within: { type: "string" },
      },
      additionalProperties: false,
    },
  ],
}

const disclosureSelector = '[aria-expanded="false"]:not([aria-haspopup]):not([role="combobox"])'

// The tree of one element without refs: refs of what survey opens would not
// outlive its putting things back.
const treeOf = async (locator) => prune(await locator.ariaSnapshot({ timeout }))

const indent = (text, by) =>
  text
    .split("\n")
    .map((line) => " ".repeat(by) + line)
    .join("\n")

// The page in one read: the current view, then each other tab and each
// collapsed section, opened one at a time and put back. Menus and dialogs are
// not opened.
const popupTriggerSelector = '[aria-haspopup]:not([aria-haspopup="false"])[aria-expanded="false"]'

// Where a popup trigger sits: its name, the text of its row, and which list the
// row is in, so identical menus on the rows of one list can be listed once.
const placeOf = (handle) =>
  handle.evaluate((element) => {
    const labelledBy = element.getAttribute("aria-labelledby")
    const name = (
      element.getAttribute("aria-label") ??
      (labelledBy
        ? labelledBy.split(/\s+/).map((id) => document.getElementById(id)?.textContent ?? "").join(" ")
        : null) ??
      element.textContent ??
      ""
    ).trim()
    const role = element.getAttribute("role") ?? (element.tagName === "BUTTON" ? "button" : element.tagName.toLowerCase())
    const row = element.closest('li, tr, [role="listitem"], [role="row"]')
    const list = row?.parentElement?.closest('ul, ol, table, [role="list"], [role="table"], [role="grid"]')
    const lists = [...document.querySelectorAll('ul, ol, table, [role="list"], [role="table"], [role="grid"]')]
    return {
      name,
      role,
      row: row ? row.innerText.replace(/\s+/g, " ").trim().slice(0, 80) : null,
      list: list ? lists.indexOf(list) : null,
    }
  })

// The items of the popup a trigger opened, read without choosing one.
const itemsOf = (page, handle) =>
  handle.evaluate((element) => {
    const id = element.getAttribute("aria-controls")
    const byId = id ? document.getElementById(id) : null
    const popups = [...document.querySelectorAll('[role="menu"], [role="listbox"], [role="dialog"]')].filter(
      (popup) => popup.getClientRects().length > 0
    )
    const popup = byId ?? popups.at(-1)
    if (!popup) {
      return null
    }
    return [...popup.querySelectorAll('[role^="menuitem"], [role="option"]')]
      .map((item) => item.textContent.replace(/\s+/g, " ").trim())
      .filter(Boolean)
  })

// Opens each closed menu and dropdown in scope, focus matches first, the rest up
// to `budget.left`, records its items, and closes it again without choosing.
async function popups(page, scope, focus, budget) {
  const triggers = scope.locator(popupTriggerSelector).filter({ visible: true })
  const count = Math.min(await triggers.count(), 200)
  const found = []
  for (let index = 0; index < count; index++) {
    const handle = await triggers.nth(index).elementHandle({ timeout })
    const place = await placeOf(handle)
    const text = `${place.name} ${place.row ?? ""}`.toLowerCase()
    found.push({ handle, place, focused: focus.some((word) => text.includes(word)) })
  }
  found.sort((a, b) => Number(b.focused) - Number(a.focused))
  const opened = []
  let skipped = 0
  for (const entry of found) {
    if (!entry.focused && (budget.focusOnly || budget.left <= 0)) {
      skipped++
      continue
    }
    budget.left--
    await entry.handle.click({ timeout })
    await settle(page)
    const items = await itemsOf(page, entry.handle)
    await page.keyboard.press("Escape")
    await settle(page)
    if ((await entry.handle.getAttribute("aria-expanded")) === "true") {
      await page.keyboard.press("Escape")
      await settle(page)
    }
    if (items) {
      opened.push({ ...entry.place, items })
    }
  }
  return { lines: popupLines(opened), skipped }
}

// One line per distinct menu: identical menus on the rows of one list are
// listed once, with the rows whose menu differs listed after them.
function popupLines(opened) {
  const lines = []
  const byList = new Map()
  for (const entry of opened) {
    if (entry.list == null || entry.row == null) {
      lines.push(`${entry.role} "${entry.name}" opens: ${entry.items.join(", ")}`)
      continue
    }
    byList.set(entry.list, [...(byList.get(entry.list) ?? []), entry])
  }
  for (const entries of byList.values()) {
    const counts = new Map()
    for (const entry of entries) {
      const key = entry.items.join(", ")
      counts.set(key, (counts.get(key) ?? 0) + 1)
    }
    const [common] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]
    const same = entries.filter((entry) => entry.items.join(", ") === common)
    if (same.length > 3) {
      lines.push(`The ${same[0].role} on each row of the list (${same.length} rows) opens: ${common}`)
    } else if (same.length > 1) {
      const rows = same.map((entry) => `"${entry.row}"`).join(" and ")
      lines.push(`The ${same[0].role} on rows ${rows} opens: ${common}`)
    } else {
      lines.push(...same.map((entry) => `${entry.role} "${entry.name}" in row "${entry.row}" opens: ${common}`))
    }
    for (const entry of entries.filter((other) => other.items.join(", ") !== common)) {
      lines.push(`  except row "${entry.row}", whose ${entry.role} opens: ${entry.items.join(", ")}`)
    }
  }
  return lines
}


async function survey(page, input, { deep = false, focusOnly = false } = {}) {
  if (await popupOpen(page)) {
    return "A popup is open. Close it, or finish what it is for, before a survey."
  }
  let focus = []
  try {
    focus = [JSON.parse(input || "{}").focus ?? []].flat().map((word) => String(word).toLowerCase())
  } catch {
    focus = input ? [String(input).toLowerCase()] : []
  }
  const budget = { left: 30, focusOnly }
  let skipped = 0
  async function menusIn(scope) {
    if (!deep) {
      return []
    }
    const result = await popups(page, scope, focus, budget)
    skipped += result.skipped
    return result.lines
  }
  const out = []
  async function sections(scope) {
    const disclosures = scope.locator(disclosureSelector).filter({ visible: true })
    const count = Math.min(await disclosures.count(), 30)
    const parts = []
    for (let index = 0; index < count; index++) {
      const disclosure = disclosures.nth(index)
      const handle = await disclosure.elementHandle({ timeout })
      const name = (await handle.evaluate((element) => element.textContent ?? "")).trim()
      await handle.click({ timeout })
      await settle(page)
      const controls = await handle.getAttribute("aria-controls")
      const panel = controls ? page.locator(`[id="${controls}"]`) : null
      if (panel && (await panel.count())) {
        const menus = await menusIn(panel)
        parts.push(`Section "${name}" (closed now):\n${indent(await treeOf(panel), 2)}`, ...menus.map((line) => indent(line, 2)))
      }
      await handle.click({ timeout })
      await settle(page)
    }
    return parts
  }

  const panelOf = () => page.getByRole("tabpanel").filter({ visible: true }).first()
  const tabs = page.getByRole("tab").filter({ visible: true })
  const names = (await tabs.allTextContents()).map((name) => name.trim())
  const selected = page.getByRole("tab", { selected: true }).filter({ visible: true }).first()
  const original = (await selected.count()) ? (await selected.textContent()).trim() : null

  out.push(`Current view${original ? ` (tab "${original}")` : ""}:`, await treeOf(page.locator("body")))
  out.push(...(await menusIn(original ? panelOf() : page.locator("body"))))
  out.push(...(await sections(original ? panelOf() : page.locator("body"))))
  for (const name of names) {
    if (name === original) {
      continue
    }
    await page.getByRole("tab", { name, exact: true }).first().click({ timeout })
    await settle(page)
    const panel = panelOf()
    out.push("", `Tab "${name}" (not selected now):`, indent(await treeOf(panel), 2))
    out.push(...(await menusIn(panel)).map((line) => indent(line, 2)))
    out.push(...(await sections(panel)).map((part) => indent(part, 2)))
  }
  if (original) {
    await page.getByRole("tab", { name: original, exact: true }).first().click({ timeout })
    await settle(page)
  }
  if (skipped) {
    out.push(
      "",
      focusOnly
        ? `${skipped} menus and dropdowns did not match a focus word and were not opened.`
        : `${skipped} more menus were not opened. Survey again with focus words to open the ones you need.`
    )
  }
  // Element snapshots cleared the page's refs; the snapshot tool's refs work again.
  await page.locator("body").ariaSnapshot({ mode: "ai" })
  return out.join("\n")
}

// The plan variant's descriptions ask for the whole task in one call, planned
// from the task's words, as the bridge's `act` description does.
const planDescriptions = ({ surveyFirst, deepSurvey, focusSurvey }) => ({
  snapshot:
    "The page's accessibility tree, with a ref like [ref=e10] on each element. batch needs no snapshot first: use this only when a batch failed and its tree is not enough, or when your task depends on what is on the page now.",
  find:
    "The lines of the accessibility tree that contain the text, each under its ancestors. For finding one element after a batch could not.",
  batch: [
    "Does a whole task in one call, the save included.",
    "Runs steps in order and stops at the first that fails; a step fails unless it found its element and its change took. So a save as the last step only runs when every change before it is in place: that is the check before saving, and it needs no call of its own.",
    surveyFirst
      ? "Call survey once first, then plan every step up front from the names it lists. A step whose target is not found fails and returns the page's accessibility tree, and the steps before it stay done, so a wrong name costs one more call."
      : "Plan every step up front from the words in your task, without looking at the page first. A step whose target is not found fails and returns the page's accessibility tree, and the steps before it stay done, so a wrong guess costs one more call.",
    'Name a target by its label or name, like "Project name" or "Save"; part of a name is enough. Put where it is in front, separated by " > ": a section, the text of its row, or "dialog", like "Billing > Auto renew", "Jane Doe > Delete" for the Delete item in the menu on Jane Doe\'s row, or "dialog > Confirm". When your task says where something is, put that first, since two sections can hold the same name.',
    "A target on another tab, in a closed section or in a closed menu on its row is opened for you, and what holds it is left open.",
    "Actions: click; fill (value: the text); select (value: an option's text; opens the dropdown and picks it); check (value: true or false; sets a checkbox or switch, and does nothing if it is already set); press (value: a key like Enter or Escape; target optional).",
    "Returns each step with its element's state after it.",
    'Example: {"steps": [{"action": "fill", "target": "Display name", "value": "Acme"}, {"action": "click", "target": "Jane Doe > Delete"}, {"action": "click", "target": "dialog > Delete"}, {"action": "check", "target": "Billing > Auto renew", "value": false}, {"action": "click", "target": "Save"}]}.',
  ].join(" "),
  survey: focusSurvey
    ? "Lists the whole page in one call: the current view, then every other tab and every collapsed section, each opened in turn and put back as it was. It also opens the menus and dropdowns whose row or label matches a focus word, lists their items and closes them without choosing one; it opens no others. Dialogs are not opened. It shows names, not refs: name targets as batch describes. Call it once, before your first batch, with focus: the names and words from your task, like the rows you will change and the fields you will set."
    : deepSurvey
    ? "Lists the whole page in one call: the current view, then every other tab and every collapsed section, each opened in turn and put back as it was. It also opens the menus and dropdowns there, lists their items and closes them without choosing one; identical menus on the rows of a list are listed once. It opens up to 30, those whose row or label matches a focus word first and always. Dialogs are not opened. It shows names, not refs: name targets as batch describes. Call it once, before your first batch, with focus: the names and words from your task, like the rows you will change and the items you will choose."
    : "Lists the whole page in one call: the current view, then every other tab and every collapsed section, each opened in turn and put back as it was. Menus and dialogs are not opened, so their items are not listed. It shows names, not refs: name targets as batch describes. Call it once, before your first batch.",
})

const planTargetSchema = {
  description:
    'A name with where it is in front, like "Billing > Auto renew" or "dialog > Confirm", or a ref from the snapshot like "e12".',
  type: "string",
}

function ariaBatchTools(page, { revealHidden, plan = false, surveyFirst = false, deepSurvey = false, focusSurvey = false }) {
  const batchDescription = [
    "Runs steps on the page in order and reports each one with the element's state after it.",
    "It stops at the first step that fails and then returns the page's accessibility tree.",
    "Put as many steps in one call as you can: a step may target an element that only appears after an earlier step, such as a menu item or a dialog's button.",
    "Actions: click; fill (value: the text); select (value: an option's text; opens a dropdown and picks it); check (value: true or false; sets a checkbox or switch, and does nothing if it is already set); press (value: a key like Enter or Escape; target optional).",
    revealHidden
      ? "If no visible element matches a target, it looks behind unselected tabs and collapsed sections, and leaves open the one that holds it."
      : null,
  ]
    .filter(Boolean)
    .join(" ")
  const source = "browser tools on the accessibility tree"
  const described = [
    {
      name: "survey",
      description: "",
      inputSchema: deepSurvey
        ? { type: "object", properties: { focus: { type: "array", items: { type: "string" } } } }
        : { type: "object", properties: {} },
    },
    {
      name: "snapshot",
      description: "The page's accessibility tree, with a ref like [ref=e10] on each element.",
      inputSchema: { type: "object", properties: {} },
    },
    {
      name: "find",
      description: "The lines of the accessibility tree that contain the text, each under its ancestors.",
      inputSchema: { type: "object", properties: { text: { type: "string" } }, required: ["text"] },
    },
    {
      name: "batch",
      description: batchDescription,
      inputSchema: {
        type: "object",
        properties: {
          steps: {
            type: "array",
            items: {
              type: "object",
              properties: {
                action: { enum: ["click", "fill", "select", "check", "press"] },
                target: targetSchema,
                value: { type: ["string", "boolean"] },
              },
              required: ["action"],
            },
          },
        },
        required: ["steps"],
      },
    },
  ]
    .filter((tool) => tool.name !== "survey" || surveyFirst)
    .map((tool) => ({
    ...tool,
    ...(plan && { description: planDescriptions({ surveyFirst, deepSurvey, focusSurvey })[tool.name] }),
    source,
    example: deepSurvey
      ? `survey '{"focus":["Jane Doe","Delete"]}'`
      : surveyFirst
      ? "survey"
      : plan
      ? `batch '{"steps":[{"action":"click","target":"Save"}]}'`
      : `batch '{"steps":[{"action":"click","target":{"role":"tab","name":"Members"}}]}'`,
  }))
  if (plan) {
    described.find((tool) => tool.name === "batch").inputSchema.properties.steps.items.properties.target =
      planTargetSchema
  }
  const options = { revealHidden, names: plan }
  const available = {
    ...(surveyFirst && { survey: (input) => survey(page, input, { deep: deepSurvey, focusOnly: focusSurvey }) }),
    snapshot: () => snapshotOf(page),
    find: (input) => find(page, input),
    batch: (input) => batch(page, input, options),
  }
  return { described, available }
}

const ariaBatchVariants = {
  "aria-batch": { revealHidden: false },
  "aria-batch-reveal": { revealHidden: true },
  "aria-batch-plan": { revealHidden: true, plan: true },
  "aria-batch-survey": { revealHidden: true, plan: true, surveyFirst: true },
  "aria-batch-survey-deep": { revealHidden: true, plan: true, surveyFirst: true, deepSurvey: true },
  "aria-batch-survey-focus": { revealHidden: true, plan: true, surveyFirst: true, deepSurvey: true, focusSurvey: true },
}

export { ariaBatchTools, ariaBatchVariants, prune }
