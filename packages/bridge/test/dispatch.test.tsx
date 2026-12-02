import { Button } from "@base-ui/react/button"
import { Menu } from "@base-ui/react/menu"
import { Select } from "@base-ui/react/select"
import { Switch } from "@base-ui/react/switch"
import { expect, test, vi } from "vitest"
import { createAgent } from "../src"
import { escape, until, visible } from "../src/dom"
import { get, html, mount } from "./fixtures/dom"
import { Modal, CountryOptions, countries } from "./fixtures/popups"

type Agent = ReturnType<typeof createAgent>
const press = (agent: Agent, ref = "Run") => agent.act({ steps: [{ ref, action: "press" }] })
const sized = { display: "inline-block", width: 20, height: 20 }

test.each(["native", "Base UI"] as const)("%s controls refuse unavailable surfaces and use exposed corners", async kind => {
  const clicked = vi.fn()
  const root = mount(kind === "native" ? <button onClick={clicked}>Run</button> : <Button onClick={clicked}>Run</Button>)
  const button = get(root, "button")
  Object.assign(button.style, { position: "fixed", left: "40px", top: "60px", width: "100px", height: "40px" })
  const coverRoot = html('<div style="position:fixed;left:40px;top:60px;width:100px;height:40px;z-index:5;background:white"></div>')
  const cover = get(coverRoot, "div")
  const agent = createAgent()
  expect((await press(agent)).ok).toBe(false)
  expect(clicked).not.toHaveBeenCalled()
  Object.assign(cover.style, { top: "76px", height: "8px" })
  expect(document.elementFromPoint(90, 80)).toBe(cover)
  expect(document.elementFromPoint(60, 68)).toBe(button)
  expect((await press(agent)).ok).toBe(true)
  expect(clicked).toHaveBeenCalledTimes(1)
  cover.remove()
  for (const style of [{ visibility: "hidden" }, { visibility: "visible", width: "0", height: "0", padding: "0", border: "0" }]) {
    Object.assign(button.style, style)
    expect((await press(agent)).ok).toBe(false)
    expect(clicked).toHaveBeenCalledTimes(1)
  }
})

test.each(["native", "Base UI"] as const)("%s controls scroll into view only when the surface needs it", async kind => {
  const clicked = vi.fn()
  const root = mount(<div style={{ overflow: "auto", height: 120, width: 240 }}>
    <div style={{ height: 1400 }} />
    {kind === "native" ? <button onClick={clicked}>Run</button> : <Button onClick={clicked}>Run</Button>}
    <div style={{ height: 100 }} />
  </div>)
  const scroller = get(root, "div")
  const button = get(root, "button")
  const scroll = vi.spyOn(button, "scrollIntoView")
  expect(button.getBoundingClientRect().top).toBeGreaterThan(scroller.getBoundingClientRect().bottom)
  const agent = createAgent()
  expect((await press(agent)).ok).toBe(true)
  expect(scroller.scrollTop).toBeGreaterThan(0)
  expect(scroll).toHaveBeenCalledExactlyOnceWith({ block: "center", inline: "center", behavior: "instant" })
  expect((await press(agent)).ok).toBe(true)
  expect(scroll).toHaveBeenCalledTimes(1)
  expect(clicked).toHaveBeenCalledTimes(2)
})

test.each(["aria-disabled", "data-disabled", "aria-readonly", "data-readonly", "inert"])(
  "refuses %s native and Base UI switches with zero callbacks", async attribute => {
    const changed = vi.fn()
    const root = mount(<>
      <input type="checkbox" role="switch" aria-label="Native" onChange={changed} />
      <Switch.Root aria-label="Base" onCheckedChange={changed} style={sized} />
    </>)
    const clicks = vi.fn()
    for (const control of root.querySelectorAll("[role=switch]")) {
      control.setAttribute(attribute, attribute.startsWith("aria") ? "true" : "")
      control.addEventListener("click", clicks)
    }
    const agent = createAgent()
    for (const ref of ["Native", "Base"]) {
      expect((await agent.act({ steps: [{ ref, action: "setChecked", args: [true] }] })).ok).toBe(false)
    }
    expect(changed).not.toHaveBeenCalled()
    expect(clicks).not.toHaveBeenCalled()
  },
)

test("refuses a switch when only its companion input becomes read-only", async () => {
  const changed = vi.fn()
  const root = mount(<Switch.Root aria-label="Live" onCheckedChange={changed} style={sized} />)
  const switchRoot = get(root, "[role=switch]")
  const companion = get(root, "input[type=checkbox]")
  const clicks = vi.fn()
  switchRoot.addEventListener("click", clicks)
  const agent = createAgent({ allow() {
    companion.setAttribute("data-readonly", "")
    return true
  } })
  expect((await agent.act({ steps: [{ ref: "Live", action: "setChecked", args: [true] }] })).ok).toBe(false)
  expect(changed).not.toHaveBeenCalled()
  expect(clicks).not.toHaveBeenCalled()
})

