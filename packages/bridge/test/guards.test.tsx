import { Field } from "@base-ui/react/field"
import { Menu } from "@base-ui/react/menu"
import { Radio } from "@base-ui/react/radio"
import { RadioGroup } from "@base-ui/react/radio-group"
import { Select } from "@base-ui/react/select"
import { Switch } from "@base-ui/react/switch"
import { Tabs } from "@base-ui/react/tabs"
import { useState } from "react"
import { expect, test, vi } from "vitest"
import { createAgent } from "../src"
import { escape, until, visible } from "../src/dom"
import { benchmark } from "./fixtures/benchmark"
import { get, html, mount } from "./fixtures/dom"
import { Country, Modal } from "./fixtures/popups"

vi.mock("react-dom/client", { spy: true })

type Agent = ReturnType<typeof createAgent>
const run = (agent: Agent, ref: string, action: string, ...args: unknown[]) => agent.act({ steps: [{ ref, action, args }] })
const sized = { display: "inline-block", width: 18, height: 18, border: "1px solid" }
const confirmClosed = async (selector: string) => expect(await until(() => ![...document.querySelectorAll<HTMLElement>(selector)].some(visible))).toBe(true)

test.each(["disabled", "readonly"] as const)("refuses %s native controls with zero callbacks", async attr => {
  const cases = [
    { markup: "<label>Control 0 <input></label>", action: "setValue", arg: "new", error: "input c1 takes no setValue now. It takes: nothing." },
    { markup: "<label>Control 1 <textarea></textarea></label>", action: "setValue", arg: "new", error: "textarea c2 takes no setValue now. It takes: nothing." },
    { markup: "<label>Control 2 <select><option>Old</option><option>New</option></select></label>", action: "setValue", arg: "New", error: "select c3 takes no setValue now. It takes: nothing." },
    { markup: '<label>Control 3 <input type="checkbox"></label>', action: "setChecked", arg: true, error: "checkbox c4 takes no setChecked now. It takes: nothing." },
    { markup: '<fieldset><legend>Control 4</legend><label>New <input type="radio" name="guard" value="new"></label></fieldset>',
      action: "setValue", arg: "new", error: '"New" in Control 4 (c5) is disabled now.' },
  ]
  const root = html(cases.map(({ markup }) => markup).join(""))
  const callbacks = vi.fn()
  for (const control of root.querySelectorAll("input,textarea,select")) {
    control.setAttribute(attr, "")
    control.addEventListener("change", callbacks)
    control.addEventListener("input", callbacks)
    control.addEventListener("click", callbacks)
  }
  const agent = createAgent()
  for (const [i, { action, arg, error }] of cases.entries()) {
    expect(await run(agent, `Control ${i}`, action, arg)).toMatchObject({ ok: false, error: { message: error } })
  }
  expect(callbacks).not.toHaveBeenCalled()
})

test.each(["disabled", "data-readonly"] as const)("refuses %s switch, Select and tab with zero callbacks", async attr => {
  const changed = vi.fn()
  const root = mount(<>
    <Switch.Root aria-label="Toggle" style={sized} onCheckedChange={changed} />
    {Country({ defaultValue: "us", onOpenChange: changed, onValueChange: changed })}
    <Tabs.Root defaultValue="one" onValueChange={changed}>
      <Tabs.List aria-label="Sections"><Tabs.Tab value="one">One</Tabs.Tab><Tabs.Tab value="two">Two</Tabs.Tab></Tabs.List>
      <Tabs.Panel value="one">First</Tabs.Panel><Tabs.Panel value="two">Second</Tabs.Panel>
    </Tabs.Root>
  </>)
  const switchRoot = get(root, "[role=switch]")
  switchRoot.setAttribute(attr === "disabled" ? "data-disabled" : attr, "")
  get(root, "[role=combobox]").setAttribute(attr, "")
  get(root, '[role=tab]:last-child').setAttribute(attr, "")
  const agent = createAgent()
  expect(await run(agent, "Toggle", "setChecked", true)).toMatchObject({
    ok: false, error: { message: "switch c1 takes no setChecked now. It takes: nothing." },
  })
  expect(await run(agent, "Country", "setValue", "Germany")).toMatchObject({
    ok: false, error: { message: "select c2 takes no setValue now. It takes: nothing." },
  })
  expect(await run(agent, "Sections", "setValue", "Two")).toMatchObject({
    ok: false, error: { message: '"Two" in Sections (c3) is disabled now.' },
  })
  expect(changed).not.toHaveBeenCalled()
})

