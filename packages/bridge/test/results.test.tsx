import { expect, test } from "vitest"
import { Select } from "@base-ui/react/select"
import { Dialog } from "@base-ui/react/dialog"
import { createAgent } from "../src"
import { get, html, mount } from "./fixtures/dom"

test("reports changes, gone and appeared for a removed row", async () => {
  const root = html('<ul><li>Alma <button>Remove</button></li><li>Ben <button>Keep</button></li></ul>')
  get(root, "button").onclick = () => {
    get(root, "li").remove()
    get(root, "li").prepend("Retained ")
    root.insertAdjacentHTML("beforeend", "<button>Undo</button>")
  }
  const result = await createAgent().act({ steps: [{ ref: "Alma", action: "press" }] })
  expect(result).toEqual({
    ok: true, steps: [{ step: 0, ref: "c1", result: 'Pressed "Remove".', gone: ["c1 Remove, Alma"],
      changes: [{ component: "button", label: "Keep", key: "row", value: "Retained Ben" }] }],
    appeared: [{ ref: "c3", component: "button", label: "Undo", actions: ["press"] }], values: {},
  })
})

test("paginates 60 native options and leaves a closed Base UI list closed", async () => {
  html(`<label>Countries<select>${Array.from({ length: 60 }, (_, i) => `<option value="${i}">Choice ${i}</option>`).join("")}</select></label>`)
  mount(<Select.Root><Select.Trigger aria-label="Visibility">Choose</Select.Trigger></Select.Root>)
  const agent = createAgent()
  expect(await agent.query({ within: "Countries" })).toMatchObject([{
    items: Array.from({ length: 50 }, (_, i) => ({ value: String(i), label: `Choice ${i}` })),
    more: 10,
  }])
  expect(await agent.query({ within: "Countries", from: 50 })).toMatchObject([{
    items: Array.from({ length: 10 }, (_, i) => ({ value: String(i + 50), label: `Choice ${i + 50}` })),
  }])
  expect(await agent.query({ within: "Visibility" })).toMatchObject([{
    open: false, items: [], note: "Its items show while it's open. act's setValue takes an item's label and opens c2 to find it.",
  }])
})

test("keeps an open dialog beyond the snapshot cap", () => {
  html(Array.from({ length: 105 }, (_, i) => `<button>Button ${i}</button>`).join(""))
  const agent = createAgent()
  expect(agent.snapshot()).toHaveLength(101)
  mount(<Dialog.Root defaultOpen modal={false}>
    <Dialog.Portal><Dialog.Popup><Dialog.Title>Details</Dialog.Title><Dialog.Close>Close</Dialog.Close></Dialog.Popup></Dialog.Portal>
  </Dialog.Root>)
  const listing = agent.snapshot()
  expect(listing).toHaveLength(101)
  expect(listing.slice(-2)).toMatchObject([{ component: "dialog", label: "Details", open: true }, { ref: "more", more: 6 }])
  get(document, "[role=dialog] button").click()
})

test("joins adjacent row text and omits the control's linked name", async () => {
  html('<ul><li><span>Jamie</span><span>Doe</span><span id="linked">Action</span><button aria-labelledby="linked">…</button></li></ul>')
  const agent = createAgent()
  expect(await agent.query({ text: "Jamie Doe" })).toMatchObject([{ label: "Action", row: "Jamie Doe" }])
})
