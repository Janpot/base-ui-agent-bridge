// Does the settings task on each screen built from adversarial/screen.tsx with
// plain Playwright, no agent tools, and checks the save: proof that every screen
// can be done and saves exactly what the task asks. node harness/screens.mjs
import assert from "node:assert/strict"
import { chromium } from "@playwright/test"
import { startApp } from "./app.mjs"
import { isCorrect } from "./task.mjs"

const screens = {
  roles: { role: "select", remove: "button", confirm: "Confirm" },
  continue: { confirm: "Continue" },
  submenu: { role: "submenu" },
  combobox: { role: "combobox" },
  collapsible: { sections: "collapsible" },
  "toggle-group": { notification: "toggle" },
  "popover-confirm": { remove: "popover" },
  paginated: { paginate: true },
  mix: { role: "submenu", remove: "popover", sections: "collapsible", notification: "toggle", paginate: true },
}
// Screens with no UI SDK twin.
const baseUiScreens = {
  "rename-radio": { name: "inline", visibility: "radio" },
  "multi-select": { notification: "select", remove: "typed" },
  "bulk-table": { role: "bulk", remove: "bulk" },
  "member-dialog": { role: "detail", remove: "detail" },
  "sidebar-table": { nav: "sidebar", notification: "matrix" },
}

