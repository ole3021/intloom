# Implementation status

This reference covers Intloom CLI and Kernel `0.9.2` with SDK and Compiler `0.9.1`. Check the actual installation before choosing an API. Framework packages and Looms have independent versions.

## Compatibility

| Boundary | Supported contract |
| --- | --- |
| CLI | macOS or Linux, Node.js 26.4.0 or later. The CLI brings Compiler and Kernel. |
| Source and build | `loomProtocol: "0.8"` in `loom.yaml` and `loom.json`, artifact format `5`. Rebuild artifacts in earlier formats. |
| Default entry | `defaultEntry` requires Intloom 0.9.1 or later for builds, previews and Runs. Existing format `5` builds still work without this field. |
| Local service | Operations protocol `0.18`, control protocol `1`. See [version compatibility](https://intloom.ai/docs/reference/versions) before switching data directories. |
| Trust | Checks load modules. Local Runs can access files and commands without a sandbox or per-operation prompts. |

## Supported paths

- **Code** can run without a model. Use the [quickstart](quickstart.md) for a standalone entry and [verification](verification.md#test-a-project-only-loom) for a project-only Loom with two operations sharing data.
- **[Public web research](code.md#public-web-research)** is available through Code and same-Loom Code tools. Search and reading require a configured host provider.
- **Agent** accepts a nonblank prompt. Configure every model purpose used by the selected entry, including conditional branches and loops. Tools belong to the same Loom. Only selected Skill instructions load automatically. A structured result permits one format correction by default.
- **Workflow** supports sequential Steps, Maps, forward routes, durable questions, same-Loom child Workflows, sequential `forEach` and bounded `repeat`. A child shares the Run. A Workflow returns validated JSON.
- **Delivery** requires checking the business value and file receipts separately. Even a completed Run can decline to produce a file. A failed Run can already have delivered files.

## Examples and limits

The public packages `@intloom/hello-loom` and `@intloom/meeting-notes` demonstrate a greeting and a reviewed document. Meeting Notes requires `default` and `reasoning`. The private Trip Planner Simple and Trip Planner examples show text generation and structured results with a Skill and Code tool. See the [verification scope](https://intloom.ai/docs/maintainers/development#test-scope) for simulated services and model replies.

Cross-Loom calls, concurrent loops, automatic model failover, conversational Runs, Studio Run integration, manual per-Loom data clearing and CLI publication are unavailable. Report any missing support before promising a runnable package.
