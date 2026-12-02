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
  // Held out: written before the second version of aria-batch, which was
  // developed without them.
  "disclosure-checkbox": { sections: "disclosure", notification: "checkbox" },
  "more-submenu": { remove: "submenu", confirm: "Delete" },
  "visibility-combobox": { visibility: "combobox" },
  "edit-dialog": { role: "dialog" },
  "held-out-mix": { role: "dialog", remove: "submenu", confirm: "Delete", sections: "disclosure", notification: "checkbox", visibility: "combobox" },
}

const heldOut = ["disclosure-checkbox", "more-submenu", "visibility-combobox", "edit-dialog", "held-out-mix"]

async function doTask(page, { role = "menu", remove = "dialog", confirm = "Remove", notification = "switch", paginate = false, visibility = "select" }) {
  await page.getByRole("textbox", { name: "Project name" }).fill("Atlas")
  if (visibility === "combobox") {
    await page.getByRole("combobox", { name: "Visibility" }).fill("Inter")
    await page.getByRole("option", { name: "Internal" }).click()
    await page.getByRole("heading", { name: "Project settings" }).click()
  } else {
    await page.getByRole("combobox", { name: "Visibility" }).click()
    await page.getByRole("option", { name: "Internal" }).click()
  }
  await page.getByRole("tab", { name: "Members" }).click()
  const row = (name) => page.getByRole("listitem").filter({ hasText: name })
  const find = async (name) => {
    if (paginate) {
      await page.getByRole("textbox", { name: "Search members" }).fill(name)
    }
  }

  if (role === "dialog") {
    await row("Priya Shah").getByRole("button", { name: "Edit Priya Shah" }).click()
    await page.getByRole("dialog").getByRole("combobox", { name: "Role" }).click()
    await page.getByRole("option", { name: "Admin" }).click()
    await page.getByRole("dialog").getByRole("button", { name: "Done" }).click()
  } else if (role === "select") {
    await row("Priya Shah").getByRole("combobox", { name: "Role" }).click()
    await page.getByRole("option", { name: "Admin" }).click()
  } else if (role === "combobox") {
    await page.getByRole("combobox", { name: "Admins" }).fill("Priya")
    await page.getByRole("option", { name: "Priya Shah" }).click()
    // Escape here would clear the whole selection; close the list by clicking away.
    await page.getByRole("heading", { name: "Project settings" }).click()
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
    } else if (remove === "submenu") {
      await row("Tom Becker").getByRole("button", { name: "Actions for Tom Becker" }).click()
      await page.getByRole("menuitem", { name: "More" }).click()
      await page.getByRole("menuitem", { name: "Remove member…" }).click()
    } else {
      await row("Tom Becker").getByRole("button", { name: "Actions for Tom Becker" }).click()
      await page.getByRole("menuitem", { name: "Remove" }).click()
    }
    await page.getByRole("alertdialog").getByRole("button", { name: confirm }).click()
  }
  await find("")

  await page.getByRole("tab", { name: "Notifications" }).click()
  await page.getByRole("button", { name: "Email", exact: true }).click()
  if (notification === "checkbox") {
    await page.getByRole("checkbox", { name: "Deploy failures" }).click()
    await page.getByRole("checkbox", { name: "Weekly digest" }).click()
  } else if (notification === "toggle") {
    const group = page.getByRole("group", { name: "Email notifications" })
    await group.getByRole("button", { name: "Deploy failures" }).click()
    await group.getByRole("button", { name: "Weekly digest" }).click()
  } else {
    await page.getByRole("switch", { name: "Deploy failures" }).click()
    await page.getByRole("switch", { name: "Weekly digest" }).click()
  }
  await page.getByRole("button", { name: "Save settings" }).click()
}

const app = await startApp()
const browser = await chromium.launch()
try {
  for (const [screen, options] of Object.entries(screens).flatMap(([name, options]) =>
    (heldOut.includes(name) ? ["react-base-ui"] : ["react-base-ui", "react-ui-sdk"]).map((library) => [
      `${library}-${name}`,
      options,
    ])
  )) {
    const name = screen
    const page = await browser.newPage({ viewport: { width: 480, height: 900 } })
    await page.goto(`${app.url}/?screen=${screen}`)
    await page.getByRole("textbox", { name: "Project name" }).waitFor()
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
