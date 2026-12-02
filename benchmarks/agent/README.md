# Agent benchmark

This React port of UI SDK’s agent benchmark gives the same project settings task
to four arms that start together and run side by side, as upstream's do. Base UI
and UI SDK each have a browser-tool arm and an agent-tool arm. The Base UI agent
arm uses `base-ui-agent-bridge`. The benchmark records correctness, tool calls,
text read, time, tokens, and cost.

From the repository root, install the dependencies and run the headless smoke
check with Playwright Chromium already installed. Smoke opens every arm and
checks its tool server without starting an LLM. The Base UI agent arm also
replays the golden settings call and checks that it saves exactly once with the
requested settings.

```sh
bun install
cd benchmarks/agent
bun run smoke
```

The full benchmark requires a signed-in Claude Code CLI. **It starts Claude
Code agents and costs money.** Results and tool-call logs go to the directory
printed at the end.

```sh
bun run bench --framework react --headless
```

The agents inherit the environment of the process that starts them, including a
personal Claude Code configuration, which changes the token counts. The
[report](../../docs/benchmark.md) gives the exact command used for the published
runs, with a stripped environment and an empty configuration directory, and the
results are in [`results`](results).

See [UPSTREAM.md](UPSTREAM.md) for the source and port changes.

## Public site runs

The site runner gives the same task to a browser-tool arm and an injected bridge
arm in separate browsers. Each pair runs side by side. The output includes
median measurements per site and arm, individual results in `results.json`,
and tool-call logs.

From `benchmarks/agent`, with Claude Code, Bun, and Playwright Chromium installed:

```sh
node sites/bench.mjs sites/example-base-ui-docs.mjs --runs 1 --headless
```

Both arms may pipe the tool's output through `grep`, `head`, `tail` or `sed`:
Claude Code cuts an output over about 30 KB to a 2 KB preview, and a real page's
accessibility snapshot is larger. The table shows the text the tools returned
and the text the model saw.

Pass more module paths to run sites in sequence. The defaults are one round
and `sonnet`. Use `--out <dir>` to choose an output directory.

Use public pages and tasks that change client-side state only. The agents
must never sign in, sign up, accept terms, start checkout, or submit forms.
The network guard allows GET, HEAD, and only the read-only POST endpoints
listed by the module. Each run stops if it tries to navigate off site.

`results.json` includes the starting snapshot size for each arm. Check
`usageReported` when interpreting zero token or cost totals for stopped runs.
`calls.jsonl` records timing, tool arguments, and result size. It redacts
arguments that can contain copied page text. `calls.full.jsonl` includes the
original arguments and result text and is ignored by Git. Keep third-party page
content out of the repository.
