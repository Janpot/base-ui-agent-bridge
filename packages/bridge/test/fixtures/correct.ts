// Adapted from UI SDK benchmarks/agent/harness/task.mjs at b5468c6.
import type { Settings } from "../../../../benchmarks/agent/src/settings"

export function isCorrect(saved: Settings[]) {
  if (saved.length !== 1) return false
  const [settings] = saved
  const roles = Object.fromEntries(settings.members.map(member => [member.id, member.role]))
  const admins = ["ada-okafor", "priya-shah"]
  return settings.name === "Atlas" &&
    settings.visibility === "internal" &&
    settings.members.length === 23 &&
    !("tom-becker" in roles) &&
    Object.entries(roles).every(([id, role]) => role === (admins.includes(id) ? "admin" : "member")) &&
    JSON.stringify(settings.email) === JSON.stringify({ "deploy-failures": true, "weekly-digest": false, mentions: true }) &&
    JSON.stringify(settings.slack) === JSON.stringify({ "deploy-failures": true, "new-members": false })
}
