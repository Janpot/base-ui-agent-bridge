import { Tabs } from "@base-ui/react/tabs"
import { expect, test, vi } from "vitest"
import { createAgent } from "../src"
import { get, html, mount } from "./fixtures/dom"

const more = (count: number) => ({ ref: "more", component: "more", more: count, use: "query", actions: [] })

test("matches contiguous whole words across labels and rows regardless of case, accents, or punctuation", async () => {
  html(`
    <li>Chloé   Martín <button>Manage</button></li>
    <li>Chloéphile Martín <button>Manage</button></li>
    <li>Martín Chloé <button>Manage</button></li>
    <button>Maßnahmen</button><button>Привет</button><button>Café déjà</button>`)
  const agent = createAgent()
  expect(await agent.query({ text: "MANAGE chloe—MARTIN" })).toEqual([
    { ref: "c1", component: "button", label: "Manage", row: "Chloé Martín", actions: ["press"] },
  ])
  expect(await agent.query({ text: "chlo" })).toEqual([])
  expect(await agent.query({ text: "---" })).toEqual([])
  expect(await agent.query({ text: "MASSNAHMEN" })).toMatchObject([{ ref: "c4" }])
  expect(await agent.query({ text: "ПРИВЕТ" })).toMatchObject([{ ref: "c5" }])
  expect(await agent.query({ text: "CAFE DEJA" })).toMatchObject([{ ref: "c6" }])
})

test("finds item substrings by label or value and leaves a name match's items intact", async () => {
  html(`
    <label>Regions<select><option value="br">São Paulo</option><option value="west-sao">West coast</option><option>Elsewhere</option></select></label>
    <label>São choices<select><option value="pt">Lisbon</option></select></label>
    <button>São</button>
    <label>Private<select data-agent-secret><option value="sao-secret">São secret</option></select></label>`)
  const agent = createAgent()
  expect(await agent.query({ text: "sÃo", kind: "SELECT" })).toEqual([
    { ref: "c1", component: "select", label: "Regions", value: "São Paulo", actions: ["setValue"],
      items: [{ value: "br", label: "São Paulo" }, { value: "west-sao", label: "West coast" }] },
    { ref: "c2", component: "select", label: "São choices", value: "Lisbon", actions: ["setValue"],
      items: [{ value: "pt", label: "Lisbon" }] },
  ])
  expect(await agent.query({ text: "O PAU" })).toMatchObject([{ ref: "c1", items: [{ value: "br", label: "São Paulo" }] }])
  expect(await agent.query({ text: "sao-secret" })).toEqual([])
  expect(await agent.query({ within: "Private", text: "secret" })).toMatchObject([{ value: "[redacted]", items: [] }])
})

test("folds case using the current locale when the dotted I changes meaning", async () => {
  html("<button>IRMAK</button><button>İnci</button>")
  const language = vi.spyOn(navigator, "language", "get").mockReturnValue("tr")
  try {
    const agent = createAgent()
    expect(await agent.query({ text: "ırmak" })).toMatchObject([{ label: "IRMAK" }])
    expect(await agent.query({ text: "inci" })).toMatchObject([{ label: "İnci" }])
    expect(await agent.query({ text: "irmak" })).toEqual([])
  } finally {
    language.mockRestore()
  }
})

test("matches kinds exactly or by a hyphenated suffix", async () => {
  html('<div role="dialog" aria-label="Details"></div><div role="alertdialog" aria-label="Warning"></div><button>Alert</button>')
  const agent = createAgent()
  expect(await agent.query({ kind: "dialog" })).toMatchObject([{ component: "dialog" }, { component: "alert-dialog" }])
  expect(await agent.query({ kind: "alert-dialog" })).toMatchObject([{ component: "alert-dialog" }])
  expect(await agent.query({ kind: "alert" })).toEqual([])
})