async function doTask(
  page,
  {
    name = "field",
    visibility = "select",
    role = "menu",
    remove = "dialog",
    confirm = "Remove",
    notification = "switch",
    paginate = false,
    nav = "tabs",
  }
) {
  const open = (section) =>
    nav === "sidebar"
      ? page.getByRole("navigation", { name: "Settings" }).getByRole("link", { name: section }).click()
      : page.getByRole("tab", { name: section }).click()

  if (name === "inline") {
    await page.getByRole("button", { name: "Rename project" }).click()
    await page.getByRole("textbox", { name: "Project name" }).fill("Atlas")
    await page.getByRole("button", { name: "Rename", exact: true }).click()
  } else {
    await page.getByRole("textbox", { name: "Project name" }).fill("Atlas")
  }
  if (visibility === "radio") {
    await page.getByRole("radiogroup", { name: "Visibility" }).getByRole("radio", { name: "Internal" }).click()
  } else {
    await page.getByRole("combobox", { name: "Visibility" }).click()
    await page.getByRole("option", { name: "Internal" }).click()
  }
  await open("Members")
  const row = (name) =>
    role === "bulk" || remove === "bulk"
      ? page.getByRole("row").filter({ hasText: name })
      : page.getByRole("listitem").filter({ hasText: name })
  const find = async (name) => {
    if (paginate) {
      await page.getByRole("textbox", { name: "Search members" }).fill(name)
    }
  }
  const toolbar = page.getByRole("toolbar", { name: "Selected members" })

  if (role === "select") {
    await row("Priya Shah").getByRole("combobox", { name: "Role" }).click()
    await page.getByRole("option", { name: "Admin" }).click()
  } else if (role === "combobox") {
    await page.getByRole("combobox", { name: "Admins" }).fill("Priya")
    await page.getByRole("option", { name: "Priya Shah" }).click()
    // Escape here would clear the whole selection; close the list by clicking away.
    await page.getByRole("heading", { name: "Project settings" }).click()
  } else if (role === "bulk") {
    await page.getByRole("checkbox", { name: "Select Priya Shah" }).click()
    await toolbar.getByRole("button", { name: "Make admin" }).click()
  } else if (role === "detail") {
    await page.getByRole("button", { name: "Priya Shah", exact: true }).click()
    const dialog = page.getByRole("dialog", { name: "Priya Shah" })
    await dialog.getByRole("radiogroup", { name: "Role" }).getByRole("radio", { name: "Admin" }).click()
    await dialog.getByRole("button", { name: "Update member" }).click()
  } else {
    await find("Priya")
    await row("Priya Shah").getByRole("button", { name: "Actions for Priya Shah" }).click()
    if (role === "submenu") {
      await page.getByRole("menuitem", { name: "Change role" }).click()
      await page.getByRole("menuitemradio", { name: "Admin" }).click()
      // Escape closes the submenu, then the menu.
      while (await page.getByRole("menu").count()) {
        await page.keyboard.press("Escape")
        await page.waitForTimeout(100)
      }
    } else {
      await page.getByRole("menuitem", { name: "Make admin" }).click()
    }
  }

  await find("Tom")
  if (remove === "popover") {
    await row("Tom Becker").getByRole("button", { name: "Remove" }).click()
    await page.getByRole("dialog").getByRole("button", { name: "Remove" }).click()
  } else {
    if (remove === "button") {
      await row("Tom Becker").getByRole("button", { name: "Remove" }).click()
    } else if (remove === "bulk") {
      await page.getByRole("checkbox", { name: "Select Tom Becker" }).click()
      await toolbar.getByRole("button", { name: "Remove" }).click()
    } else if (remove === "detail") {
      await page.getByRole("button", { name: "Tom Becker", exact: true }).click()
      await page.getByRole("dialog", { name: "Tom Becker" }).getByRole("button", { name: "Remove from project" }).click()
    } else {
      await row("Tom Becker").getByRole("button", { name: "Actions for Tom Becker" }).click()
      await page.getByRole("menuitem", { name: "Remove" }).click()
    }
    const alert = page.getByRole("alertdialog", { name: "Remove Tom Becker?" })
    if (remove === "typed") {
      await alert.getByRole("textbox", { name: "To confirm, type “Tom Becker”" }).fill("Tom Becker")
    }
    await alert.getByRole("button", { name: confirm }).click()
    await alert.waitFor({ state: "detached" })
  }
  await find("")

  await open("Notifications")
  if (notification === "matrix") {
    await page.getByRole("checkbox", { name: "Deploy failures Email" }).click()
    await page.getByRole("checkbox", { name: "Weekly digest Email" }).click()
  } else {
    await page.getByRole("button", { name: "Email", exact: true }).click()
    if (notification === "toggle") {
      const group = page.getByRole("group", { name: "Email notifications" })
      await group.getByRole("button", { name: "Deploy failures" }).click()
      await group.getByRole("button", { name: "Weekly digest" }).click()
    } else if (notification === "select") {
      await page.getByRole("combobox", { name: "Email notifications" }).click()
      const list = page.getByRole("listbox")
      await list.getByRole("option", { name: "Deploy failures" }).click()
      await list.getByRole("option", { name: "Weekly digest" }).click()
      await page.keyboard.press("Escape")
      await list.waitFor({ state: "detached" })
    } else {
      await page.getByRole("switch", { name: "Deploy failures" }).click()
      await page.getByRole("switch", { name: "Weekly digest" }).click()
    }
  }
  await page.getByRole("button", { name: "Save settings" }).click()
}

const app = await startApp()
const browser = await chromium.launch()
try {
  for (const [screen, options] of [
    ...Object.entries(screens).flatMap(([name, options]) =>
      ["react-base-ui", "react-ui-sdk"].map((library) => [`${library}-${name}`, options])
    ),
    ...Object.entries(baseUiScreens).map(([name, options]) => [`react-base-ui-${name}`, options]),
  ]) {
    const name = screen
    const page = await browser.newPage({ viewport: { width: 480, height: 900 } })
    await page.goto(`${app.url}/?screen=${screen}`)
    await page.getByRole("heading", { name: "Project settings" }).waitFor()
    await doTask(page, options)
    const saved = await page.evaluate(() => window.__saved ?? [])
    assert.ok(isCorrect(saved), `${name}: ${JSON.stringify(saved)}`)
    console.log(`OK ${name}`)
    await page.close()
  }
} finally {
  await browser.close()
  await app.close()
}
process.exit(0)
