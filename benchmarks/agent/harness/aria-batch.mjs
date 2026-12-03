// A browser tool that reads only the accessibility tree and acts only through
// ARIA roles and names, like the browser arm, but runs a list of steps in one
// call, names targets the way a task does ("Jane Doe > Delete"), and first lists
// what sits behind tabs and collapsed sections. It knows nothing about Base UI
// or React and runs no code from the agent.
//
// It opens only what ARIA says just shows content: tabs, disclosures
// (aria-expanded without aria-haspopup), and, for a step that names the row or
// section a target is in, the menus there (aria-haspopup "menu" or "true"). It
// never opens a dialog trigger, a listbox, grid or tree trigger, or a combobox
// to look inside, and presses Escape only to close a menu or list, never a
// dialog.

// Waits until the page stops changing: no DOM change for 50 ms and no running
// animation, at most a second, so a step costs only as long as its effect.
const settle = (page) =>
  page
    .evaluate(
      () =>
        new Promise((done) => {
          const start = performance.now()
          let timer
          const finish = () => {
            observer.disconnect()
            clearTimeout(timer)
            done()
          }
          const check = () => {
            const moving = document.getAnimations().some((animation) => animation.playState === "running")
            if (moving && performance.now() - start < 1000) {
              quiet()
            } else {
              finish()
            }
          }
          const quiet = () => {
            clearTimeout(timer)
            timer = setTimeout(check, 50)
          }
          const observer = new MutationObserver(quiet)
          observer.observe(document, { subtree: true, childList: true, attributes: true, characterData: true })
          quiet()
          setTimeout(finish, 1000)
        })
    )
    .catch(() => page.waitForTimeout(150))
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
        // A table cell's scopes are its column's and its row's headers.
        const headersOf = (cell) => {
          const row = cell.closest('tr, [role="row"]')
          const table = cell.closest('table, [role="table"], [role="grid"]')
          if (!row || !table) {
            return []
          }
          const cells = [...row.children]
          const column = cells.indexOf(cell)
          const headerRow = [...table.querySelectorAll('tr, [role="row"]')].find((other) =>
            [...other.children].some((child) => child.tagName === "TH" && child.getAttribute("scope") !== "row" || child.getAttribute("role") === "columnheader")
          )
          const headers = []
          if (headerRow && headerRow !== row && headerRow.children[column]) {
            headers.push(headerRow.children[column].textContent ?? "")
          }
          const rowHeader = cells.find((child) => (child.tagName === "TH" && child.getAttribute("scope") !== "col") || child.getAttribute("role") === "rowheader")
          if (rowHeader && rowHeader !== cell) {
            headers.push(rowHeader.textContent ?? "")
          }
          return headers
        }
        let depth = 0
        for (let node = element.parentElement; node; node = node.parentElement, depth++) {
          const role = roleOf(node)
          if ((node.tagName === "TD" || node.tagName === "TH" || role === "cell" || role === "gridcell") && headersOf(node).some(matches)) {
            return depth
          }
          if (kind?.includes(role)) {
            return depth
          }
          if (labelled.includes(role) && matches(labelOf(node))) {
            return depth
          }
          if (byText.includes(role) && matches(node.innerText ?? "")) {
            return depth
          }
          // A panel is named by the disclosure that controls it.
          const controller = node.id ? document.querySelector(`[aria-controls~="${CSS.escape(node.id)}"]`) : null
          if (controller && matches(controller.getAttribute("aria-label") ?? controller.textContent ?? "")) {
            return depth
          }
        }
        return Infinity
      }, scope, { timeout })

// Waits briefly for an element that an earlier step makes appear. Each step
// ends once the page is quiet, so what it makes appear is mostly there.
async function resolve(page, target, wait = 250) {
  const deadline = Date.now() + wait
  for (;;) {
    const found = await candidates(page, target)
    if (found.length > 0 || Date.now() >= deadline) {
      return found
    }
    await page.waitForTimeout(100)
  }
}

// Menus and lists, which a press of Escape closes without choosing anything.
const openMenus = (page) =>
  page.getByRole("menu").or(page.getByRole("listbox")).filter({ visible: true }).count()

// Closes the open menus and lists when the step's element is not in one of
// them, so they do not cover it. Dialogs are left open: closing one can cancel
// what it is for.
async function closeMenusOutside(page, locator) {
  if (!(await openMenus(page))) {
    return false
  }
  if (locator) {
    const inside = await locator
      .evaluate((element) => Boolean(element.closest('[role="menu"], [role="listbox"]')), undefined, { timeout })
      .catch(() => false)
    if (inside) {
      return false
    }
  }
  for (let tries = 0; tries < 4 && (await openMenus(page)); tries++) {
    await page.keyboard.press("Escape")
    await settle(page)
  }
  return true
}