test("uses the current scope for within and gives it precedence over kind and closed", async () => {
  const root = html(`
    <section aria-label="East"><label>Region<select><option>Oslo</option></select></label></section>
    <section aria-label="West"><label>Region<select><option>Lisbon</option></select></label></section>
    <div role="tablist">
      <button role="tab" aria-selected="true" aria-controls="home">Home</button>
      <button role="tab" aria-selected="false" aria-controls="other">Other</button>
    </div>
    <div id="home" role="tabpanel">Current</div><div id="other" role="tabpanel" hidden>Closed</div>`)
  const clicked = vi.fn()
  for (const tab of root.querySelectorAll('[role=tab]')) tab.addEventListener("click", clicked)
  const agent = createAgent()
  expect(await agent.query({ within: "West > Region", text: "isb", kind: "button", closed: true })).toMatchObject([
    { ref: "c2", items: [{ value: "Lisbon", label: "Lisbon" }] },
  ])
  expect(clicked).not.toHaveBeenCalled()
  expect(await agent.query({ within: "c1", text: "Lisbon" })).toMatchObject([{ ref: "c1", items: [] }])
  expect(await agent.query({ within: "Oslo" })).toMatchObject([{ ref: "c1", items: [{ value: "Oslo", label: "Oslo" }] }])
})

test("explains how to read an unopened Select without opening it", async () => {
  const root = html('<button role="combobox" aria-haspopup="listbox" aria-label="Country" aria-expanded="false" data-placeholder>Pick one</button>')
  const trigger = get(root, "button")
  let clicks = 0
  trigger.addEventListener("click", () => { clicks++ })
  expect(await createAgent().query({ within: "Country" })).toEqual([
    { ref: "c1", component: "select", label: "Country", value: null, open: false, actions: ["setValue", "setOpen"],
      items: [], note: "Its items show while it's open. act's setValue takes an item's label and opens c1 to find it." },
  ])
  expect(clicks).toBe(0)
})

test.each([50, 51])("paginates %s matching items after filtering, with an exact remaining count", async count => {
  const items = Array.from({ length: count }, (_, index) => ({ label: `City ${index}`, value: `city-${index}` }))
  html(`<label>Regions<select><option>Nonmatching</option>${items.map(({ label, value }) =>
    `<option value="${value}">${label}</option>`).join("")}</select></label>`)
  const agent = createAgent()
  const checkPage = async (from: number, upper: number) => {
    const result = await agent.query({ within: "Regions", text: "CITY", from })
    expect(result).toEqual([{
      ref: "c1", component: "select", label: "Regions", value: "Nonmatching", actions: ["setValue"],
      items: items.slice(from, upper), ...(count > upper && { more: count - upper }),
    }])
  }
  await checkPage(0, 50)
  await checkPage(50, 100)
  await checkPage(count + 1, count + 51)
  expect(await agent.query({ text: "CITY" })).toEqual([{
    ref: "c1", component: "select", label: "Regions", value: "Nonmatching", actions: ["setValue"],
    items: items.slice(0, 50), ...(count === 51 && { more: 1 }),
  }])
})

test("counts links in unfiltered listings and queries them by kind and name", async () => {
  html(`<a href="#details" aria-label="Read details">Details</a>
    <a href="#hidden" hidden>Hidden link</a>
    <a href="#private" data-agent-hidden>Private link</a>
    <a href="#button" role="button">Action</a>
    <span role="link" aria-label="Help desk">Help</span><button>Apply</button>`)
  const agent = createAgent()
  const links = { ref: "links", component: "links", more: 2, use: "query", actions: [] }
  const compact = [
    { ref: "c1", component: "button", label: "Action", actions: ["press"] },
    { ref: "c2", component: "button", label: "Apply", actions: ["press"] },
    links,
  ]
  expect(agent.snapshot()).toEqual(compact)
  expect(await agent.query({ closed: true })).toEqual(compact)
  const details = { ref: "l1", component: "link", label: "Read details", actions: ["press"] }
  const help = { ref: "l2", component: "link", label: "Help desk", actions: ["press"] }
  expect(await agent.query({ kind: "link" })).toEqual([details, help])
  expect(await agent.query({ text: "details" })).toEqual([details])
  expect(await agent.query({ text: "det" })).toEqual([])
})

