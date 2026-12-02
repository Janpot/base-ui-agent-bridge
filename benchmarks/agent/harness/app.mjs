import { spawn } from "node:child_process"
import { createServer } from "node:net"
import path from "node:path"
import { setTimeout } from "node:timers/promises"

const frameworks = {
  react: [
    { screen: "react-base-ui", tools: "browser", library: "Base UI" },
    { screen: "react-ui-sdk", tools: "browser", library: "ui-sdk" },
    { screen: "react-ui-sdk", tools: "agent", library: "ui-sdk" },
    { screen: "react-base-ui", tools: "agent", library: "Base UI", bridge: "base-ui" },
    { screen: "react-base-ui", tools: "pw-mcp", library: "Base UI" },
    { screen: "react-base-ui", tools: "pw-mcp-code", library: "Base UI" },
    { screen: "react-base-ui", tools: "aria-batch", library: "Base UI" },
    { screen: "react-base-ui", tools: "aria-batch-reveal", library: "Base UI" },
    { screen: "react-base-ui", tools: "aria-batch-plan", library: "Base UI" },
    { screen: "react-base-ui", tools: "aria-batch-survey", library: "Base UI" },
    { screen: "react-base-ui", tools: "aria-batch-survey-deep", library: "Base UI" },
    { screen: "react-base-ui", tools: "aria-batch-survey-focus", library: "Base UI" },
    // The same task on a screen with the controls a blind plan guesses.
    { screen: "react-base-ui-roles", tools: "browser", library: "Base UI roles" },
    { screen: "react-base-ui-roles", tools: "agent", library: "Base UI roles", bridge: "base-ui" },
    { screen: "react-base-ui-roles", tools: "aria-batch-plan", library: "Base UI roles" },
    { screen: "react-base-ui-roles", tools: "aria-batch-survey", library: "Base UI roles" },
    { screen: "react-base-ui-roles", tools: "aria-batch-survey-deep", library: "Base UI roles" },
    { screen: "react-base-ui-roles", tools: "aria-batch-survey-focus", library: "Base UI roles" },
    // The original screen whose dialog says Continue instead of Remove.
    { screen: "react-base-ui-continue", tools: "agent", library: "Base UI continue", bridge: "base-ui" },
    { screen: "react-base-ui-continue", tools: "aria-batch-plan", library: "Base UI continue" },
    { screen: "react-base-ui-continue", tools: "aria-batch-survey", library: "Base UI continue" },
    { screen: "react-base-ui-continue", tools: "aria-batch-survey-focus", library: "Base UI continue" },
    // Screens with Base UI patterns the bridge does not model, one at a time.
    ...["submenu", "combobox", "collapsible", "toggle-group", "popover-confirm", "paginated", "mix"].flatMap((name) =>
      ["browser", "agent", "aria-batch-plan", "aria-batch-survey", "aria-batch-survey-focus"].map((tools) => ({
        screen: `react-base-ui-${name}`,
        tools,
        library: `Base UI ${name}`,
        adversarial: true,
        ...(tools === "agent" && { bridge: "base-ui" }),
      }))
    ),
  ],
}

async function freePort() {
  for (let port = 5410; port <= 65535; port++) {
    const free = await new Promise((resolve, reject) => {
      const probe = createServer()
      probe.once("error", (error) => {
        if (error.code === "EADDRINUSE") {
          resolve(false)
        } else {
          reject(error)
        }
      })
      probe.listen(port, "localhost", () => probe.close(() => resolve(true)))
    })
    if (free) {
      return port
    }
  }
  throw new Error("No free port for the benchmark app.")
}

async function startApp() {
  const port = await freePort()
  const url = `http://localhost:${port}`
  const child = spawn("bun", ["run", "dev"], {
    cwd: path.join(import.meta.dirname, ".."),
    detached: true,
    env: { ...process.env, BENCHMARK_PORT: String(port) },
    stdio: ["ignore", "ignore", "pipe"],
  })
  let spawnError
  let stderr = ""
  child.once("error", (error) => (spawnError = error))
  child.stderr.setEncoding("utf8").on("data", (chunk) => (stderr += chunk))
  const closed = new Promise((resolve) => child.once("close", resolve))
  const signals = ["SIGINT", "SIGTERM"]

  function stop() {
    if (child.pid) {
      try {
        // Bun runs Vite as a child of the dev script.
        process.kill(-child.pid)
      } catch (error) {
        if (error.code !== "ESRCH") {
          throw error
        }
      }
    }
  }
  function interrupt(signal) {
    process.exitCode = signal === "SIGINT" ? 130 : 143
    stop()
  }
  async function close() {
    stop()
    await closed
    process.removeListener("exit", stop)
    for (const signal of signals) {
      process.removeListener(signal, interrupt)
    }
  }
  process.once("exit", stop)
  for (const signal of signals) {
    process.once(signal, interrupt)
  }

  try {
    for (let tries = 0; tries < 120; tries++) {
      if (spawnError || child.exitCode !== null || child.signalCode !== null) {
        break
      }
      const ready = await fetch(url, { signal: AbortSignal.timeout(1000) })
        .then(async (response) =>
          (await response.text()).includes('name="agent-benchmark"')
        )
        .catch(() => false)
      if (ready) {
        return { url, close }
      }
      await setTimeout(500)
    }
    throw spawnError ?? new Error(`The benchmark app didn't start.\n${stderr}`)
  } catch (error) {
    await close()
    throw error
  }
}

export { frameworks, startApp }
