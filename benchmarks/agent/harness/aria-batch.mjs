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
  if (target.within) {
    parts.push(`within "${target.within}"`)
  }
  return parts.filter(Boolean).join(" ")
}

// Every visible element that matches: an exact name, else a case-insensitive
// part of the name. With `within`, only those inside a container that matches it,
// the closest container winning. A container matches by its label (a region,
// group, dialog, tab panel...) or, for a list item or row, by its text, and
// either may contain the other: "Email notifications" matches region "Email".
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
  if (!target.within) {
    return all
  }
  const distances = await Promise.all(
    all.map((locator) =>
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
        let depth = 0
        for (let node = element.parentElement; node; node = node.parentElement, depth++) {
          const role = roleOf(node)
          if (labelled.includes(role) && matches(labelOf(node))) {
            return depth
          }
          if (byText.includes(role) && matches(node.innerText ?? "")) {
            return depth
          }
        }
        return Infinity
      }, target.within, { timeout })
    )
  )
  const best = Math.min(...distances)
  return best === Infinity ? [] : all.filter((_, index) => distances[index] === best)
}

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
async function reveal(page, target) {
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

  const inView = await tryDisclosures()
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
    const inTab = await tryDisclosures()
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

async function runStep(page, step, { revealHidden }) {
  const { action, target, value } = step
  const notes = []
  let locator = null
  if (target != null) {
    let found = await resolve(page, target)
    if (found.length === 0 && revealHidden && typeof target !== "string") {
      if (await popupOpen(page)) {
        throw new Error(`No ${targetText(target)} is visible, and a popup is open, so tabs and sections were not searched.`)
      }
      const opened = await reveal(page, target)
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
  const after = locator ? await describe(locator) : null
  return [after ?? (target != null ? `${targetText(target)} (gone)` : null), ...notes]
    .filter(Boolean)
    .join("; ")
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
      if (index + 1 < steps.length) {
        lines.push(`Steps ${index + 2} to ${steps.length} were not run.`)
      }
      lines.push("", "The page now:", await snapshotOf(page))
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

function ariaBatchTools(page, { revealHidden }) {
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
  ].map((tool) => ({
    ...tool,
    source,
    example: `batch '{"steps":[{"action":"click","target":{"role":"tab","name":"Members"}}]}'`,
  }))
  const options = { revealHidden }
  const available = {
    snapshot: () => snapshotOf(page),
    find: (input) => find(page, input),
    batch: (input) => batch(page, input, options),
  }
  return { described, available }
}

const ariaBatchVariants = {
  "aria-batch": { revealHidden: false },
  "aria-batch-reveal": { revealHidden: true },
}

export { ariaBatchTools, ariaBatchVariants, prune }