test("counts hundreds of links without using the control cap or shifting control refs", async () => {
  const root = html(`${'<a href="#help">Help</a>'.repeat(120)}${'<button>Apply</button>'.repeat(101)}`)
  const agent = createAgent()
  const snapshot = agent.snapshot()
  expect(snapshot.slice(0, 100).map(entry => entry.ref)).toEqual(Array.from({ length: 100 }, (_, i) => `c${i + 1}`))
  expect(snapshot.slice(100)).toEqual([more(1), { ref: "links", component: "links", more: 120, use: "query", actions: [] }])
  expect(await agent.query({ kind: "link" })).toMatchObject([
    ...Array.from({ length: 100 }, () => ({ component: "link" })), more(20),
  ])
  root.insertAdjacentHTML("afterbegin", '<a href="#late">Late link</a>')
  expect(agent.snapshot()[0]).toMatchObject({ ref: "c1", component: "button" })
})

test("keeps live and revealed controls ahead of matching links under the text query cap", async () => {
  html(Array.from({ length: 100 }, (_, i) => `<a href="#item${i}">Catalog ${i}</a>`).join("") +
    "<button>Catalog settings</button>")
  mount(<Tabs.Root defaultValue="general">
    <Tabs.List aria-label="Sections"><Tabs.Tab value="general">General</Tabs.Tab><Tabs.Tab value="data">Data</Tabs.Tab></Tabs.List>
    <Tabs.Panel value="general">General panel</Tabs.Panel>
    <Tabs.Panel value="data"><button>Catalog export</button></Tabs.Panel>
  </Tabs.Root>)
  const agent = createAgent()
  expect(await agent.query({ text: "Catalog" })).toMatchObject([
    { component: "button", label: "Catalog settings" },
    ...Array.from({ length: 99 }, () => ({ component: "link" })), more(1),
  ])
  expect(await agent.query({ text: "Catalog", closed: true })).toMatchObject([
    { component: "button", label: "Catalog settings" },
    { component: "button", label: "Catalog export", offPage: true },
    ...Array.from({ length: 98 }, () => ({ component: "link" })), more(2),
  ])
})

test("closed queries list buttons a closed tab adds to an already listed dialog", async () => {
  mount(<div role="dialog" aria-label="Help"><button>Close</button>
    <Tabs.Root defaultValue="general">
      <Tabs.List aria-label="Topics"><Tabs.Tab value="general">General</Tabs.Tab><Tabs.Tab value="more">More</Tabs.Tab></Tabs.List>
      <Tabs.Panel value="general">Summary</Tabs.Panel>
      <Tabs.Panel value="more"><a href="#guide">Guide</a><button type="button">Print</button></Tabs.Panel>
    </Tabs.Root>
  </div>)
  const agent = createAgent()
  const revealed = { component: "dialog", label: "Help", section: "More", offPage: true, actions: [], buttons: ["Guide", "Print"] }
  expect(await agent.query({ closed: true })).toContainEqual(expect.objectContaining(revealed))
  expect(await agent.query({ text: "Guide", closed: true })).toMatchObject([revealed])
  expect(await agent.query({ kind: "link", closed: true })).toEqual([])
  expect(agent.snapshot()).toMatchObject([{ label: "Help", buttons: ["Close"] }, { label: "Topics", value: "General" }, { component: "closed" }])
})

test("closed queries avoid repeating popup buttons when a tab stays open", async () => {
  const root = mount(<div role="dialog" aria-label="Help">
    <Tabs.Root defaultValue="general" onValueChange={value => {
      if (value === "more") get(root, "#general").setAttribute("data-agent-confirm", "Stay on More")
    }}>
      <Tabs.List><Tabs.Tab value="general" id="general">General</Tabs.Tab><Tabs.Tab value="more">More</Tabs.Tab></Tabs.List>
      <Tabs.Panel value="general">Summary</Tabs.Panel>
      <Tabs.Panel value="more"><a href="#guide">Guide</a></Tabs.Panel>
    </Tabs.Root>
  </div>)
  const result = await createAgent().query({ closed: true })
  expect(result).toContainEqual(expect.objectContaining({ label: "Help", buttons: ["Guide"] }))
  expect(result).not.toContainEqual(expect.objectContaining({ label: "Help", offPage: true }))
})

