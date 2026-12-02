# Real sites: browser tools against the bridge on ten public pages

The [first benchmark](benchmark.md) ran on a settings screen built for it. This one runs on ten public pages of sites that use Base UI in production, with the bridge injected into the page and nothing on the site changed.

It was run twice on 2 December 2026: once on the bridge as it was, and once after a series of fixes that the first run and three rounds of independent review led to. Both runs are reported here.

## Result

Each task was given to Claude Sonnet 5.5 three times with ordinary browser tools and three times with the bridge. Totals are sums of the per-page medians.

| | Browser tools | Bridge | Bridge, before the fixes |
| --- | --- | --- | --- |
| Runs correct | 30 of 30 | 30 of 30 | 28 of 30 |
| Tool calls | 95 | 48 | 52 |
| Tokens | 756.5k | 387.0k | 419.9k |
| Cost | $0.570 | $0.433 | $0.433 |
| Time | 248 s | 201 s | 229 s |

After the fixes the bridge needed half the tool calls and half the tokens of browser tools, cost 24% less and took 19% less time, and every run was correct. Before them it used 38% fewer tokens, took as long as browser tools, and failed twice.

The browser-tools column is from the second run. In the first run that arm took 90 calls, 676.0k tokens and 222 s, also 30 of 30: the same agent on the same pages varied by about 12% between the two runs, so differences of that size between columns mean little.

This is still a much smaller gain than on the settings screen, where the bridge took 2 calls against 17 and 16k tokens against 231k. Two things explain most of the difference:

