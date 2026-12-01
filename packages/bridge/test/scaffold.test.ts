import { expect, test } from "vitest"

test("runs in Chromium", () => {
  expect(document.createElement("button")).toBeInstanceOf(HTMLButtonElement)
})
