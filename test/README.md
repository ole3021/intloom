# Tests

- `engineering/`: checks for the workspace and retained release tooling.
- `e2e/npm/`: independent 0.6.0 archive installation, declaration and persistence checks, and real Kernel execution of Hello, both Trip Planner examples, Meeting Notes and a project Loom fixture. Checks connect business results with persisted RUN, EXE, Step, tool and Storage records. Model responses are scripted, not live.
- `integration/`: the focused Hello checks use controlled time/weather without a Kernel RUN. Meeting Notes builds a fresh Loom and uses the real Kernel Workflow and model adapter with scripted model responses; it is not live-provider or independent archive verification.
- `live/agent-examples.mjs`: opt-in, billable provider checks against the built examples. These run separately from `bun run verify`.

Package-owned tests live next to their implementation. See [development and verification](../docs/maintainers/development.md) for commands and coverage boundaries.

## Compare live Agent results

After `bun run build`, select one model and optionally the cases to run:

```sh
node test/live/agent-examples.mjs zen/deepseek-v4.1-flash
node test/live/agent-examples.mjs minimax-cn/MiniMax-M3 pace dated missing
```

`zen/` uses OpenCode's explicit Chat Completions endpoint with `ZEN_API_KEY`.
`minimax-cn/` uses the installed Mastra model router's native MiniMax China Messages endpoint with `MINIMAX_API_KEY`. Use `minimax-chat/` to compare the same model on MiniMax China's Chat Completions endpoint. The runner reads the selected key from the environment or the repository-root `.env`.

The six cases use synthetic inputs: a low-walking itinerary with a tool round (`pace`), a dated booking without a tool (`dated`), a destination question (`missing`), plain text (`text`), meeting minutes with one Markdown delivery (`minutes`), and non-meeting material with no file (`unrelated`). A full run allows at most 11 HTTP requests per model, including tool rounds and the meeting's optional revision. An extra tool round can exhaust a case's budget before it produces a final candidate.

Each JSON line reports one Kernel RUN: HTTP status, final-candidate JSON syntax for structured Agents, persisted Agent completion, and separate business checks. A schema-valid itinerary can still lose a booking; Chinese wording checks are heuristics. The process exits nonzero on a failed case and stops the batch on a transport or HTTP failure. Only the temporary Kernel data is removed; redirect stdout to retain the receipts.