test.each(["disconnected", "hidden", "CSS-hidden", "marked disabled"] as const)(
  "does not dispatch on a target that becomes %s before the final guard", async transition => {
    const root = html("<button>Run</button>")
    const button = get(root, "button")
    const clicked = vi.fn()
    button.onclick = clicked
    const agent = createAgent({ allow() {
      if (transition === "disconnected") button.remove()
      if (transition === "hidden") button.setAttribute("data-agent-hidden", "")
      if (transition === "CSS-hidden") button.style.display = "none"
      if (transition === "marked disabled") button.setAttribute("aria-disabled", "true")
      return true
    } })
    expect((await press(agent)).ok).toBe(false)
    expect(clicked).not.toHaveBeenCalled()
  },
)

test("inverts the current accordion state when it changes before dispatch", async () => {
  const root = html('<div><div data-index="0"><button data-index="0" aria-expanded="false" aria-controls="panel">Notes</button></div></div><div id="panel" role="region" hidden>Content</div>')
  const button = get(root, "button")
  const panel = get(root, "#panel")
  const click = vi.fn(() => {
    button.setAttribute("aria-expanded", "false")
    panel.hidden = true
  })
  button.onclick = click
  const agent = createAgent({ allow() {
    button.setAttribute("aria-expanded", "true")
    panel.hidden = false
    return true
  } })
  expect((await agent.act({ steps: [{ ref: "accordion", action: "toggle", args: ["Notes"] }] })).ok).toBe(true)
  expect(click).toHaveBeenCalledTimes(1)
  expect(panel.hidden).toBe(true)
  expect(button.getAttribute("aria-expanded")).toBe("false")
})

test("rechecks a covered control when the previous step removes the obstruction", async () => {
  const root = html(`
    <button>Start</button>
    <button style="position:fixed;left:100px;top:90px;width:100px;height:30px">Run</button>
    <div style="position:fixed;left:100px;top:90px;width:100px;height:30px;z-index:5;background:white"></div>`)
  const cover = get(root, "div")
  const buttons = root.querySelectorAll("button")
  const clicked = vi.fn()
  buttons[1].onclick = clicked
  let hitTests = 0
  buttons[0].onclick = () => {
    const find = document.elementFromPoint.bind(document)
    const points = vi.spyOn(document, "elementFromPoint").mockImplementation((x, y) => {
      const hit = find(x, y)
      if (hit === cover && ++hitTests === 1) requestAnimationFrame(() => cover.remove())
      return hit
    })
    buttons[1].addEventListener("click", () => points.mockRestore(), { once: true })
  }
  try {
    expect((await createAgent().act({ steps: [{ ref: "Start", action: "press" }, { ref: "Run", action: "press" }] })).ok).toBe(true)
    expect(hitTests).toBeGreaterThan(0)
    expect(clicked).toHaveBeenCalledTimes(1)
  } finally {
    vi.restoreAllMocks()
  }
})

test("does not scroll a native field or a Base UI switch behind a modal", async () => {
  const changed = vi.fn()
  const root = mount(<>
    <div aria-live="polite">
      <input aria-label="Field" onChange={changed} />
      <Switch.Root aria-label="Live" onCheckedChange={changed} style={sized} />
    </div>
    <Modal />
  </>)
  const scrolls = [get(root, '[aria-label="Field"]'), get(root, "[role=switch]")].map(el => vi.spyOn(el, "scrollIntoView"))
  const agent = createAgent()
  agent.snapshot()
  get(root, "[aria-haspopup=dialog]").click()
  expect(await until(() => !!document.querySelector("[role=dialog]"))).toBe(true)
  try {
    for (const step of [{ ref: "Field", action: "setValue", args: ["Changed"] }, { ref: "Live", action: "setChecked", args: [true] }]) {
      expect((await agent.act({ steps: [step] })).ok).toBe(false)
    }
    expect(changed).not.toHaveBeenCalled()
    for (const scroll of scrolls) expect(scroll).not.toHaveBeenCalled()
  } finally {
    escape(get(document, "[role=dialog]"))
    expect(await until(() => !document.querySelector("[role=dialog]"))).toBe(true)
  }
})

