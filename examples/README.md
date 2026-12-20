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
for name in hello-loom meeting-notes trip-planner-simple trip-planner
do
  bun run --cwd "examples/$name" typecheck && bun run --cwd "examples/$name" build || exit 1
done
```

A successful build's `dist/` can be packed and installed independently. The [Kernel library](../packages/kernel/README.md#code-runs) loads these Looms directly from that directory. Both Trip Planner examples use the `default` model. Meeting Notes uses `default` for writing and `reasoning` for analysis and review. Configure both purposes, even if they use the same model.

After building the CLI, run `node --test test/e2e/npm/authoring.test.mjs` to build, pack and execute all four examples through the installed CLI and Kernel. This check uses scripted weather and model responses. See [test scope](../docs/maintainers/development.md#test-scope) for focused unit tests and live-provider checks.