test("omits a display-none button and refuses a listed zero-size button", async () => {
  const root = html('<button style="display:none">Hidden</button><button style="width:0;height:0;padding:0;border:0">Empty</button>')
  const click = vi.fn()
  for (const button of root.querySelectorAll("button")) button.onclick = click
  const agent = createAgent()
  expect(await run(agent, "Hidden", "press")).toMatchObject({
    ok: false, error: { message: 'No component "Hidden" on the page. Its labels: Empty.' },
  })
  expect(await run(agent, "Empty", "press")).toMatchObject({ ok: false, error: { message: "c1 isn't available to agents now." } })
  expect(click).not.toHaveBeenCalled()
})

test("reaches an exposed corner when a sticky header covers the centre", async () => {
  const root = html(`
    <div style="position:sticky;top:18px;margin-top:0;height:7px;z-index:2;background:#fff;"></div>
    <button style="position:fixed;top:4px;left:40px;width:120px;height:36px">Run</button>`)
  const button = get(root, "button")
  const header = get(root, "div")
  const bar = header.getBoundingClientRect()
  button.style.top = `${bar.top + bar.height / 2 - 18}px`
  const box = button.getBoundingClientRect()
  expect(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)).toBe(header)
  const click = vi.fn()
  button.onclick = click
  expect((await run(createAgent(), "Run", "press")).ok).toBe(true)
  expect(click).toHaveBeenCalledTimes(1)
})

test.each(["wrapped", "external", "link"] as const)("only hits an unstyled switch through its own label (%s)", async mode => {
  const changed = vi.fn()
  const root = mount(mode === "wrapped" ? <label>Live <Switch.Root onCheckedChange={changed} /></label>
    : mode === "external" ? <><Switch.Root id="external-switch" onCheckedChange={changed} /><label htmlFor="external-switch">Live</label></>
      : <label style={{ position: "relative" }}><a href="#unrelated">Live</a><Switch.Root onCheckedChange={changed} /></label>)
  expect(get(root, "[role=switch]").getBoundingClientRect().width).toBe(0)
  const result = await run(createAgent(), "Live", "setChecked", true)
  expect(result.ok).toBe(mode !== "link")
  expect(changed).toHaveBeenCalledTimes(mode === "link" ? 0 : 1)
})

test("refuses Save under Select, Menu and Dialog even in an aria-live region", async () => {
  const save = vi.fn()
  const root = mount(<>
    <div aria-live="polite"><button onClick={save}>Save</button></div>
    {Country({ defaultValue: "us" })}
    <Menu.Root><Menu.Trigger>Menu</Menu.Trigger><Menu.Portal><Menu.Positioner>
      <Menu.Popup><Menu.Item style={{ padding: 5 }}>Item</Menu.Item></Menu.Popup>
    </Menu.Positioner></Menu.Portal></Menu.Root>
    <Modal />
  </>)
  const agent = createAgent()
  agent.snapshot()
  for (const [trigger, popup] of [["[aria-haspopup=listbox]", "[role=listbox]"], ["[aria-haspopup=menu]", "[role=menu]"], ["[aria-haspopup=dialog]", "[role=dialog]"]]) {
    get(root, trigger).click()
    expect(await until(() => !!document.querySelector(popup))).toBe(true)
    expect((await run(agent, "Save", "press")).ok).toBe(false)
    escape(get(document, popup))
    await confirmClosed(popup)
  }
  expect(save).not.toHaveBeenCalled()
  expect((await run(agent, "Save", "press")).ok).toBe(true)
  expect(save).toHaveBeenCalledTimes(1)
})

