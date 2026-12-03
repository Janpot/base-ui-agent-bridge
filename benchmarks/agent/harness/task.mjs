// Adapted from UI SDK. See UPSTREAM.md.
import path from "node:path"

const toolPath = path.join(import.meta.dirname, "tool.mjs")

const task = `Task: in the project settings,
- rename the project to Atlas
- set the visibility to Internal
- make Priya Shah an admin
- remove Tom Becker from the project (confirm when asked)
- in the Email notifications, turn on Deploy failures and turn off Weekly digest. Leave the Slack notifications as they are.
Then save the settings.`

const system =
  "You operate a web app for the user through one command, run with the Bash tool. Do what the user's message asks and follow its rules exactly."

const browserTools = (port) => `Tools (browser tools):
- snapshot: the page's accessibility tree, with a ref like [ref=e10] on each element.
- click <ref>: clicks that element. Returns the new snapshot.
- type <ref> <text>: fills a text field with the text, replacing what's there. Quote text with spaces. Returns the new snapshot.
- press <key>: presses a key on whatever has focus, like Enter, Escape, ArrowDown, Home, End or Tab. Returns the new snapshot.
- done: finish.

Example: node ${toolPath} ${port} click e10`

const agentTools = (
  port,
  tools
) => `Tools (${tools[0].source ?? "the page's own tools"}). Each takes its input as one JSON argument:
${tools
  .map(
    (tool) =>
      `- ${tool.name}: ${tool.description} Input: ${JSON.stringify(tool.inputSchema)}`
  )
  .join("\n")}
- done: finish.

Example: node ${toolPath} ${port} ${tools[0].example ?? `query '{"text":"Jane"}'`}`

// Claude Code cuts a Bash output over about 30 KB to a 2 KB preview. Real pages'
// accessibility snapshots are larger, so site runs let either arm filter output.
const filterRule = `
- A tool's output longer than about 30,000 characters is cut to a short preview. To read a long output, pipe that same command through grep, head, tail or sed in the same Bash call. That is the one other use of the shell you are allowed.`

// The same task and rules for the arm that calls the browser tools directly, with no shell.
const directSystem =
  "You operate a web app for the user through the page tools. Do what the user's message asks and follow its rules exactly."

function directPrompt(instruction, both = false) {
  const tools = both
    ? `- Your only way to see or act on the app is the page tools. Use no other tool. There are two kinds, on the same page:
  - The page's own tools: snapshot, query and act. They work on the page's components by their labels.
  - Browser tools: browser_snapshot, browser_click, browser_type and browser_press. browser_snapshot gives the page's accessibility tree, with a ref like [ref=e10] on each element. The others act on a ref or a key and return the new tree. A tree can be very long.
- Try the page's own tools first. Use the browser tools when the page's own tools cannot do something.`
    : `- Your only way to see or act on the app is the page tools: snapshot, click, type, press and done. Use no other tool.
- snapshot gives the page's accessibility tree, with a ref like [ref=e10] on each element. click, type and press act on a ref or a key and return the new snapshot.`
  return `You are an agent operating a web app that is already open in a browser. Your job is a normal user task in that app.

${instruction}

Rules:
${tools}
- Check that everything really has the right value before you save.
- When the task is done, or you give up, call the tool \`done\` exactly once.
- Your final message: succeeded or not, the number of tool calls you made, and anything that went wrong or was hard. Keep it under 120 words.`
}

function prompt({ port, tools, task: instruction = task, filters = false }) {
  return `You are an agent operating a web app that is already open in a browser. Your job is a normal user task in that app.

${instruction}

Rules:
- Your only way to see or act on the app is this command, run with Bash: node ${toolPath} ${port} <tool> [args...]
- Do not read, search, list or change any files, do not run any other command, and do not look at source code. Only that one command, one tool per Bash call.${filters ? filterRule : ""}
- Check that everything really has the right value before you save.
- When the task is done, or you give up, run the tool \`done\` exactly once.
- Your final message: succeeded or not, the number of tool calls you made, and anything that went wrong or was hard. Keep it under 120 words.

${tools ? agentTools(port, tools) : browserTools(port)}`
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

// One save, with every value the task asked for and nothing else changed.
function isCorrect(saved) {
  if (saved.length !== 1) {
    return false
  }
  const [settings] = saved
  const roles = Object.fromEntries(
    settings.members.map((member) => [member.id, member.role])
  )
  const admins = ["ada-okafor", "priya-shah"]
  return (
    settings.name === "Atlas" &&
    settings.visibility === "internal" &&
    settings.members.length === 23 &&
    !("tom-becker" in roles) &&
    Object.entries(roles).every(
      ([id, role]) => role === (admins.includes(id) ? "admin" : "member")
    ) &&
    same(settings.email, {
      "deploy-failures": true,
      "weekly-digest": false,
      mentions: true,
    }) &&
    same(settings.slack, { "deploy-failures": true, "new-members": false })
  )
}

export { directPrompt, directSystem, isCorrect, prompt, system, task, toolPath }
