# Real sites: four ways to do ten tasks

The [first benchmark](benchmark.md) ran on a settings screen built for it. This one runs on ten public pages of sites that use Base UI in production, with the bridge injected into the page and nothing on the site changed.

Each task was given to Claude Sonnet 5.5 through Claude Code in four ways, three times each, on 2 December 2026.

| | What the agent has |
| --- | --- |
| **1. Browser tools, whole page in context** | An accessibility snapshot with refs, click, type and press, called directly. Every answer is the whole page and all of it goes into the model's context. This is how an agent with Playwright MCP works. |
| **2. Browser tools, filtered with grep** | The same tools as one shell command. The agent pipes each answer through `grep` and reads only the lines it asks for. |
| **3. The bridge** | `snapshot`, `query` and `act`. |
| **4. The bridge and browser tools** | Both sets, told to try the bridge first. |

## Result

Totals are sums of the per-page medians.

| | 1. Whole page | 2. Grep | 3. Bridge | 4. Both |
| --- | --- | --- | --- | --- |
| Runs correct | 26 of 30 | 28 of 30 | 28 of 30 | 27 of 30 |
| Tool calls | 79 | 95 | 51 | 46 |
| Text the model read | 2.88M characters | 126.8k | 79.8k | 187.3k |
| Tokens | 4.33M | 754.0k | 390.1k | 470.1k |
| Time | 208 s | 238 s | 193 s | 171 s |
| Cost | $4.87 | $0.57 | $0.46 | $0.50 |

- **Against the agent most people run (1), the bridge used 11 times fewer tokens and cost 11 times less.** That agent needs few calls, because every answer already holds the page, and pays for the page each time.
- **Against a careful agent that filters (2), the bridge took 46% fewer calls and 48% fewer tokens, 19% less time, and cost 21% less.** It used fewer tokens on nine of the ten pages. The same agent on the same pages varies by about 12% between runs, so the cost and time differences here are not large.
- **Both together (4) was the fastest and cost about what the bridge alone does.** The agent stayed with the bridge in 24 of 30 runs. It fell back to browser tools in every round on two pages, reading the whole page once each time: on ReUI that cost 28% more tokens than the bridge alone, and on Zed more than twice as many.
- **No variant was correct in every run.** Eight runs ended with the task not fully done, all on two pages whose tasks end with "leave … open" about something that starts closed: the agent did not open it. That happened with every variant. Three more runs, all of agents that call tools directly (1 and 4), ended without the `done` call and were not checked; in the two where the end state was recorded, the page was right.

This is a much smaller gain than on the settings screen, where the bridge took 2 calls against 17. On a page it has not seen, the model's first call often names something that is not there, and the bridge takes 3 to 8 calls per task. [What still costs calls](#what-still-costs-calls) lists why.

## Per page

Medians of three rounds. "Page" is the size of what the variant sees at the start: the accessibility snapshot, or the bridge's `snapshot()`.