test("refuses the dialog trigger under its own modal and closes from inside", async () => {
  const changed = vi.fn()
  const close = vi.fn()
  const root = mount(<div aria-live="polite"><Modal onClose={close} /></div>)
  const trigger = get(root, "[aria-haspopup=dialog]")
  trigger.addEventListener("click", changed)
  const agent = createAgent()
  agent.snapshot()
  trigger.click()
  expect(await until(() => !!document.querySelector("[role=dialog]"))).toBe(true)
  changed.mockClear()
  expect((await run(agent, "Details", "press", "Open Details")).ok).toBe(false)
  expect(changed).not.toHaveBeenCalled()
  expect((await run(agent, "Details", "press", "Close")).ok).toBe(true)
  expect(close).toHaveBeenCalledTimes(1)
  await confirmClosed("[role=dialog]")
})

test("keeps a nested Select separate and refuses dialog buttons while it is open", async () => {
  const close = vi.fn()
  const root = mount(<Modal onClose={close}>{Country({ defaultValue: "us" })}</Modal>)
  const agent = createAgent()
  get(root, "[aria-haspopup=dialog]").click()
  expect(await until(() => !!document.querySelector("[role=dialog] [role=combobox]"))).toBe(true)
  expect(agent.snapshot()).toContainEqual(expect.objectContaining({ component: "select", label: "Country" }))
  expect(agent.snapshot().find(entry => entry.component === "dialog")?.buttons).toEqual(["Close"])
  get(document, "[role=combobox]").click()
  expect(await until(() => !!document.querySelector("[role=listbox]"))).toBe(true)
  expect((await run(agent, "Details", "press", "Close")).ok).toBe(false)
  expect(close).not.toHaveBeenCalled()
  escape(get(document, "[role=listbox]"))
  await confirmClosed("[role=listbox]")
  await expect(run(agent, "Details", "press", "Close")).resolves.toMatchObject({ ok: true })
})

test("closes only the front of two sibling dialogs", async () => {
  const rear = vi.fn()
  const front = vi.fn()
  const agent = createAgent()
  mount(<Modal title="Rear" trigger={false} onClose={rear} />)
  agent.snapshot()
  mount(<Modal title="Front" trigger={false} front onClose={front} />)
  expect((await run(agent, "Rear", "press", "Close")).ok).toBe(false)
  expect(rear).not.toHaveBeenCalled()
  expect((await run(agent, "Front", "press", "Close")).ok).toBe(true)
  expect(front).toHaveBeenCalledTimes(1)
  expect((await run(agent, "Rear", "press", "Close")).ok).toBe(true)
  await confirmClosed("[role=dialog]")
})

test("keeps app aria-hidden content omitted before and during a modal", async () => {
  html('<div aria-hidden="true"><label>Excluded<input value="CANARY"></label></div>')
  const agent = createAgent()
  expect(agent.snapshot()).toEqual([])
  mount(<Modal trigger={false} />)
  for (const bridge of [agent, createAgent()]) expect(JSON.stringify(bridge.snapshot())).not.toMatch(/Excluded|CANARY/)
  get(document, "[role=dialog] button").click()
  await confirmClosed("[role=dialog]")
})

