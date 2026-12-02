# Benchmark: Base UI with the agent bridge

On UI SDK's settings-screen task, an agent using this bridge on an unmodified Base UI screen finished in 2 tool calls in every round, the same as UI SDK with its own agent tools, against 17 calls with browser tools. It was correct in 3 of 3 rounds. The bridge arm was a few seconds slower than UI SDK's.

This is one task on one screen, and the bridge was developed against that screen. Read [What this does not show](#what-this-does-not-show) before quoting the numbers.

## Latest rerun

On 2 December the benchmark was run a third time, on the bridge at `422af8b`, after more component drivers, links and two more rounds of review. Medians of three rounds, every run correct:

| Arm | Tool calls | Text read | Time | Tokens | Cost |
| --- | --- | --- | --- | --- | --- |
| Base UI + browser tools | 17 | 41.0k | 39.0 s | 231.6k | $0.131 |
| UI SDK + browser tools | 17 | 41.3k | 35.0 s | 233.9k | $0.134 |
| UI SDK + its agent tools | 2 | 2.2k | 9.9 s | 16.1k | $0.022 |
| **Base UI + this bridge** | **2** | **2.1k** | **11.2 s** | **16.2k** | **$0.023** |

The bridge's main `act` call returned in 2.0 to 2.4 s, and UI SDK's in 1.2 to 1.7 s. The results are in [`results/2026-12-02-settings-final`](../benchmarks/agent/results/2026-12-02-settings-final).

A run one commit earlier was correct in only 2 rounds of 3. The model had sent a second call that checked each value with `expect` before saving, and its check of a table row, `Priya Shah: expect "Priya Shah Admin"`, failed: `expect` on a menu had started to compare its open state and no longer read the row text. The run never saved. The suite had no test for the example the tool's own description gives. It has one now.

## Rerun after the fixes

The numbers in the rest of this report are from 1 December, on the first version of the bridge. On 2 December, after the fixes that the [real-site benchmark](benchmark-sites.md) led to, the same benchmark was run again on commit `d951b33`. Medians of three rounds, every run correct:

| Arm | Tool calls | Text read | Time | Tokens | Cost |
| --- | --- | --- | --- | --- | --- |
| Base UI + browser tools | 17 | 41.0k | 39.3 s | 231.0k | $0.149 |
| UI SDK + browser tools | 17 | 41.3k | 36.4 s | 233.2k | $0.138 |
| UI SDK + its agent tools | 2 | 2.2k | 9.9 s | 16.1k | $0.023 |
| **Base UI + this bridge** | **2** | **2.1k** | **10.5 s** | **16.0k** | **$0.022** |

Calls, text and tokens are as before. The bridge arm's time went from 13.8 s to 10.5 s, against 9.9 s for UI SDK's own tools. Its `act` call returned in 2.2 to 2.4 s, down from about 4.6 s; UI SDK's returned in 1.2 to 1.3 s. The results are in [`results/2026-12-02-settings-after`](../benchmarks/agent/results/2026-12-02-settings-after).

A run made part-way through the fixes took 3 calls in two rounds of three: a guard added to protect unsaved input stopped the model from checking fields on another tab before saving. The guard was narrowed, and the three rounds above all took 2 calls.

## Result

Medians of three rounds, run on 2026-12-01 with Claude Sonnet 5.5 through Claude Code. Every run was correct.

| Arm | Tool calls | Text read | Time | Tokens | Cost |
| --- | --- | --- | --- | --- | --- |
| Base UI + browser tools | 17 | 41.0k | 38.8 s | 231.1k | $0.122 |
| UI SDK + browser tools | 17 | 41.3k | 38.5 s | 210.0k | $0.108 |
| UI SDK + its agent tools | 2 | 2.2k | 10.0 s | 16.1k | $0.026 |
| **Base UI + this bridge** | **2** | **2.1k** | **13.8 s** | **15.9k** | **$0.025** |

Against Base UI with browser tools, the bridge used 88% fewer tool calls, 95% less text, 93% fewer tokens, 65% less time and 79% less cost.

Against UI SDK with its agent tools, calls, text and tokens are level. The bridge arm took 3.7 s longer. The cost difference is noise: the same call cost between $0.022 and $0.030 from one round to the next.

## What was measured

The benchmark is a port of [UI SDK's agent benchmark](https://github.com/vercel-labs/ui/tree/b5468c6018aa8c22279adfc3f29b443525686c6a/benchmarks/agent). An agent gets one task on a project settings screen with three tabs, 24 members with a menu on each row, a confirm dialog and an accordion of switches:

- rename the project to Atlas
- set the visibility to Internal
- make Priya Shah an admin
- remove Tom Becker and confirm
- under Email, turn Deploy failures on and Weekly digest off, and leave Slack alone
- save

A run is correct when the page saved exactly once with exactly those changes. The harness checks this on what the page saved, not on what the agent says.

| Arm | Screen | Tools the agent gets |
| --- | --- | --- |
| Base UI + browser tools | Base UI 1.9.0 | An accessibility snapshot with refs, plus click, type and press |
| UI SDK + browser tools | UI SDK 0.1.0-beta.23 | The same browser tools |
| UI SDK + its agent tools | UI SDK 0.1.0-beta.23 | `snapshot`, `query`, `act` from `@ui-sdk/core/agent` |
| Base UI + this bridge | Base UI 1.9.0 | `snapshot`, `query`, `act` from `base-ui-agent-bridge` |

The two screens, the task, the prompt and the scoring are UI SDK's, unchanged apart from a one-line provenance header. The Base UI screen is the same file in the first and last arms: the only difference between those two arms is the tools.

Each agent is Claude Code with one allowed command, which sends a tool call to the page. "Tool calls" counts every call including the final `done`. "Text read" is the characters the tools returned. Tokens and cost are what Claude Code reported.

## Every round

Attempt 3, on commit `c4f27c9`.

| Round | Arm | Tool calls | Text read | Time | Tokens | Cost | Correct |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Base UI + browser tools | 17 | 41,002 | 37.8 s | 231,051 | $0.1225 | yes |
| 1 | UI SDK + browser tools | 16 | 41,050 | 36.2 s | 210,037 | $0.1198 | yes |
| 1 | UI SDK + its agent tools | 2 | 2,235 | 10.6 s | 16,047 | $0.0300 | yes |
| 1 | Base UI + this bridge | 2 | 2,071 | 13.8 s | 15,874 | $0.0297 | yes |
| 2 | Base UI + browser tools | 17 | 41,002 | 38.8 s | 231,163 | $0.1298 | yes |
| 2 | UI SDK + browser tools | 17 | 41,339 | 39.8 s | 182,361 | $0.1076 | yes |
| 2 | UI SDK + its agent tools | 2 | 2,235 | 9.6 s | 16,087 | $0.0261 | yes |
| 2 | Base UI + this bridge | 2 | 2,071 | 12.4 s | 15,869 | $0.0224 | yes |
| 3 | Base UI + browser tools | 17 | 41,002 | 38.9 s | 231,127 | $0.1064 | yes |
| 3 | UI SDK + browser tools | 17 | 41,339 | 38.5 s | 233,398 | $0.1071 | yes |
| 3 | UI SDK + its agent tools | 2 | 2,235 | 10.0 s | 16,072 | $0.0260 | yes |
| 3 | Base UI + this bridge | 2 | 2,071 | 14.3 s | 15,871 | $0.0254 | yes |

## What the agent arms did

In all six agent-tool runs of attempt 3 the model sent one `act` call holding every step and the save, then `done`. It never called `snapshot` or `query`: it wrote the call from the words of the task, as the `act` description invites. This is the call the bridge arm received in round 1:

```json
{ "steps": [
  { "ref": "Project name", "action": "setValue", "args": ["Atlas"] },
  { "ref": "Visibility", "action": "setValue", "args": ["Internal"] },
  { "ref": "Priya Shah", "action": "press", "args": ["Admin"] },
  { "ref": "Tom Becker", "action": "press", "args": ["Remove"] },
  { "ref": "dialog", "action": "press", "args": ["Remove"] },
  { "ref": "Email notifications > Deploy failures", "action": "setChecked", "args": [true] },
  { "ref": "Email notifications > Weekly digest", "action": "setChecked", "args": [false] },
  { "ref": "Save", "action": "press" }
] }
```

The UI SDK arm received the same eight steps. In round 3 the bridge arm's third step was `setValue` with `"Admin"` instead of `press`; both bridges accept either.

The bridges differ in how long that one call takes. UI SDK's `act` returned in 1.5, 1.2 and 1.3 s. This bridge's took 4.7, 4.6 and 4.6 s. UI SDK calls component methods directly. This bridge drives the page the way a person would, so to find a control on another tab it clicks through the tabs and accordion sections, puts back the ones that did not hold the control, and leaves the page where it found it. It also waits for the page to settle before each step and for each popup to be positioned. On this task that is about ten tab clicks.

## How the runs were made

```sh
cd benchmarks/agent
OUT="results/2026-12-01-attempt-3"; mkdir "$OUT"
CLEAN=$(mktemp -d)
env -i PATH="$PATH" HOME="$HOME" \
  ANTHROPIC_BASE_URL="$ANTHROPIC_BASE_URL" ANTHROPIC_AUTH_TOKEN="$ANTHROPIC_AUTH_TOKEN" \
  CLAUDE_CONFIG_DIR="$CLEAN" \
  node harness/bench.mjs --headless --runs 3 --out "$OUT"
```

- **Model:** the alias `sonnet`, which resolved to `claude-sonnet-5-5` in every run (recorded in `results.json`), through Claude Code 2.1.332.
- **Code:** this repo at `c4f27c9` with a clean working tree (recorded in `results.json`). Base UI 1.9.0, UI SDK 0.1.0-beta.23, React 19.3.1.
- **Browser:** headless Chromium from Playwright 1.65.1, one 480×900 window per arm.
- **Clean environment:** the agents inherit the environment of the process that starts them. A personal Claude Code configuration (instruction files, hooks, effort settings) doubled the tokens of a two-turn probe, so every run uses an empty configuration directory and an environment stripped to `PATH`, `HOME` and the API credentials.
- **Concurrency:** all four arms of a round start at the same moment, as in upstream. The machine was also busy with other work during this attempt. Time therefore includes contention, and it is not comparable with times UI SDK publishes.
- **Permissions:** both bridges ran with no `allow` callback, so every step ran without asking anyone.

The raw data for every attempt is in [`benchmarks/agent/results`](../benchmarks/agent/results): `results.json`, and for each round and arm a `calls.jsonl` with every tool call, its arguments and its timing. From attempt 1 on it also holds the text each call returned, and attempt 3 records the commit and model id.

## Every attempt

| Attempt | Code | Rounds | Bridge arm | Why it was run |
| --- | --- | --- | --- | --- |
| Baseline | before the bridge existed | 1, three arms | not present | To check the port against UI SDK's published numbers. Tool calls and text read matched; tokens and time were lower than in UI SDK's published run. See [`research/README.md`](research/README.md). |
| 1 | first build of the bridge (`f21fc0e`) | 1 | 8 calls, 10.0k text, 32.9 s, 73.6k tokens, $0.073, correct | First live run. |
| 2 | `0eed7e1`, after the fix | 3 | median 2 calls, 2.1k text, 13.3 s, 15.9k tokens, $0.030, 3 of 3 correct | To measure the fix. |
| 3 | `c4f27c9`, final | 3 | median 2 calls, 2.1k text, 13.8 s, 15.9k tokens, $0.025, 3 of 3 correct | A later fix changed the code that looks behind closed tabs, which this task uses. |

No attempt was discarded and no run was repeated because of a model mistake.

**Why attempt 1 needed 8 calls.** The first build wrongly refused the Priya Shah menu with "isn't available to agents now", and the model worked around it with extra calls. Base UI mounts a menu at the top-left corner of the window with zero opacity before it positions it. The bridge checked whether a pointer could reach the menu item at that moment, and on the benchmark page a banner sits in that corner. The bridge's own test of the same screen had no banner, so it passed. The bridge now waits until a popup is positioned and visible, and the benchmark's smoke test replays this call on the real page.

**Attempt 2, round 3.** The model added three `expect` steps before the save. To check them the bridge switched back to the General tab and then to Members, so the call took 7.0 s, returned 5.1k characters and left the page on the Members tab. It was still 2 calls and correct.

## What this does not show

- **Generality.** The bridge was built and tested against this screen and against the call a model had sent to UI SDK's bridge for this same task. The benchmark shows the bridge handles this task the way UI SDK's does. The evidence that it handles anything else is its own test suite (102 tests in a real browser), not this benchmark.
- **That agents inspect the page.** "2 calls" is one `act` written blind from the task text, plus `done`. A task that cannot be planned from its words would need a `query` or `snapshot` first.
- **A like-for-like comparison of the two bridges.** The UI SDK arms and the Base UI arms use different component libraries on screens built to look the same. The controlled comparison is Base UI with browser tools against Base UI with this bridge.
- **Speed in general.** Three rounds, four arms at once, on a busy machine. The gap inside the `act` call (about 4.6 s against 1.3 s) is consistent and comes from how this bridge works.
- **Independent tool wording.** The tool descriptions are UI SDK's, with one sentence removed from `snapshot` and one changed in `query` where they would be false for this bridge.
- **Production readiness.** This is an experimental MVP, tested on Base UI 1.9.0 in Chromium only. Its safety checks are best effort, and its plan was not approved by its plan reviewer. The limits are listed in [section 15 of the spec](spec.md#15-maturity-known-limitations-and-open-questions).

## Run it yourself

You need [Bun](https://bun.sh), the [Claude Code CLI](https://claude.com/claude-code) with API credentials in the environment, and Chromium for Playwright. The full benchmark starts paid agents.

```sh
bun install
bunx playwright@1.65.1 install chromium
cd benchmarks/agent
bun run smoke      # no model: opens all four arms and replays the call above on the real page
OUT="results/$(date +%F)-attempt-1"; mkdir "$OUT"
env -i PATH="$PATH" HOME="$HOME" \
  ANTHROPIC_BASE_URL="$ANTHROPIC_BASE_URL" ANTHROPIC_AUTH_TOKEN="$ANTHROPIC_AUTH_TOKEN" \
  CLAUDE_CONFIG_DIR="$(mktemp -d)" \
  node harness/bench.mjs --headless --runs 3 --out "$OUT"
```

Pass whichever credential variables your Claude Code setup uses. The stripped environment and empty configuration directory matter: without them the agents inherit your own Claude Code configuration and the token counts change.