| Page | Variant | Calls | Tokens | Time | Cost | Correct | Page |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Cloudflare Workers AI model catalog | 1 whole page | 7 | 718.6k | 21 s | $1.008 | 3/3 | 146.6k |
| | 2 grep | 8 | 59.8k | 18 s | $0.056 | 3/3 | 146.6k |
| | 3 bridge | 6 | 36.3k | 15 s | $0.042 | 3/3 | 11.3k |
| | 4 both | 4 | 42.1k | 13 s | $0.048 | 3/3 | 11.3k |
| Cloudflare Status, Locations | 1 whole page | 8 | 697.5k | 22 s | $0.611 | 3/3 | 119.6k |
| | 2 grep | 9 | 54.6k | 20 s | $0.044 | 3/3 | 119.6k |
| | 3 bridge | 4 | 26.8k | 14 s | $0.030 | 3/3 | 10.7k |
| | 4 both | 3 | 16.7k | 12 s | $0.016 | 2/3 | 10.7k |
| Claude Code docs (Mintlify) | 1 whole page | 7 | 250.0k | 15 s | $0.319 | 3/3 | 35.1k |
| | 2 grep | 8 | 43.8k | 19 s | $0.039 | 3/3 | 35.1k |
| | 3 bridge | 5 | 30.7k | 15 s | $0.035 | 3/3 | 5.1k |
| | 4 both | 3 | 21.7k | 10 s | $0.023 | 2/3 | 5.1k |
| Perplexity API docs (Mintlify) | 1 whole page | 7 | 324.2k | 18 s | $0.480 | 3/3 | 41.5k |
| | 2 grep | 11 | 87.6k | 29 s | $0.072 | 3/3 | 41.5k |
| | 3 bridge | 4 | 23.3k | 16 s | $0.034 | 3/3 | 2.7k |
| | 4 both | 4 | 24.3k | 16 s | $0.021 | 3/3 | 2.7k |
| Cal.com pricing | 1 whole page | 6 | 315.0k | 20 s | $0.527 | 3/3 | 56.1k |
| | 2 grep | 8 | 59.1k | 27 s | $0.052 | 1/3 | 56.1k |
| | 3 bridge | 4 | 40.1k | 17 s | $0.049 | 1/3 | 10.2k |
| | 4 both | 3 | 28.2k | 11 s | $0.033 | 3/3 | 10.2k |
| shadcn/ui Base UI preview | 1 whole page | 10 | 294.3k | 28 s | $0.494 | 3/3 | 39.6k |
| | 2 grep | 9 | 49.3k | 21 s | $0.041 | 3/3 | 39.6k |
| | 3 bridge | 5 | 31.3k | 16 s | $0.038 | 3/3 | 10.7k |
| | 4 both | 5 | 32.4k | 19 s | $0.027 | 3/3 | 10.7k |
| Intercom pricing | 1 whole page | 7 | 474.6k | 20 s | $0.405 | 2/3 | 57.6k |
| | 2 grep | 10 | 102.7k | 30 s | $0.072 | 3/3 | 57.6k |
| | 3 bridge | 3 | 29.8k | 12 s | $0.044 | 3/3 | 6.4k |
| | 4 both | 5 | 33.1k | 13 s | $0.033 | 3/3 | 6.4k |
| OpenRouter models | 1 whole page | 7 | 182.8k | 15 s | $0.199 | 3/3 | 50.9k |
| | 2 grep | 10 | 51.4k | 21 s | $0.049 | 3/3 | 50.0k |
| | 3 bridge | 5 | 38.6k | 28 s | $0.038 | 3/3 | 16.2k |
| | 4 both | 5 | 32.6k | 25 s | $0.020 | 3/3 | 16.2k |
| Zed Theme Builder | 1 whole page | 8 | 415.7k | 20 s | $0.294 | 3/3 | 41.4k |
| | 2 grep | 8 | 42.3k | 21 s | $0.035 | 3/3 | 41.4k |
| | 3 bridge | 7 | 68.0k | 37 s | $0.076 | 3/3 | 9.9k |
| | 4 both | 7 | 155.8k | 32 s | $0.190 | 3/3 | 9.9k |
| ReUI Merchant dashboard | 1 whole page | 12 | 660.6k | 30 s | $0.535 | 0/3 | 26.1k |
| | 2 grep | 14 | 203.4k | 31 s | $0.114 | 3/3 | 26.1k |
| | 3 bridge | 8 | 65.1k | 24 s | $0.070 | 3/3 | 7.3k |
| | 4 both | 7 | 83.3k | 20 s | $0.087 | 2/3 | 7.3k |

- **Where the bridge did best:** Intercom and Perplexity (3.4 and 3.8 times fewer tokens than the filtering agent) and ReUI (3.1 times).
- **Where it did worse than the filtering agent:** Zed, with 1.6 times the tokens and 16 s more. The colour swatch the task has to open has no name, so the model needs several attempts and a snapshot to find it by ref.
- **Where it was slower:** OpenRouter, by 7 s. That page has more than twenty closed filter sections, and when a step names a control nearly right the bridge looks behind them for an exact match before it accepts the near one.

## What these runs found in the bridge

A first run of all four variants, one commit earlier, found three defects. The test suite and the no-model check of each page had passed with all three present.

- **A failed step left Cal.com's header menu open.** A step that named nothing walked into the site's NavigationMenu looking for it and could not put the menu back. The menu covered the page, the agent's next call failed, and it took four more calls to recover in two rounds of three. A NavigationMenu is now opened only by an explicit step.
- **The error after a failed step repeated the page.** On OpenRouter, opening a filter section re-renders the model list, so the error listed the same row buttons once per closed section. In two rounds the agent fixed the failed step and stopped before the last part of its task. The error now lists only what a section adds.
- **`expect` on the row text of a menu had stopped working**, which cost one round of three on the settings screen.

They were fixed in pull request #31, and variants 2, 3 and 4 were run again; the tables above are that second run. Variant 1 does not use the bridge and was not run again.

| Run of the bridge | Commit | Correct | Calls | Tokens | Time |
| --- | --- | --- | --- | --- | --- |
| Before any fixes | `e194fd3` | 28 of 30 | 52 | 419.9k | 229 s |
| After the first fix series | `d951b33` | 30 of 30 | 48 | 387.0k | 201 s |
| Four variants, first run | `94b51b0` | 28 of 30 | 48 | 409.6k | 190 s |
| Four variants, second run | `422af8b` | 28 of 30 | 51 | 390.1k | 193 s |

The four runs are within the variation between runs of one agent on these pages. What changed between the second and the last two is what the bridge handles and how it fails, not how many calls a task takes: more component drivers, links, and the fixes that two more rounds of independent review led to.

## What still costs calls