test("inherits hidden Menu ownership through the list sibling and nested Dialog ownership", async () => {
  const root = mount(<>
    <Menu.Root>
      <div data-agent-hidden><Menu.Trigger>Open menu</Menu.Trigger></div>
      <Menu.Portal><Menu.Positioner><Menu.Popup>
        <input aria-label="Menu search" defaultValue="CANARY" />
        <Menu.List><Menu.Item>Action</Menu.Item></Menu.List>
      </Menu.Popup></Menu.Positioner></Menu.Portal>
    </Menu.Root>
    <Modal triggerHidden>
      {Country({ defaultValue: "us" })}
      <input aria-label="Dialog search" defaultValue="CANARY" />
    </Modal>
  </>)
  const agent = createAgent()
  get(root, "[aria-haspopup=menu]").click()
  expect(await until(() => !!document.querySelector("[role=menu]"))).toBe(true)
  expect(JSON.stringify(agent.snapshot())).not.toMatch(/CANARY|Menu search/)
  expect(JSON.stringify(await agent.query({ closed: true }))).not.toMatch(/CANARY|Menu search/)
  expect((await run(agent, "Menu search", "setValue", "changed")).ok).toBe(false)
  expect((get(document, '[aria-label="Menu search"]') as HTMLInputElement).value).toBe("CANARY")
  escape(get(document, "[role=menu]"))
  await confirmClosed("[role=menu]")
  get(root, "[aria-haspopup=dialog]").click()
  expect(await until(() => !!document.querySelector("[role=dialog]"))).toBe(true)
  get(document, "[role=combobox]").click()
  expect(await until(() => !!document.querySelector("[role=listbox]"))).toBe(true)
  expect(JSON.stringify(agent.snapshot())).not.toMatch(/CANARY|Dialog search|Country/)
  expect((await run(agent, "Country", "setValue", "Germany")).ok).toBe(false)
  escape(get(document, "[role=listbox]"))
  await confirmClosed("[role=listbox]")
  get(document, "[role=dialog] button:last-child").click()
  await confirmClosed("[role=dialog]")
})

test("does not scroll a background row to reach it under a row menu", async () => {
  const root = await benchmark()
  get(root, "[role=tab]:nth-child(2)").click()
  expect(await until(() => !!root.querySelector('[aria-label="Actions for Priya Shah"]'))).toBe(true)
  const agent = createAgent()
  const trigger = get(root, '[aria-label="Actions for Priya Shah"]')
  const background = get(root, '[aria-label="Actions for Tom Becker"]')
  const onClick = vi.fn()
  background.onclick = onClick
  trigger.scrollIntoView({ block: "center" })
  Object.assign(background.style, {
    position: "fixed", left: "20px", top: `${trigger.getBoundingClientRect().top}px`,
  })
  agent.snapshot()
  trigger.click()
  expect(await until(() => !!document.querySelector("[role=menu]"))).toBe(true)
  const scrollY = window.scrollY
  expect((await run(agent, "Tom Becker", "press", "Remove")).ok).toBe(false)
  expect(window.scrollY).toBe(scrollY)
  expect(onClick).not.toHaveBeenCalled()
  escape(get(document, "[role=menu]"))
  await confirmClosed("[role=menu]")
})