const popupOpen = (page) =>
  ["dialog", "alertdialog", "menu", "listbox"]
    .map((role) => page.getByRole(role))
    .reduce((all, locator) => all.or(locator))
    .filter({ visible: true })
    .count()
    .then((count) => count > 0)

// What reveal and survey may open: disclosures, and (reveal only) menus.
const disclosureSelector = '[aria-expanded="false"]:not([aria-haspopup]):not([role="combobox"])'
const menuTriggerSelector = ['[aria-haspopup="menu"]', '[aria-haspopup="true"]']
  .map((selector) => `${selector}[aria-expanded="false"]:not([role="combobox"])`)
  .join(", ")

// Looks behind collapsed sections, then behind each unselected tab and its
// collapsed sections. Leaves open what holds the target and puts back the rest.
// For a target with a scope, it first tries the closed menus inside the scope,
// like the menu on a named row.
async function reveal(page, target) {
  const found = async () => (await candidates(page, target)).length > 0
  // Tabs and sections named like the step's scope are tried first.
  const scopes = [target.within ?? []].flat().map((scope) => scope.trim().toLowerCase())
  const likely = (name) => {
    const text = name.trim().toLowerCase()
    return scopes.some((scope) => text.length > 0 && (text.includes(scope) || (text.length >= 3 && scope.includes(text))))
  }
  const byLikely = (items, nameOf) => [...items.filter((item) => likely(nameOf(item))), ...items.filter((item) => !likely(nameOf(item)))]
  const disclosures = page.locator(disclosureSelector).filter({ visible: true })

  async function tryDisclosures() {
    const count = await disclosures.count()
    const names = await disclosures.allTextContents()
    const order = byLikely(Array.from({ length: count }, (_, index) => index), (index) => names[index] ?? "")
    for (const index of order) {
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
    if (!target.within) {
      return null
    }
    const triggers = page.locator(menuTriggerSelector).filter({ visible: true })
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
      if ((await handle.getAttribute("aria-expanded")) === "true") {
        await page.keyboard.press("Escape")
        await settle(page)
      }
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
  for (const name of byLikely(names, (name) => name)) {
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

// On or off: aria-checked for checkboxes, radios and switches, aria-pressed for
// toggle buttons, else a native input's checked.
const stateOf = (locator) =>
  locator.evaluate((element) => {
    const aria = element.getAttribute("aria-checked") ?? element.getAttribute("aria-pressed")
    return aria != null ? aria === "true" : Boolean(element.checked)
  }, undefined, { timeout })

// A target is a ref like "e12", or a name with its scopes in front:
// "Email notifications > Deploy failures".
function normalize(target) {
  if (typeof target !== "string" || /^e\d+$/.test(target.trim())) {
    return target
  }
  const parts = target.split(">").map((part) => part.trim()).filter(Boolean)
  const name = parts.pop()
  return parts.length ? { name, within: parts } : { name }
}

async function runStep(page, step, previous) {
  const { action, value } = step
  const target = step.target != null ? normalize(step.target) : null
  const notes = []
  let locator = null
  let handle = null
  if (target != null) {
    let found = await resolve(page, target)
    if (found.length === 1 && (await closeMenusOutside(page, found[0]))) {
      notes.push("closed the open menu first")
      found = await candidates(page, target)
    }
    if (found.length === 0 && typeof target !== "string" && !target.ref) {
      if (await closeMenusOutside(page, null)) {
        notes.push("closed the open menu first")
        found = await resolve(page, target, 300)
      }
    }
    if (found.length === 0 && typeof target !== "string" && !target.ref) {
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
        `${found.length} elements match ${targetText(target)}: ${options.join("; ")}. Use a ref, the exact name, or put where it is in front, like "Jane Doe > Delete".`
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

  // The previous step's tree is still the page's when this step opened and
  // closed nothing to reach its target.
  const before = previous && notes.length === 0 ? previous : await snapshotOf(page)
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
      if (Array.isArray(value)) {
        // Exactly these options selected, the others not.
        await settle(page)
        const listbox = page.getByRole("listbox").filter({ visible: true }).last()
        const all = listbox.getByRole("option")
        const names = await all.evaluateAll((elements) =>
          elements.map((element) => [element.textContent.trim(), element.getAttribute("aria-selected") === "true"])
        )
        const wanted = value.map((name) => String(name).toLowerCase())
        const unknown = wanted.filter((name) => !names.some(([text]) => text.toLowerCase().includes(name)))
        if (unknown.length) {
          await page.keyboard.press("Escape")
          throw new Error(`No option ${unknown.map((name) => `"${name}"`).join(", ")}. Options: ${names.map(([text]) => text).join(", ")}.`)
        }
        for (const [at, [text, on]] of names.entries()) {
          if (wanted.some((name) => text.toLowerCase().includes(name)) !== on) {
            await all.nth(at).click({ timeout })
            await settle(page)
          }
        }
      } else {
        const options = await resolve(page, { role: "option", name: String(value) })
        if (options.length !== 1) {
          await page.keyboard.press("Escape")
          throw new Error(
            options.length ? `${options.length} options match "${value}".` : `No option "${value}".`
          )
        }
        await options[0].click({ timeout })
      }
      await settle(page)
      // A list that lets you pick more than one stays open after a pick.
      if (await page.getByRole("listbox").filter({ visible: true }).count()) {
        await page.keyboard.press("Escape")
      }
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
  const switchedTab = /^tab /.test(after ?? "")
  const tree = await snapshotOf(page)
  const effects = effectsOf(before, tree, action, switchedTab)
  return {
    text: [after ?? (target != null ? `${targetText(target)} (gone)` : null), ...notes, ...effects].filter(Boolean).join("; "),
    after: tree,
    handle: same ? handle : null,
    locator: same ? locator : null,
  }
}

// What a batch leaves that is easy to miss: the values its steps set, read
// again now, a filled field whose form was not submitted, and a dialog still
// open.
async function afterBatch(page, done) {
  const lines = []
  const values = []
  for (const { step, handle, locator } of done) {
    if (!handle || !["fill", "select", "check"].includes(step.action)) {
      continue
    }
    const same = await locator
      .evaluate((element, kept) => element === kept, handle, { timeout: 500 })
      .catch(() => false)
    if (same) {
      const text = await describe(locator)
      if (text && !values.includes(text)) {
        values.push(text)
      }
    }
  }
  if (values.length) {
    lines.push(`Now: ${values.join("; ")}.`)
  }
  const clicked = done.filter(({ step }) => step.action === "click" || step.action === "press").map(({ handle }) => handle).filter(Boolean)
  for (const { step, handle } of done) {
    if (step.action !== "fill" || !handle) {
      continue
    }
    const unsent = await handle
      .evaluate((element, pressed) => {
        const form = element.isConnected ? element.form ?? element.closest("form") : null
        const submit = form?.querySelector('button[type="submit"], button:not([type]), input[type="submit"]')
        if (!submit || pressed.some((other) => other === submit || other === element)) {
          return null
        }
        return submit.getAttribute("aria-label") ?? submit.textContent?.trim() ?? "submit"
      }, clicked)
      .catch(() => null)
    if (unsent) {
      lines.push(`Not applied yet: ${targetText(normalize(step.target))} is in a form whose "${unsent}" button was not pressed.`)
    }
  }
  const dialogs = await page
    .getByRole("dialog")
    .filter({ visible: true })
    .evaluateAll((elements) =>
      elements.map((element) => {
        const id = element.getAttribute("aria-labelledby")
        const name = (id && document.getElementById(id)?.textContent) || element.getAttribute("aria-label") || ""
        const buttons = [...element.querySelectorAll("button, [role=button]")].map((button) => button.getAttribute("aria-label") || button.textContent.trim())
        return `dialog "${name.trim()}" (${buttons.filter(Boolean).join(", ")})`
      })
    )
    .catch(() => [])
  for (const dialog of dialogs) {
    lines.push(`Still open: ${dialog}.`)
  }
  return lines
}

// What a step did that its element's state does not show: the popups it
// opened, with what is in them, and the rows it changed or removed. Rows are
// not compared across a tab switch, and count as removed only after a click:
// typing in a filter hides rows without removing them.
function effectsOf(before, after, action, switchedTab) {
  const plain = (line) => line.replace(/ \[ref=[^\]]+\]/g, "")
  const read = (tree) => {
    const { nodes, textOf } = nodesOf(tree)
    const lines = tree.split("\n").map(plain)
    // Where a node is, by the roles that hold it. Refs and names do not do:
    // the page behind a modal dialog is inert and loses both.
    const pathOf = (node) =>
      [...nodes.filter((other) => other.start < node.start && other.end >= node.end), node]
        .map((other) => other.role || "-")
        .join("/")
    // A row's own text: its text lines, without control names or what an open
    // popup inside it holds.
    const popupNodes = nodes.filter((node) => popupRoles.includes(node.role))
    const rowText = (node) =>
      lines
        .map((line, at) => ({ line: line.trim().replace(/^- /, ""), at }))
        .filter(({ at }) => at > node.start && at < node.end)
        .filter(({ at }) => !popupNodes.some((popup) => at >= popup.start && at < popup.end))
        .map(({ line }) => line.match(/^(?:text|generic|paragraph)(?: \[[^\]]*\])*: (.*)$/)?.[1] ?? "")
        .filter((text) => text && text !== "⋯")
        .join(" ")
    const popups = nodes
      .filter((node) => popupRoles.includes(node.role))
      .map((node) => ({
        key: node.name ? `${node.role} "${node.name}"` : node.role,
        items: nodes
          .filter((item) => item.start > node.start && item.end <= node.end && /^(menuitem|menuitemradio|menuitemcheckbox|option|button)$/.test(item.role))
          .map((item) => item.name)
          .filter(Boolean),
      }))
    const lists = nodes
      .filter((node) => node.role === "list" || node.role === "table" || node.role === "grid")
      .map((node) => ({
        path: pathOf(node),
        holder: pathOf(node).split("/").slice(0, -1).join("/"),
        rows: nodes
          .filter((row) => row.start > node.start && row.end <= node.end && textRoles.includes(row.role))
          .map(rowText),
      }))
    const paths = new Set(nodes.map(pathOf))
    return { popups, lists, paths }
  }
  const was = read(before)
  const now = read(after)
  const out = []
  for (const popup of now.popups) {
    if (!was.popups.some((other) => other.key === popup.key) && popup.items.length) {
      out.push(`opened ${popup.key}: ${popup.items.slice(0, 8).join(", ")}`)
    }
  }
  const nameOf = (row) => row.split(" ").slice(0, 2).join(" ")
  const changed = []
  if (switchedTab) {
    return out
  }
  for (const old of was.lists) {
    if (action === "click" && !now.paths.has(old.path) && now.paths.has(old.holder)) {
      changed.push(...old.rows.map((row) => `row "${row}" is gone`))
    }
  }
  for (const list of now.lists) {
    const old = was.lists.find((other) => other.path === list.path)
    if (!old) {
      continue
    }
    for (const row of list.rows) {
      const previous = old.rows.find((other) => nameOf(other) === nameOf(row))
      if (previous && previous !== row) {
        changed.push(`row "${nameOf(row)}" now reads "${row}"`)
      }
    }
    for (const row of action === "click" ? old.rows : []) {
      if (!list.rows.some((other) => nameOf(other) === nameOf(row))) {
        changed.push(`row "${row}" is gone`)
      }
    }
  }
  if (changed.length > 0 && changed.length <= 3) {
    out.push(...changed)
  }
  return out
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

async function batch(page, input) {
  const { steps } = JSON.parse(input || "{}")
  if (!Array.isArray(steps) || steps.length === 0) {
    return "Error: send {\"steps\": [...]}."
  }
  const lines = []
  const done = []
  let previous = null
  for (const [index, step] of steps.entries()) {
    const label = `${index + 1}. ${step.action} ${step.target != null ? targetText(step.target) : ""}`.trim()
    try {
      const result = await runStep(page, step, previous)
      previous = result.after
      done.push({ step, handle: result.handle, locator: result.locator })
      lines.push(`${label}: ok → ${result.text}`)
    } catch (error) {
      lines.push(`${label}: failed. ${String(error?.message ?? error).split("\n")[0]}`)
      const kept = index === 1 ? "Step 1 stays done. " : index > 1 ? `Steps 1 to ${index} stay done. ` : ""
      if (index + 1 < steps.length) {
        const rest = index + 2 === steps.length ? `Step ${steps.length} was not run.` : `Steps ${index + 2} to ${steps.length} were not run.`
        lines.push(`${rest} ${kept}Send steps ${index + 1} to ${steps.length} again, fixed, in one batch.`)
      } else if (kept) {
        lines.push(kept.trim())
      }
      const target = step.target != null ? normalize(step.target) : null
      const context = await failureContext(page, target).catch(() => null)
      lines.push("", ...(context ? [context] : ["The page now:", await snapshotOf(page)]))
      return lines.join("\n")
    }
  }
  lines.push(`All ${steps.length} steps done.`, ...(await afterBatch(page, done)))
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
async function survey(page) {
  if (await popupOpen(page)) {
    return "A popup is open. Close it, or finish what it is for, before a survey."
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
        parts.push(`Section "${name}" (closed now):\n${indent(await treeOf(panel), 2)}`)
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
  out.push(...(await sections(original ? panelOf() : page.locator("body"))))
  for (const name of names) {
    if (name === original) {
      continue
    }
    await page.getByRole("tab", { name, exact: true }).first().click({ timeout })
    await settle(page)
    const panel = panelOf()
    out.push("", `Tab "${name}" (not selected now):`, indent(await treeOf(panel), 2))
    out.push(...(await sections(panel)).map((part) => indent(part, 2)))
  }
  if (original) {
    await page.getByRole("tab", { name: original, exact: true }).first().click({ timeout })
    await settle(page)
  }
  // Element snapshots cleared the page's refs; the snapshot tool's refs work again.
  await page.locator("body").ariaSnapshot({ mode: "ai" })
  return out.join("\n")
}

const descriptions = {
  survey:
    "Lists the whole page in one call: the current view, then every other tab and every collapsed section, each opened in turn and put back as it was. Menus and dialogs are not opened, so their items are not listed. It shows names, not refs: name targets as batch describes. Call it once, before your first batch.",
  snapshot:
    "The page's accessibility tree, with a ref like [ref=e10] on each element. batch needs no snapshot first: use this only when a batch failed and what it returned is not enough, or when your task depends on what is on the page now.",
  find:
    "The lines of the accessibility tree that contain the text, each under its ancestors. For finding one element after a batch could not.",
  batch: [
    "Does a whole task in one call, the save included.",
    "Runs steps in order and stops at the first that fails; a step fails unless it found its element and its change took. So a save as the last step only runs when every change before it is in place: that is the check before saving, and it needs no call of its own.",
    "Call survey once first, then plan every step up front from the names it lists. A step whose target is not found fails and returns what is there instead: an open menu or dialog, the row or section the step named, or the page. The steps before it stay done, so a wrong name costs one more call.",
    'Name a target by its label or name, like "Project name" or "Save"; part of a name is enough. Put where it is in front, separated by " > ": a section, the text of its row, the header of a table column, or "dialog", like "Billing > Auto renew", "Jane Doe > Delete" for the Delete item in the menu on Jane Doe\'s row, or "dialog > Confirm". When your task says where something is, put that first, since two sections can hold the same name.',
    "A target on another tab, in a closed section or in a closed menu on its row is opened for you, and what holds it is left open. A menu or list left open is closed before a step whose target is outside it.",
    "Actions: click; fill (value: the text); select (value: an option's text, or for a select that takes several, the list of every option that should end up selected; opens the dropdown, picks and closes it); check (value: true or false; sets a checkbox, switch or toggle button, and does nothing if it is already set); press (value: a key like Enter or Escape; target optional).",
    "Returns each step with its element's state after it, what it opened (the items of a menu, list or dialog) and the rows it changed or removed. After the last step it lists the values now set, a filled field whose form's button was not pressed, and a dialog still open. That is the check that the steps did what you meant: there is no need to look again with snapshot or find.",
    'Example: {"steps": [{"action": "fill", "target": "Display name", "value": "Acme"}, {"action": "click", "target": "Jane Doe > Delete"}, {"action": "click", "target": "dialog > Delete"}, {"action": "check", "target": "Billing > Auto renew", "value": false}, {"action": "click", "target": "Save"}]}.',
  ].join(" "),
}

const inputSchemas = {
  survey: { type: "object", properties: {} },
  snapshot: { type: "object", properties: {} },
  find: { type: "object", properties: { text: { type: "string" } }, required: ["text"] },
  batch: {
    type: "object",
    properties: {
      steps: {
        type: "array",
        items: {
          type: "object",
          properties: {
            action: { enum: ["click", "fill", "select", "check", "press"] },
            target: {
              description:
                'A name with where it is in front, like "Billing > Auto renew" or "dialog > Confirm", or a ref from the snapshot like "e12".',
              type: "string",
            },
            value: {
              description: "The text, the option's text, true or false, or a key; for a select that takes several options, every option that should end up selected.",
              anyOf: [{ type: "string" }, { type: "boolean" }, { type: "array", items: { type: "string" } }],
            },
          },
          required: ["action"],
        },
      },
    },
    required: ["steps"],
  },
}

function ariaBatchTools(page) {
  const described = Object.keys(descriptions).map((name) => ({
    name,
    description: descriptions[name],
    inputSchema: inputSchemas[name],
    source: "browser tools on the accessibility tree",
    example: "survey",
  }))
  const available = {
    survey: () => survey(page),
    snapshot: () => snapshotOf(page),
    find: (input) => find(page, input),
    batch: (input) => batch(page, input),
  }
  return { described, available }
}

export { ariaBatchTools }