In the second run the bridge was sent 83 `act` calls over 30 runs, and 37 stopped at a failed step. Most are the model naming something the page does not have:

| Why the step failed | Calls | Example |
| --- | --- | --- |
| A name the page does not have | 20 | `Sort` for a Select whose only label is its current value |
| A place that is not a section or tab of the page | 6 | `Locations > Region`, where Locations is a page heading |
| A name that fits more than one component | 4 | `Select language`, twice on the page |
| An action that kind of component does not take | 3 | `setChecked` on a button |
| An `expect` that did not hold | 3 | `expect true` on a popover the agent had not opened |
| A button its owner does not have | 1 | `Display options: press "Close"` |

After each of these the model reads the error or the page and sends the rest, which is where the extra calls and tokens go.

## Method

- **Pages and tasks.** Ten site modules in [`benchmarks/agent/sites`](../benchmarks/agent/sites). Each has the page, a task in a person's words with 4 to 7 changes of state, a check that reads the end state from the DOM, and a golden `act` input that proves the bridge can do the task. Base UI was confirmed on each page from its DOM and scripts with `sites/probe.mjs`.
- **Variant 1** gets the browser tools as MCP tools and no shell, so nothing can be filtered. Claude Code replaces a large MCP result with a 2 KB preview by default (a 64 KB one already is); the tools ask it not to, which it honours. Without that request this agent cannot work on most of these pages at all.
- **Variant 2** gets them as one shell command. Claude Code cuts a command's output over about 30 KB to a 2 KB preview, so this agent, and the bridge's in variant 3, are told they may pipe a tool's output through `grep`, `head`, `tail` or `sed`.
- **Variant 4** gets the bridge's tools and variant 1's, as MCP tools, with one sentence of guidance: try the page's own tools first, use the browser tools when they cannot do something.
- **Correct** means the agent called `done` and the check passed. Since the second run, the end state is also recorded when the agent never calls `done`.
- **Safety.** Public pages only. Only GET and HEAD requests leave the browser, so no run can submit a form, sign in or change anything on a site. A run stops if it leaves the site's origin.
- **Runs.** `claude-sonnet-5-5`, three rounds, the variants of a round side by side, a stripped environment and an empty Claude Code configuration directory. First run: the bridge at `94b51b0`, results in [`results/2026-12-02-sites-four-arms`](../benchmarks/agent/results/2026-12-02-sites-four-arms). Second run: the bridge at `422af8b`, results in [`results/2026-12-02-sites-four-arms-rerun`](../benchmarks/agent/results/2026-12-02-sites-four-arms-rerun). Each `results.json` records the commit of the benchmark branch it ran from, which is the bridge commit plus the benchmark's own changes. The logs hold timings and sizes, not page content. The two earlier runs of variants 2 and 3 are in [`results/2026-12-02-sites`](../benchmarks/agent/results/2026-12-02-sites) and [`results/2026-12-02-sites-after`](../benchmarks/agent/results/2026-12-02-sites-after).

```sh
cd benchmarks/agent
env -i PATH="$PATH" HOME="$HOME" ANTHROPIC_BASE_URL="$ANTHROPIC_BASE_URL" ANTHROPIC_AUTH_TOKEN="$ANTHROPIC_AUTH_TOKEN" \
  CLAUDE_CONFIG_DIR="$(mktemp -d)" node sites/bench.mjs sites/intercom-pricing.mjs --runs 3 --headless \
  --arms browser-full,browser,bridge,hybrid
```

One run of variant 1 costs $0.20 to $1.00. Three rounds of it on ten pages cost about $14, and of the other three variants together about $5.

## What the bridge still cannot do on these pages

Each of these was reproduced on the page and is recorded in its module under `limits`. The tasks avoid them.

- **Two controls whose names overlap** (Cal.com: "Teams" and two "Unlimited sub-teams" triggers): the step needs a ref.
- **A field whose value is a draft** (Zed's hex colour): the bridge writes it, and the page does not apply it without a key press the bridge does not send.
- **A dialog whose trigger is disabled** (Zed's Export on an unedited theme): reported as taking no actions.
- **A control behind an open menu** (ReUI): refused until the menu is closed. This is the guard working, and it costs a call.

## Caveats

- **These runs are not an independent test of the bridge.** Its fixes were written from what went wrong on these ten pages. The gain on pages it has not seen is unknown and is likely smaller.
- Tasks were chosen among those the bridge can complete. A task picked at random on these pages would often hit one of the limits above.
- Three rounds on one model on one day. Live sites change, so a rerun may differ, and a page may stop supporting its task.
- Variants 1 and 4 call tools directly, variants 2 and 3 through a shell command. The agents that call tools directly sometimes ended without `done`, and missed the last part of one task in every round; the others did not. That may be the harness more than the tools.
- No variant uses screenshots. An agent that works from what the screen looks like was not measured.
- Time includes the model's thinking and depends on the machine and the network.