test("removes canaries from names, rows, descriptions, dialog text and all tool results", async () => {
  const canary = "CANARY-VALUE-FOR-PRIVATE-CONTROLS"
  const privateLabel = "CANARY-PRIVATE-ITEM-LABEL"
  const root = html(`
    <ul><li><label>Public <span data-agent-secret>${canary}</span><input></label>
      <span data-agent-secret>${canary}</span>
      <button>Row</button><input type="password" aria-label="Password" value="${canary}" aria-describedby="secret-error">
      <span id="secret-error">${canary}</span>
    </li></ul>
    <input autocomplete="billing cc-number" aria-label="Card" value="${canary}">
    <input autocomplete="current-password" aria-label="Login" value="${canary}">
    <span id="secret-label" data-agent-secret>${canary}</span><input aria-labelledby="secret-label" title="Fallback">
    <input aria-label="Became secret"><input aria-label="Became hidden" value="hide this">
    <button>Mark</button>`)
  const password = get(root, '[aria-label=Password]')
  const selectChanged = vi.fn()
  const radioChanged = vi.fn((_: string, details: RadioGroup.ChangeEventDetails) => details.cancel())
  mount(<>
    <select aria-label="Expiration month" autoComplete="cc-exp-month" value="04" onChange={selectChanged}>
      <option value="04">{privateLabel}</option><option value="05">May</option>
      <option value="06" disabled>Disabled {privateLabel}</option>
      <option value="07">Duplicate {privateLabel}</option><option value="07">Other duplicate {privateLabel}</option>
    </select>
    <RadioGroup aria-label="Private choice" data-agent-secret value={canary} onValueChange={radioChanged}>
      <Radio.Root aria-label={privateLabel} value={canary} style={sized} />
      <Radio.Root aria-label="Other choice" value="other" style={sized} />
    </RadioGroup>
  </>)
  const agent = createAgent()
  expect(JSON.stringify(agent.snapshot())).not.toContain(canary)
  expect(JSON.stringify(await agent.query({ closed: true }))).not.toContain(canary)
  expect((await run(agent, "Password", "expect", "guess")).error?.message).toContain("is private")
  get(root, "button:last-child").onclick = () => {
    get(root, '[aria-label="Became secret"]').setAttribute("data-agent-secret", "")
    get(root, '[aria-label="Became hidden"]').setAttribute("data-agent-hidden", "")
  }
  const result = await agent.act({ steps: [{ ref: "Became secret", action: "setValue", args: [canary] }, { ref: "Mark", action: "press" }] })
  expect(result.ok).toBe(true)
  expect(JSON.stringify(result)).not.toMatch(/CANARY-VALUE|Became hidden|hide this/)
  expect(password.getAttribute("value")).toBe(canary)
  for (const [component, next] of [["Expiration month", "05"], ["Private choice", "other"]]) {
    const missing = await run(agent, component, "setValue", "missing")
    const vetoed = await run(agent, component, "setValue", next)
    expect(missing.error?.message).toContain("No matching item")
    expect(vetoed.error?.message).toContain("didn't take")
    const outputs = [agent.snapshot(), await agent.query({ within: component }), missing, vetoed]
    expect(JSON.stringify(outputs)).not.toMatch(/CANARY-PRIVATE-ITEM-LABEL|CANARY-VALUE-FOR-PRIVATE-CONTROLS|04/)
  }
  expect(selectChanged).toHaveBeenCalledTimes(1)
  expect(radioChanged).toHaveBeenCalledTimes(1)
  for (const [value, error] of [["06", "disabled"], ["07", "names 2 items"]]) {
    const rejected = await run(agent, "Expiration month", "setValue", value)
    expect(rejected.error?.message).toContain(error)
    expect(JSON.stringify(rejected)).not.toMatch(new RegExp(`${privateLabel}|${value}`))
  }
  mount(<Modal trigger={false}>
    <input type="password" aria-label="Passphrase" aria-errormessage="dialog-error" defaultValue={canary} />
    <p id="dialog-error">{canary}</p><p>Public instructions</p>
  </Modal>)
  expect(JSON.stringify(agent.snapshot())).not.toContain(canary)
  expect(agent.snapshot().find(entry => entry.component === "dialog")?.text).toContain("Public instructions Close")
  expect((await run(agent, "Details", "press", "Close")).ok).toBe(true)
})

test("does not use a secret Select display as its component label", async () => {
  const canary = "CANARY-SHOWN-OPTION"
  const root = mount(<Select.Root items={[{ value: "private", label: canary }]} defaultValue="private">
    <Select.Trigger data-agent-secret><Select.Value /></Select.Trigger>
  </Select.Root>)
  const agent = createAgent()
  const [entry] = agent.snapshot()
  expect(entry).toMatchObject({ component: "select", value: "[redacted]" })
  expect(entry.label).toBeUndefined()
  get(root, "[role=combobox]").removeAttribute("data-agent-secret")
  const outputs = [entry, await agent.query({ kind: "select" }), await run(agent, entry.ref, "expect", "guess")]
  expect(JSON.stringify(outputs)).not.toContain(canary)
})

