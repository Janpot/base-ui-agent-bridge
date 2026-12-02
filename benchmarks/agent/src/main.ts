// Adapted from UI SDK. See UPSTREAM.md.
const screens = import.meta.glob<{ mount: (root: HTMLElement) => void }>(
  "./screens/*.{ts,tsx}"
)
const params = new URLSearchParams(location.search)
const screen = params.get("screen") ?? "react-ui-sdk"
const load =
  screens[`./screens/${screen}.tsx`] ?? screens[`./screens/${screen}.ts`]

// UI SDK needs the bridge to observe components as they register during mount.
if (params.has("agent")) {
  const { agentTools, createAgent } = params.get("agent") === "base-ui"
    ? await import("../../../packages/bridge/src/index")
    : await import("@ui-sdk/core/agent")
  Object.assign(window, { __agent: createAgent(), __agentTools: agentTools })
}

const label = params.get("label")
if (label) {
  const banner = document.createElement("div")
  banner.className = "banner"
  // Hidden from the accessibility tree, so no agent reads which run it is in.
  banner.setAttribute("aria-hidden", "true")
  banner.textContent = label
  document.body.prepend(banner)
}

const root = document.getElementById("root")!
if (load) {
  const { mount } = await load()
  mount(root)
  document.body.dataset.mounted = ""
} else {
  root.textContent = `No screen named ${screen}. Screens: ${Object.keys(screens)
    .map((file) => file.replace(/^.*\/|\.tsx?$/g, ""))
    .join(", ")}.`
}
