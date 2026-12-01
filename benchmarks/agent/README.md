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
