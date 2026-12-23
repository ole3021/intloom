# Tests

- `engineering/`: checks for the workspace and retained release tooling.
- `e2e/npm/`: independent archive installation, Loom upgrades, declaration and persistence checks, and real Kernel execution of Hello, both Trip Planner examples, Meeting Notes and a project-only Loom fixture. Checks connect business results with persisted Run, Execution, Step, tool and Storage records. Model responses are scripted.
- `integration/`: Meeting Notes builds a fresh Loom and runs it through Kernel with scripted responses. A loopback provider checks the requested reasoning effort against the Step preview and persisted receipts. The adapter tests check delivery, recovery and cancellation. The [Hello tests](../examples/hello-loom/test/hello.test.mjs) use controlled time and weather without a Kernel Run.
- `live/agent-examples.mjs`: opt-in, billable provider checks against the built examples. These run separately from `bun run verify`.

Package-owned tests live next to their implementation. See [development and verification](../docs/maintainers/development.md) for commands and coverage boundaries.

For Linux container runs of `test:e2e`, use an init process such as `docker run --init`. Recovery tests terminate a detached Kernel and wait for its PID to disappear. A container that leaves orphaned processes as zombies cannot satisfy that check.

The npm fixtures run installs with lifecycle scripts disabled. If npm reports a connection reset, network timeout or temporary DNS failure, they retry the install once within the original two-minute budget. They log the reason and remaining time. Other errors and test failures propagate immediately.

## Compare live Agent results

After `bun run build`, select one model and optionally the cases to run:

```sh
node test/live/agent-examples.mjs zen/deepseek-v4.1-flash
node test/live/agent-examples.mjs minimax-cn/MiniMax-M3 pace dated missing
```

`zen/` uses OpenCode's explicit Chat Completions endpoint with `ZEN_API_KEY`.
`minimax-cn/` uses the installed Mastra model router's native MiniMax China Messages endpoint with `MINIMAX_API_KEY`. Use `minimax-chat/` to compare the same model on MiniMax China's Chat Completions endpoint. The runner reads the selected key from the environment or the repository-root `.env`.

The six cases use synthetic inputs: a low-walking itinerary with a tool round (`pace`), a dated booking without a tool (`dated`), a destination question (`missing`), plain text (`text`), meeting minutes with one Markdown delivery (`minutes`), and non-meeting material with no file (`unrelated`). A full run allows at most 11 HTTP requests per model, including tool rounds and the meeting's optional revision. An extra tool round can exhaust a case's budget before it produces a final candidate.

Each JSON line reports one Kernel Run: HTTP status, final-candidate JSON syntax for structured Agents, persisted Agent completion, and separate business checks. A schema-valid itinerary can still lose a booking; Chinese wording checks are heuristics. The process exits nonzero on a failed case and stops the batch on a transport or HTTP failure. Temporary Kernel data and generated files are removed afterward. Redirect stdout to retain these summaries.

To retain complete business evidence for later review, set an optional output directory:

```sh
INTLOOM_LIVE_RECEIPTS_DIR=/tmp/intloom-live-receipts \
  node test/live/agent-examples.mjs zen/gpt-5.4-mini minutes unrelated
```

Each `<case>-<runId>.json` contains the stdout summary, finalized result, Run record (including Workflow Steps), all Code and Agent Execution records, and the UTF-8 contents of delivered files. This also preserves drafts and review issues when Meeting Notes declines to deliver a file. The temporary Kernel directory is still cleaned up, so use the saved file contents rather than the original temporary paths. No receipts are saved unless the variable is set; HTTP request headers, provider request bodies and environment values are not included.

Read the original synthetic input, drafts, review issues and final content together. A passing heuristic check or a review Agent's `passed` value is not independent proof of semantic correctness: a reviewer can overlook a real omission or report a fact as missing when the draft already contains it. Saving receipts does not change the scenarios, request budgets or exit status checks.