test("closed queries omit discovered buttons if their owner becomes secret during restoration", async () => {
  const root = mount(<div role="dialog" aria-label="Help">
    <Tabs.Root defaultValue="general" onValueChange={value => {
      if (value === "general") get(root, "[role=dialog]").setAttribute("data-agent-secret", "")
    }}>
      <Tabs.List><Tabs.Tab value="general">General</Tabs.Tab><Tabs.Tab value="more">More</Tabs.Tab></Tabs.List>
      <Tabs.Panel value="general">Summary</Tabs.Panel>
      <Tabs.Panel value="more"><a href="#guide">Private guide</a></Tabs.Panel>
    </Tabs.Root>
  </div>)
  const result = await createAgent().query({ closed: true })
  expect(result).toContainEqual(expect.objectContaining({ label: "Help" }))
  expect(JSON.stringify(result)).not.toContain("Private guide")
})

test.each([{}, { closed: false }, { text: "", kind: "", within: "" }])("returns a shape error for an empty search %j", async input => {
  expect(await createAgent().query(input)).toEqual({
    error: "query takes text, within, kind or closed. snapshot lists what is on the page.",
  })
})

test.each([
  { kind: "button", from: 0 }, { within: "Regions", from: -1 }, { within: "Regions", from: 0.5 },
  { within: "Regions", from: Infinity },
])("rejects a from that has no list or is not a nonnegative integer %j", async input => {
  expect(await createAgent().query(input)).toEqual({
    error: 'from goes with within and counts the items to skip, like { "within": "Country", "from": 50 }.',
  })
})

test("returns only an error for missing, hidden, and ambiguous within targets", async () => {
  html(`<button>Command</button><button>Command</button><button data-agent-hidden aria-label="Hidden"></button>`)
  const agent = createAgent()
  expect(await agent.query({ within: "Missing" })).toEqual({ error: 'No component "Missing" on the page. Its labels: Command.' })
  expect(await agent.query({ within: "Hidden" })).toEqual({ error: '"Hidden" isn\'t available to agents here. Ask the person.' })
  expect(await agent.query({ within: "Command" })).toEqual({ error: expect.stringContaining('"Command" names 2 components: c1 Command, c2 Command.') })
})

test.each([30, 31])("mentions at most 30 distinct labels in a within miss with %s labels", async count => {
  const labels = Array.from({ length: count }, (_, index) => `Command ${index + 1}`)
  html(`<button>${labels[0]}</button>` + labels.map(label => `<button>${label}</button>`).join(""))
  expect(await createAgent().query({ within: "Missing" })).toEqual({
    error: `No component "Missing" on the page. Its labels: ${labels.slice(0, 30).join(", ")}.`,
  })
})

test.each([100, 101])("caps a query with %s matching entries in document order", async count => {
  html(Array.from({ length: count }, (_, index) => `<button>Entry ${index + 1}</button>`).join(""))
  const result = await createAgent().query({ text: "entry" })
  expect(result).toEqual([
    ...Array.from({ length: 100 }, (_, index) =>
      ({ ref: `c${index + 1}`, component: "button", label: `Entry ${index + 1}`, actions: ["press"] })),
    ...(count === 101 ? [more(1)] : []),
  ])
})

