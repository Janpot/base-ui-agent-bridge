# Real sites: browser tools against the bridge on ten public pages

The [first benchmark](benchmark.md) ran on a settings screen built for it. This one runs on ten public pages of sites that use Base UI in production, with the bridge injected into the page and nothing on the site changed.

## Result

Each task was given to Claude Sonnet 5.5 three times with ordinary browser tools and three times with the bridge. Totals are sums of the per-page medians.

| | Browser tools | Bridge |
| --- | --- | --- |
| Runs correct | 30 of 30 | 28 of 30 |
| Tool calls | 90 | 52 |
| Tokens | 676.0k | 419.9k |
| Cost | $0.543 | $0.433 |
| Time | 222 s | 229 s |

The bridge needed 42% fewer tool calls and 38% fewer tokens, cost 20% less, took the same time, and failed twice where browser tools did not fail at all.

This is a much smaller gain than on the settings screen, where the bridge took 2 calls against 17 and 16k tokens against 231k. Three things explain the difference:

- **The browser agent did not read the whole page.** A real page's accessibility snapshot is 26k to 147k characters, and Claude Code cuts a tool output over about 30 KB to a 2 KB preview. The agent piped each snapshot through `grep` and read 5k to 32k characters per task out of the 215k to 692k the tools returned. An agent that puts every snapshot into its context would pay for all of it.
- **The model did not know the page.** On the settings screen one `act` call with eight steps was enough. Here the first call often missed: two controls shared a name, a label carried a counter the model did not expect ("Strings & Literals 6"), or an option was worded differently ("Pricing: Low to High"). The bridge took 3 to 9 calls per task.
- **The bridge was developed against the settings screen.** These pages hold controls it has no driver for and markup it reads wrongly. The [limits](#what-the-bridge-could-not-do-on-these-pages) are listed below.

## Per page

Medians of three rounds. "Page" is the size of what each arm sees at the start: the accessibility snapshot for browser tools, the bridge's `snapshot()` for the bridge.

| Page | Arm | Calls | Tokens | Time | Cost | Correct | Page |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Cloudflare Workers AI model catalog | browser | 8 | 52.0k | 20 s | $0.047 | 3/3 | 146.6k |
| | bridge | 4 | 29.3k | 13 s | $0.032 | 3/3 | 11.2k |
| Cloudflare Status, Locations | browser | 9 | 47.5k | 20 s | $0.037 | 3/3 | 119.6k |
| | bridge | 6 | 37.1k | 26 s | $0.042 | 3/3 | 10.9k |
| Claude Code docs (Mintlify) | browser | 8 | 40.7k | 20 s | $0.036 | 3/3 | 35.1k |
| | bridge | 5 | 32.4k | 14 s | $0.031 | 3/3 | 5.0k |
| Perplexity API docs (Mintlify) | browser | 8 | 53.3k | 19 s | $0.060 | 3/3 | 41.5k |
| | bridge | 3 | 22.7k | 14 s | $0.029 | 3/3 | 2.7k |
| Cal.com pricing | browser | 9 | 64.2k | 24 s | $0.057 | 3/3 | 56.1k |
| | bridge | 3 | 33.0k | 14 s | $0.048 | 3/3 | 10.2k |
| shadcn/ui Base UI preview | browser | 8 | 32.3k | 17 s | $0.037 | 3/3 | 39.6k |
| | bridge | 5 | 37.6k | 25 s | $0.040 | 3/3 | 10.7k |
| Intercom pricing | browser | 9 | 99.8k | 30 s | $0.075 | 3/3 | 57.6k |
| | bridge | 4 | 35.4k | 24 s | $0.038 | 3/3 | 6.1k |
| OpenRouter models | browser | 10 | 57.0k | 22 s | $0.053 | 3/3 | 53.9k |
| | bridge | 6 | 44.5k | 20 s | $0.039 | 2/3 | 16.1k |
| Zed Theme Builder | browser | 8 | 40.6k | 20 s | $0.035 | 3/3 | 41.4k |
| | bridge | 7 | 75.1k | 43 s | $0.073 | 3/3 | 9.8k |
| ReUI Merchant dashboard | browser | 13 | 188.6k | 30 s | $0.105 | 3/3 | 26.1k |
| | bridge | 9 | 73.0k | 35 s | $0.061 | 2/3 | 7.2k |

- **Where the bridge did best:** Intercom (2.8 times fewer tokens), ReUI (2.6 times) and Perplexity (2.3 times).
- **Where it did worse than browser tools:** Zed (1.8 times more tokens and twice the time) and shadcn/ui (slightly more tokens, 8 s slower). On Zed two `act` calls failed on label mismatches, and each took about 11 s before it reported the miss.
- **The two failures.**
  - On OpenRouter the model called `open` on the Providers accordion without naming the item, got an error that said what to send, and called `done` instead of sending it.
  - On ReUI the model completed the task, then ran `query({closed: true})` to check its work. The query looks behind closed tabs by clicking them, and that closed the Notifications popup the task had left open. A read-only call changed the page. This was reproduced outside the benchmark: the query took 9 s and the open popup was gone after it.

## Method

- **Pages and tasks.** Ten site modules in [`benchmarks/agent/sites`](../benchmarks/agent/sites). Each has the page, a task in a person's words with 4 to 7 changes of state, a check that reads the end state from the DOM, and a golden `act` input that proves the bridge can do the task. Base UI was confirmed on each page from its DOM and scripts with `sites/probe.mjs`.
- **Arms.** `browser`: an accessibility snapshot with refs, click, type and press, the same tools as the first benchmark. `bridge`: the bridge built from this repo and injected into the page, with its three tools. Both arms get the same prompt, model and rules, and run side by side.
- **Rules.** The first benchmark allows one command and nothing else. Under that rule the browser agent could not read a snapshot over 30 KB: runs that obeyed gave up after two or three calls, and runs that broke it to use `grep` succeeded. A first run under those rules scored 22 of 30 for browser tools and 29 of 30 for the bridge; it is kept in [`results/2026-12-02-sites-strict-rules`](../benchmarks/agent/results/2026-12-02-sites-strict-rules) and is not the result above. For the result above both arms were told they may pipe the tool's output through `grep`, `head`, `tail` or `sed`.
- **Safety.** Public pages only. Only GET and HEAD requests leave the browser, so no run can submit a form, sign in or change anything on a site. A run stops if it leaves the site's origin.
- **Run.** 2 December 2026, `claude-sonnet-5-5`, three rounds, commit `e194fd3`, a stripped environment and an empty Claude Code configuration directory, as in the first benchmark. Results and tool-call logs are in [`results/2026-12-02-sites`](../benchmarks/agent/results/2026-12-02-sites). The logs hold timings and sizes, not page content.

```sh
cd benchmarks/agent
env -i PATH="$PATH" HOME="$HOME" ANTHROPIC_BASE_URL="$ANTHROPIC_BASE_URL" ANTHROPIC_AUTH_TOKEN="$ANTHROPIC_AUTH_TOKEN" \
  CLAUDE_CONFIG_DIR="$(mktemp -d)" node sites/bench.mjs sites/intercom-pricing.mjs --runs 3 --headless
```

## What the bridge could not do on these pages

Each of these was reproduced while the tasks were written and is recorded in the page's module under `limits`. The tasks avoid them, so the result above is for tasks the bridge can do.

**Controls with no driver**
- Multi-select filter comboboxes (Workers AI catalog): they open, but no option can be chosen.
- Sliders (Intercom's conversation volume, Zed's hue): not listed at all.
- A native `<dialog>` (Workers AI comparison): it opens, and the bridge reports that it did not.

**Success reported as failure**
- A tab with no linked panel (OpenRouter's table view, Perplexity's response tabs and schema type): the tab is selected and the bridge reports a failure.
- A collapsible whose panel it cannot find (Claude Code's table of contents, Perplexity's optional fields, Cal.com's comparison sections): the section opens or closes and the bridge reports that it did not.

**Timing and identity**
- A closed Select chosen in one step (shadcn/ui): the bridge tests the option before the list has moved into place and refuses. Opening the list in a separate step works.
- A closed query while a popup is open (ReUI): looking behind closed tabs closes the popup. Found by the benchmark run, not while writing the tasks.
- A control that is replaced when the route changes (Cloudflare Status history): the bridge reports the old ref as unavailable and skips the remaining steps.
- Two controls with one name (Cal.com, Intercom, ReUI, OpenRouter's unnamed search field): the step needs a ref, so the model must read the page first.

## Caveats

- Tasks were chosen among those the bridge can complete. A task picked at random on these pages would often hit one of the limits above.
- Three rounds on one model on one day. Live sites change, so a rerun may differ, and a page may stop supporting its task.
- The browser arm is a strong one: an agent that filters snapshots with shell tools. Against an agent that reads full snapshots the gap would be larger. That was not measured.
- Time includes the model's thinking and depends on the machine and the network.
