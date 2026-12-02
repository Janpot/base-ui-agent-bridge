// Medians per arm from one or more results folders. Time counts only correct
// runs: a run that gives up early is fast without doing the task.
// node harness/report.mjs results/<dir> [...]
import { readFileSync } from "node:fs"
import { globSync } from "node:fs"
import path from "node:path"

const median = (values) => {
  if (values.length === 0) return null
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}
const thousands = (value) => `${(value / 1000).toFixed(1)}k`

const arms = new Map()
for (const dir of process.argv.slice(2)) {
  for (const file of globSync(path.join(dir, "**/results.json"))) {
    for (const round of JSON.parse(readFileSync(file, "utf8")).rounds) {
      for (const run of round) {
        const key = `${run.library}\t${run.tools}`
        if (!arms.has(key)) arms.set(key, [])
        arms.get(key).push(run)
      }
    }
  }
}
console.log("| Screen | Tools | Calls | Tokens | Time (correct runs) | Correct |")
console.log("| --- | --- | --- | --- | --- | --- |")
for (const [key, runs] of arms) {
  const [library, tools] = key.split("\t")
  const correct = runs.filter((run) => run.correct)
  const time = median(correct.map((run) => run.seconds))
  console.log(
    `| ${library} | ${tools} | ${median(runs.map((run) => run.calls))} | ${thousands(median(runs.map((run) => run.tokens)))} | ${time == null ? "–" : `${Math.round(time)} s`} | ${correct.length} of ${runs.length} |`
  )
}