test("omits an exiting Field.Error from a synchronous snapshot", async () => {
  const canary = "CANARY-ERROR-DURING-EXIT"
  function Example() {
    const [invalid, setInvalid] = useState(true)
    return <><style>{'.exit { opacity:1; transition:opacity .3s }.exit[data-ending-style] { opacity:0 }'}</style>
      <Field.Root invalid={invalid}>
        <Field.Label>Name</Field.Label><Field.Control />
        <Field.Error className="exit" match={invalid}>{canary}</Field.Error>
      </Field.Root><button onClick={() => setInvalid(false)}>Resolve</button>
    </>
  }
  const root = mount(<Example />)
  const agent = createAgent()
  expect(await until(() => JSON.stringify(agent.snapshot()).includes(canary))).toBe(true)
  get(root, "button").click()
  expect(await until(() => !!root.querySelector(".exit[data-ending-style]"))).toBe(true)
  expect(JSON.stringify(agent.snapshot())).not.toContain(canary)
})

test("a disabled menu item has zero callbacks and its speculative menu closes", async () => {
  const remove = vi.fn()
  mount(<Menu.Root><Menu.Trigger>Actions</Menu.Trigger><Menu.Portal><Menu.Positioner>
    <Menu.Popup><Menu.Item disabled onClick={remove} style={{ padding: 8 }}>Remove</Menu.Item></Menu.Popup>
  </Menu.Positioner></Menu.Portal></Menu.Root>)
  expect((await run(createAgent(), "Actions", "press", "Remove")).error?.message).toMatch(/"Remove" in c1 is disabled now/)
  expect(remove).not.toHaveBeenCalled()
  await confirmClosed("[role=menu]")
})

test("refuses ambiguous portal ownership", () => {
  html(`
    <button aria-haspopup="dialog" aria-controls="shared-dialog">First</button>
    <button aria-haspopup="dialog" aria-controls="shared-dialog">Second</button>
    <div data-base-ui-portal><div role="dialog" id="shared-dialog"><input aria-label="Private" value="CANARY"></div></div>`)
  expect(JSON.stringify(createAgent().snapshot())).not.toMatch(/Private|CANARY/)
})

test("omits a hidden nested Select and its items from a closed query", async () => {
  const opened = vi.fn()
  const root = mount(<Modal trigger={false}><div data-agent-hidden>
    {Country({ defaultOpen: true, onOpenChange: opened }, { label: "Ignored" })}
  </div></Modal>)
  expect(await until(() => !!document.querySelector('[role=option]'))).toBe(true)
  expect(get(document, '[role=option]').textContent).toBe("United States")
  const agent = createAgent()
  expect(JSON.stringify(await agent.query({ closed: true }))).not.toMatch(/Ignored|United States|Germany/)
  expect(opened).not.toHaveBeenCalled()
  escape(get(document, "[role=listbox]"))
  await confirmClosed("[role=listbox]")
  expect((await run(agent, "Details", "press", "Close")).ok).toBe(true)
  expect(root.querySelector("[role=combobox]")).toBeNull()
})

test("redacts a private check state and a privately labelled native option", async () => {
  html('<label>Private toggle <input type="checkbox" checked data-agent-secret></label><label>List<select><option data-agent-secret>CANARY</option><option>Public</option></select></label>')
  const agent = createAgent()
  expect(agent.snapshot()).toMatchObject([
    { component: "checkbox", checked: "[redacted]" },
    { component: "select", value: "[redacted]", items: [{ label: "Public" }] },
  ])
  expect(JSON.stringify(await agent.query({ within: "List" }))).not.toContain("CANARY")
})