test.each([3, 4])("samples three distinct rows in a bare closed query with %s rows", async count => {
  mount(<Tabs.Root defaultValue="live">
    <Tabs.List><Tabs.Tab value="live">Live</Tabs.Tab><Tabs.Tab value="archive">Archive</Tabs.Tab></Tabs.List>
    <Tabs.Panel value="live"><button>Current</button></Tabs.Panel>
    <Tabs.Panel value="archive"><ul>{Array.from({ length: count }, (_, index) =>
      <li key={index}>Member {index + 1}<button>Inspect</button><button>Save</button></li>)}</ul></Tabs.Panel>
  </Tabs.Root>)
  const agent = createAgent()
  const result = await agent.query({ closed: true })
  expect(Array.isArray(result)).toBe(true)
  if (!Array.isArray(result)) throw new Error(result.error)
  expect(result.filter(entry => entry.offPage).map(({ label, row, section, actions }) => [label, row, section, actions])).toEqual(
    [1, 2, 3].flatMap(index => [["Inspect", `Member ${index} Save`, "Archive", []], ["Save", `Member ${index} Inspect`, "Archive", []]]),
  )
  expect(result.filter(entry => entry.component === "more")).toEqual(count === 4 ? [more(1)] : [])
  if (count === 4) {
    expect(await agent.query({ text: "Member 4", closed: false })).toEqual([])
    expect(await agent.query({ text: "Member 4", closed: true })).toMatchObject([
      { label: "Inspect", offPage: true, section: "Archive" }, { label: "Save", offPage: true, section: "Archive" },
    ])
    const byKind = await agent.query({ kind: "button", closed: true })
    expect(byKind).toMatchObject([
      { label: "Current" },
      ...Array.from({ length: 4 }, () => [{ label: "Inspect", offPage: true }, { label: "Save", offPage: true }]).flat(),
    ])
    expect(await agent.query({ kind: "select", closed: true })).toEqual([])
  }
})

test("matches closed entries by name without exposing matches in closed items", async () => {
  mount(<Tabs.Root defaultValue="live">
    <Tabs.List><Tabs.Tab value="live">Live</Tabs.Tab><Tabs.Tab value="archive">Archive</Tabs.Tab></Tabs.List>
    <Tabs.Panel value="live"><select aria-label="Current choices"><option>Rare choice</option></select></Tabs.Panel>
    <Tabs.Panel value="archive"><select aria-label="Archived choices"><option>Rare choice</option></select></Tabs.Panel>
  </Tabs.Root>)
  const agent = createAgent()
  expect(await agent.query({ text: "Rare", closed: true })).toMatchObject([{ label: "Current choices" }])
  expect(await agent.query({ text: "Archived", closed: true, kind: "select" })).toMatchObject([
    { label: "Archived choices", offPage: true, section: "Archive", actions: [] },
  ])
})

test("rechecks captured entries for hidden and secret marks before returning a closed query", async () => {
  let restored = false
  const root = mount(<Tabs.Root defaultValue="live" onValueChange={value => {
    if (value !== "live") return
    restored = true
    get(root, "#hide-on-return").setAttribute("data-agent-hidden", "")
    get(root, "#protect-on-return").setAttribute("data-agent-secret", "")
  }}>
    <Tabs.List><Tabs.Tab value="live">Live</Tabs.Tab><Tabs.Tab value="archive">Archive</Tabs.Tab></Tabs.List>
    <Tabs.Panel value="live"><button>Current</button></Tabs.Panel>
    <Tabs.Panel value="archive" keepMounted>
      <input id="hide-on-return" aria-label="Remove from report" defaultValue="Hidden value" />
      <input id="protect-on-return" aria-label="Protect in report" defaultValue="Private value" />
    </Tabs.Panel>
  </Tabs.Root>)
  expect(await createAgent().query({ closed: true, kind: "input" })).toMatchObject([
    { label: "Protect in report", value: "[redacted]", section: "Archive", offPage: true, actions: [] },
  ])
  expect(restored).toBe(true)
})

test("uses the walked place when a closed component has no named section", async () => {
  mount(<Tabs.Root defaultValue="live">
    <Tabs.List><Tabs.Tab value="live">Live</Tabs.Tab><Tabs.Tab value="archive">Archive</Tabs.Tab></Tabs.List>
    <Tabs.Panel value="live">Current</Tabs.Panel>
    <Tabs.Panel value="archive" aria-labelledby={undefined} aria-label=""><input aria-label="Archived input" /></Tabs.Panel>
  </Tabs.Root>)
  expect(await createAgent().query({ closed: true, kind: "input" })).toMatchObject([
    { label: "Archived input", section: "Archive", offPage: true, actions: [] },
  ])
})
