# Examples

These examples use the IntLoom `0.6.0` framework and declaration format `0.6`. Their READMEs describe what users supply and receive. The [Loom authoring reference](../docs/loom-authoring/README.md) and [authoring skill](../docs/loom-authoring/SKILL.md) cover definitions and tools.

Read [implementation status](../docs/loom-authoring/references/status.md) before adding capabilities to an example.

| Package | Demonstrates |
| --- | --- |
| [Hello Loom](hello-loom/README.md) | `0.6` Code definition, custom nickname input, local weather/time and a string response |
| [Meeting Notes](meeting-notes/README.md) | `0.6` flat Workflow with structured analysis, drafting, review and non-overwriting Markdown delivery |
| [Trip Planner Simple](trip-planner-simple/README.md) | An Agent as the public entry, accepting a prompt and returning a text suggestion |
| [Trip Planner](trip-planner/README.md) | Agent Skills, a Code tool that reads a packaged reference, and a structured itinerary |

From the repository root:

```sh
bun install --frozen-lockfile
bun run build --filter=@intloom/cli
bun install --frozen-lockfile
bun run --cwd examples/hello-loom typecheck
bun run --cwd examples/hello-loom build
bun run --cwd examples/meeting-notes typecheck
bun run --cwd examples/meeting-notes build
bun run --cwd examples/trip-planner-simple typecheck
bun run --cwd examples/trip-planner-simple build
bun run --cwd examples/trip-planner typecheck
bun run --cwd examples/trip-planner build
```

A successful build's `dist/` can be packed and installed independently. The [Kernel library](../packages/kernel/README.md#code-runs) loads these Looms directly from that directory. Meeting Notes and both Trip Planner examples require a configured model.

The archive-consumer test checks declarations and executes the examples in Kernel. The model-backed examples use offline scripted responses in that test, not a live provider.