- **The browser agent does not read the whole page.** A real page's accessibility snapshot is 26k to 147k characters, and Claude Code cuts a tool output over about 30 KB to a 2 KB preview. The agent pipes each snapshot through `grep` and reads 5k to 32k characters per task. An agent that puts every snapshot into its context would pay for all of it.
- **The model does not know the page.** On the settings screen one `act` call with eight steps is enough. Here the first call often names something that is not there, and the bridge takes 3 to 7 calls per task. [What still costs calls](#what-still-costs-calls) lists why.

## Per page

Medians of three rounds, second run. "Page" is the size of what each arm sees at the start: the accessibility snapshot for browser tools, the bridge's `snapshot()` for the bridge.

| Page | Arm | Calls | Tokens | Time | Cost | Correct | Page |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Cloudflare Workers AI model catalog | browser | 9 | 58.5k | 20 s | $0.055 | 3/3 | 146.6k |
| | bridge | 4 | 30.8k | 14 s | $0.033 | 3/3 | 11.2k |
| Cloudflare Status, Locations | browser | 9 | 51.7k | 22 s | $0.042 | 3/3 | 119.6k |
| | bridge | 4 | 29.6k | 18 s | $0.033 | 3/3 | 10.9k |
| Claude Code docs (Mintlify) | browser | 9 | 43.3k | 23 s | $0.039 | 3/3 | 35.1k |
| | bridge | 5 | 34.3k | 14 s | $0.034 | 3/3 | 5.0k |
| Perplexity API docs (Mintlify) | browser | 9 | 63.0k | 24 s | $0.061 | 3/3 | 41.5k |
| | bridge | 5 | 34.3k | 18 s | $0.042 | 3/3 | 2.7k |
| Cal.com pricing | browser | 9 | 47.2k | 25 s | $0.047 | 3/3 | 56.1k |
| | bridge | 3 | 32.7k | 13 s | $0.035 | 3/3 | 10.2k |
| shadcn/ui Base UI preview | browser | 8 | 35.4k | 19 s | $0.035 | 3/3 | 39.6k |
| | bridge | 5 | 38.7k | 20 s | $0.042 | 3/3 | 10.7k |
| Intercom pricing | browser | 10 | 115.4k | 33 s | $0.080 | 3/3 | 57.6k |
| | bridge | 3 | 29.1k | 13 s | $0.039 | 3/3 | 6.1k |
| OpenRouter models | browser | 10 | 67.7k | 26 s | $0.059 | 3/3 | 52.9k |
| | bridge | 5 | 38.5k | 28 s | $0.040 | 3/3 | 16.1k |
| Zed Theme Builder | browser | 8 | 39.8k | 21 s | $0.035 | 3/3 | 41.4k |
| | bridge | 7 | 60.7k | 34 s | $0.071 | 3/3 | 9.8k |
| ReUI Merchant dashboard | browser | 14 | 234.6k | 36 s | $0.119 | 3/3 | 26.1k |
| | bridge | 7 | 58.4k | 29 s | $0.063 | 3/3 | 7.2k |

- **Where the bridge did best:** ReUI and Intercom (4.0 times fewer tokens each).
- **Where it did worse than browser tools:** Zed (1.5 times more tokens, 13 s slower) and shadcn/ui (9% more tokens). On Zed the model needs three or four attempts to open a colour picker whose trigger has no name.
- **Time is not uniform.** On OpenRouter the bridge was 2 s slower than browser tools. That page has more than twenty closed filter groups, and when a step names a control nearly right the bridge looks behind them for an exact match before it accepts the near one.

## What changed between the two runs

The first run failed twice and showed the bridge telling the model it had failed when it had not. Ten pull requests followed (#8 to #17). What they changed, in the order it mattered on these pages:

- **Success reported as failure.** A tab or a section with no linked panel, a Select chosen in one step, and a native `<dialog>` all worked on the page and were reported as failed. The control's own state now decides.
- **Side effects of looking behind closed places.** A read-only `query({closed: true})` closed an open popup, which caused one of the two failures. The bridge now stays inside an open popup, and does not leave a panel that holds typed text.
- **Success reported without proof.** A value the app reverted a moment later still passed. Each write is now checked again after the page settles, and values set earlier are read again before a press.
- **Waiting.** One eight-step call spent most of its 4.2 s waiting on an idle page; it now takes about 2.2 s.
- **Nearly right names.** `"Euro"` for an option called "EUR — Euro", a search field that has only a placeholder, `Menu > Item` for a closed menu. These are accepted when exactly one thing fits and no exact match exists anywhere the bridge can look.

Three rounds of independent review of those changes found further defects, including ways the new rules themselves were wrong; the fixes for those are in the same series.

## What still costs calls

In the second run the bridge arm sent 35 `act` steps that failed, over 30 runs (a run made part-way through the fixes had 42). Most are the model naming something the page does not have:

| Why the step failed | Steps | Example |
| --- | --- | --- |
| A control named by its purpose when its label is something else | 8 | `Sort` for a Select whose only label is its current value, "Newest first" |
| A place that is a page heading, not a section or tab | 6 | `Locations > Region` |
| Different words, or the wrong kind of control | 6 | `Dark mode: setChecked` where the page has three theme buttons; `"Lowest pricing"` for "Pricing: Low to High" |
| `press` on a collapsible section; a trigger with no name | 6 | `Comments & Docs: press`; the colour swatch on Zed |
| A menu item addressed without its menu; closing a menu by a button it does not have | 6 | `Vendor shipments: setChecked`; `Display options: press "Close"` |
| An `expect` the bridge reads differently | 2 | `expect "Euro"` on "EUR — Euro"; `expect false` on a collapsed section, whose state `expect` does not read |
| `snapshot` sent as a step | 1 | |

After each of these the model reads the page and sends the call again, which is where the extra calls and tokens go.

## Method

- **Pages and tasks.** Ten site modules in [`benchmarks/agent/sites`](../benchmarks/agent/sites). Each has the page, a task in a person's words with 4 to 7 changes of state, a check that reads the end state from the DOM, and a golden `act` input that proves the bridge can do the task. Base UI was confirmed on each page from its DOM and scripts with `sites/probe.mjs`.
- **Arms.** `browser`: an accessibility snapshot with refs, click, type and press, the same tools as the first benchmark. `bridge`: the bridge built from this repo and injected into the page, with its three tools. Both arms get the same prompt, model and rules, and run side by side.
- **Rules.** The first benchmark allows one command and nothing else. Under that rule the browser agent could not read a snapshot over 30 KB: runs that obeyed gave up after two or three calls, and runs that broke it to use `grep` succeeded. A run under those rules scored 22 of 30 for browser tools and 29 of 30 for the bridge; it is kept in [`results/2026-12-02-sites-strict-rules`](../benchmarks/agent/results/2026-12-02-sites-strict-rules) and is not reported above. In the two runs reported above, both arms were told they may pipe the tool's output through `grep`, `head`, `tail` or `sed`.
- **Safety.** Public pages only. Only GET and HEAD requests leave the browser, so no run can submit a form, sign in or change anything on a site. A run stops if it leaves the site's origin.
- **Runs.** Both on 2 December 2026 with `claude-sonnet-5-5`, three rounds, a stripped environment and an empty Claude Code configuration directory, as in the first benchmark. Before the fixes: commit `e194fd3`, results in [`results/2026-12-02-sites`](../benchmarks/agent/results/2026-12-02-sites). After: commit `d951b33`, results in [`results/2026-12-02-sites-after`](../benchmarks/agent/results/2026-12-02-sites-after). The logs hold timings and sizes, not page content. Two more runs were made part-way through the fixes to see what still failed; they guided the later fixes and are not reported.

```sh
cd benchmarks/agent
env -i PATH="$PATH" HOME="$HOME" ANTHROPIC_BASE_URL="$ANTHROPIC_BASE_URL" ANTHROPIC_AUTH_TOKEN="$ANTHROPIC_AUTH_TOKEN" \
  CLAUDE_CONFIG_DIR="$(mktemp -d)" node sites/bench.mjs sites/intercom-pricing.mjs --runs 3 --headless
```

## What the bridge still cannot do on these pages

Each of these was reproduced on the page and is recorded in its module under `limits`. The tasks avoid them.

- **Multi-select filter comboboxes** (Workers AI catalog): they open, but no option can be chosen.
- **Sliders** (Intercom's conversation volume, Zed's hue): not listed at all.
- **A field whose value is a draft** (Zed's hex colour): the bridge writes it, and the page does not apply it without a key press the bridge does not send.
- **Two controls whose names overlap** (Cal.com: "Teams" and two "Unlimited sub-teams" triggers): the step needs a ref.
- **A control behind an open menu** (ReUI): refused until the menu is closed. This is the guard working, and it costs a call.

Ten of the seventeen limits recorded before the fixes are gone.

## Caveats

- **The second run is not an independent test of the fixes.** The fixes were written from what went wrong on these ten pages, and the near-match rules from the failed steps of a run on them. The gain on pages the bridge has not seen is unknown and is likely smaller.
- Tasks were chosen among those the bridge can complete. A task picked at random on these pages would often hit one of the limits above.
- Three rounds on one model on one day. Live sites change, so a rerun may differ, and a page may stop supporting its task.
- The browser arm is a strong one: an agent that filters snapshots with shell tools. Against an agent that reads full snapshots the gap would be larger. That was not measured.
- Time includes the model's thinking and depends on the machine and the network.