test("waits for a positioned menu to become opaque before pressing its item", async () => {
  const clicked = vi.fn(() => getComputedStyle(get(document, "[role=menu]")).opacity)
  const ready = vi.fn()
  mount(<>
    <style>{'.delayed-menu:not([data-ready]) { opacity: 0 }'}</style>
    <Menu.Root><Menu.Trigger>Actions</Menu.Trigger><Menu.Portal><Menu.Positioner>
      <Menu.Popup className="delayed-menu" ref={element => {
        if (!element) return
        let frames = 0
        const show = () => {
          if (!element.isConnected) return
          if (++frames < 12) requestAnimationFrame(show)
          else {
            ready()
            element.setAttribute("data-ready", "")
          }
        }
        requestAnimationFrame(show)
      }}><Menu.Item onClick={clicked}>Run</Menu.Item></Menu.Popup>
    </Menu.Positioner></Menu.Portal></Menu.Root>
  </>)
  const result = await createAgent().act({ steps: [{ ref: "Actions", action: "press", args: ["Run"] }] })
  expect(result.ok).toBe(true)
  expect(clicked.mock.results.map(call => call.value)).toEqual(["1"])
  expect(ready).toHaveBeenCalledTimes(1)
  expect(document.querySelector("[role=menu]")).toBeNull()
})

test("scrolls an option into view inside its own Select popup", async () => {
  const changed = vi.fn()
  mount(<Select.Root items={countries} defaultValue="us" onValueChange={changed}>
    <style>{'[role=listbox] [role=option] {height:28px} [role=listbox] {max-height:30px;overflow:auto}'}</style>
    <Select.Trigger aria-label="Country"><Select.Value /></Select.Trigger><CountryOptions />
  </Select.Root>)
  const scroll = vi.spyOn(HTMLElement.prototype, "scrollIntoView")
  try {
    expect((await createAgent().act({ steps: [{ ref: "Country", action: "setValue", args: ["Germany"] }] })).ok).toBe(true)
    expect(changed).toHaveBeenCalledExactlyOnceWith("de", expect.any(Object))
    expect(scroll.mock.contexts.some(el => el instanceof HTMLElement && el.getAttribute("role") === "option")).toBe(true)
    expect([...document.querySelectorAll<HTMLElement>("[role=listbox]")].some(visible)).toBe(false)
  } finally {
    scroll.mockRestore()
  }
})

test.each(["children", "attributes", "starting style", "ending style", "closed popup"] as const)(
  "settles a state-free press after ongoing %s finish", async cause => {
    const root = html('<button>Run</button><div></div>')
    const status = get(root, "div")
    let frame = 0
    get(root, "button").onclick = () => {
      if (cause === "starting style") status.setAttribute("data-starting-style", "")
      if (cause === "ending style") status.setAttribute("data-ending-style", "")
      if (cause === "closed popup") {
        status.setAttribute("role", "listbox")
        status.setAttribute("data-closed", "")
      }
      const update = () => {
        if (!status.isConnected) return
        if (++frame === 14) {
          status.remove()
          root.insertAdjacentHTML("beforeend", '<input aria-label="Ready" value="Yes">')
          return
        }
        if (cause === "children") status.append(document.createElement("span"))
        if (cause === "attributes") status.setAttribute("data-frame", String(frame))
        requestAnimationFrame(update)
      }
      requestAnimationFrame(update)
    }
    const result = await press(createAgent())
    expect(result.ok).toBe(true)
    expect(result.appeared).toMatchObject([{ label: "Ready", value: "Yes" }])
  },
)

test.each(["inline style mutations", "hidden closed popup"] as const)("settling ignores %s", async cause => {
  const root = html('<button>Run</button><div></div>')
  const status = get(root, "div")
  let frame = 0
  get(root, "button").onclick = () => {
    if (cause === "hidden closed popup") {
      status.setAttribute("role", "listbox")
      status.setAttribute("data-closed", "")
      status.hidden = true
    }
    const update = () => {
      if (!status.isConnected) return
      if (++frame === 24) {
        root.insertAdjacentHTML("beforeend", '<input aria-label="Later">')
        status.remove()
        return
      }
      if (cause === "inline style mutations") status.style.width = `${frame}px`
      requestAnimationFrame(update)
    }
    requestAnimationFrame(update)
  }
  const result = await press(createAgent())
  expect(result.ok).toBe(true)
  expect(result.appeared).toEqual([])
})

test("settling proceeds at the frame cap when a transition marker remains", async () => {
  const root = html('<button>Run</button><div data-starting-style></div>')
  const marker = get(root, "div")
  const agent = createAgent()
  const frame = vi.spyOn(window, "requestAnimationFrame")
  const clicked = vi.fn(() => {
    const elapsed = frame.mock.calls.length
    marker.remove()
    return elapsed
  })
  get(root, "button").onclick = clicked
  try {
    expect((await press(agent)).ok).toBe(true)
    expect(clicked).toHaveBeenCalledTimes(1)
    expect(clicked.mock.results[0].value).toBeGreaterThanOrEqual(120)
    expect(clicked.mock.results[0].value).toBeLessThanOrEqual(122)
  } finally {
    frame.mockRestore()
  }
}, 12_000)

test("uses a 32 ms timer for frame pairs while the document is hidden", async () => {
  const root = html("<button>Run</button>")
  const clicked = vi.fn()
  get(root, "button").onclick = clicked
  const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true)
  const timer = vi.spyOn(window, "setTimeout")
  const frame = vi.spyOn(window, "requestAnimationFrame")
  try {
    expect((await press(createAgent())).ok).toBe(true)
    expect(clicked).toHaveBeenCalledTimes(1)
    expect(timer).toHaveBeenCalled()
    expect(timer.mock.calls.every(([, delay]) => delay === 32)).toBe(true)
    expect(frame).not.toHaveBeenCalled()
  } finally {
    frame.mockRestore()
    timer.mockRestore()
    hidden.mockRestore()
  }
})

test("advises cover only for one active backdrop while dispatch uses the actual surface", async () => {
  const root = html(`
    <button>Run</button>
    <div data-base-ui-portal><div role="presentation" data-base-ui-inert></div></div>
    <div data-base-ui-portal><div role="presentation" data-base-ui-inert inert></div></div>`)
  const clicked = vi.fn()
  get(root, "button").onclick = clicked
  const backdrops = [...root.querySelectorAll<HTMLElement>("[role=presentation]")]
  const agent = createAgent()
  expect(agent.snapshot()).toMatchObject([{ label: "Run", disabled: true, actions: [] }])
  await expect(agent.query({ kind: "button" })).resolves.toMatchObject([{ label: "Run", disabled: true, actions: [] }])
  backdrops[1].inert = false
  expect(agent.snapshot()).toEqual([{ ref: "c1", label: "Run", component: "button", actions: ["press"] }])
  backdrops[1].style.display = "none"
  expect(agent.snapshot()).toMatchObject([{ label: "Run", disabled: true, actions: [] }])
  expect((await press(agent)).ok).toBe(true)
  expect(clicked).toHaveBeenCalledTimes(1)
})

test("keeps a previously shown control listed only while all hidden ancestors carry modal markers", () => {
  const root = html("<section><div><button>Run</button></div></section>")
  const agent = createAgent()
  expect(agent.snapshot()).toMatchObject([{ label: "Run" }])
  const outer = get(root, "section")
  const inner = get(root, "div")
  for (const element of [outer, inner]) {
    element.setAttribute("aria-hidden", "true")
    element.setAttribute("data-base-ui-inert", "")
  }
  expect(agent.snapshot()).toMatchObject([{ label: "Run" }])
  expect(createAgent().snapshot()).toEqual([])
  outer.removeAttribute("data-base-ui-inert")
  expect(agent.snapshot()).toEqual([])
  outer.removeAttribute("aria-hidden")
  get(root, "button").setAttribute("aria-hidden", "true")
  expect(agent.snapshot()).toEqual([])
})

test("does not click a hidden member of an otherwise shown radio group", async () => {
  const root = html('<div role="radiogroup" aria-label="Mode"><button role="radio" aria-checked="true" aria-label="Before">Before</button><button role="radio" aria-checked="false" aria-label="After" style="visibility:hidden">After</button></div>')
  const clicked = vi.fn()
  get(root, '[aria-label="After"]').onclick = clicked
  const agent = createAgent()
  expect(agent.snapshot()[0]).toMatchObject({ label: "Mode", actions: ["setValue"] })
  expect((await agent.act({ steps: [{ ref: "Mode", action: "setValue", args: ["After"] }] })).ok).toBe(false)
  expect(clicked).not.toHaveBeenCalled()
})

test("does not assume a zero-size switch can be reached through a zero-size label", async () => {
  const changed = vi.fn()
  const root = mount(<label style={{ display: "block", width: 0, height: 0 }}>
    <Switch.Root aria-label="Live" onCheckedChange={changed} />
  </label>)
  expect(get(root, "label").getBoundingClientRect().width).toBe(0)
  expect(get(root, "[role=switch]").getBoundingClientRect().width).toBe(0)
  const result = await createAgent().act({ steps: [{ ref: "Live", action: "setChecked", args: [true] }] })
  expect(result.ok).toBe(false)
  expect(changed).not.toHaveBeenCalled()
})

test("does not replace a selected native option that becomes hidden before dispatch", async () => {
  const root = html('<select aria-label="Choice"><option value="before">Before</option><option value="after">After</option></select>')
  const select = get(root, "select") as HTMLSelectElement
  const changed = vi.fn()
  select.onchange = changed
  const agent = createAgent({ allow() {
    select.selectedOptions[0].setAttribute("data-agent-hidden", "")
    return true
  } })
  expect((await agent.act({ steps: [{ ref: "Choice", action: "setValue", args: ["after"] }] })).ok).toBe(false)
  expect(select.value).toBe("before")
  expect(changed).not.toHaveBeenCalled()
})
