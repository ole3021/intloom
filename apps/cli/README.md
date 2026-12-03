# IntLoom CLI

The CLI checks and builds Loom packages with Compiler, and runs built or installed Looms with Kernel. The current checkout implements the `0.6` contract; a local build is not evidence that this CLI version has been published. See [implementation status](../../docs/loom-authoring/references/status.md) before choosing installed tools.

## Check and build

```sh
intloom check ./my-loom
intloom build ./my-loom
intloom check ./my-loom --json
```

The directory defaults to the current working directory. Relative paths are resolved from where you invoke the command. Quote paths containing spaces; use `--` before a directory beginning with `-`, for example `intloom check --json -- '-my-loom'`.

Check leaves `dist/` unchanged. A successful build replaces it with a standalone npm package. See the [Compiler contract](../../packages/compiler/README.md) for inspection behavior and output layout. With a project-local CLI dependency, invoke your package's scripts, such as `bun run typecheck` and `bun run build`; the bare `intloom` command requires the executable on `PATH`.

Text output reports `Checked <absolute project path>` or `Built <absolute output path>`. Compiler issues go to stderr in their original order, with absolute file locations when known and a separate `Hint:` for suggestions.

## Run a Loom

Run uses Kernel's macOS and Linux runtime. Choose an existing build explicitly:

```sh
intloom run ./my-loom/dist --input '{"nickname":"Ada"}'
```

Or select an npm-installed package:

```sh
intloom run --package @example/welcome-loom --input '{"nickname":"Ada"}'
intloom run --package @example/project-loom --project ./my-project --input-file input.json
```

The package form uses Kernel's [discovery and project dependency rules](../../docs/loom-authoring/references/runtime.md#package-discovery-and-dependencies). Global packages are located using `npm root -g`. If that directory does not exist, `--project` can still select an enabled, locally installed Loom. An explicit `--global-modules-dir` must point to a readable modules directory. The directory form selects a standalone local build. Run does not build source, install packages or publish anything.

| Option | Meaning |
| --- | --- |
| `--package NAME` | Select an installed package instead of a build directory |
| `--project DIR` | Select a project for `--package` |
| `--global-modules-dir DIR` | Override the npm global modules directory |
| `--input JSON` | Supply a JSON value, preserving its type |
| `--input-file FILE` | Read JSON from a UTF-8 file; `-` reads stdin |
| `--work-dir DIR` | Select a standalone Loom's business working directory; cannot be combined with `--project` |
| `--data-dir DIR` | Select the Kernel data directory; the default is `~/.intloom` |
| `--model PROVIDER/MODEL` | Override the default model for this invocation |
| `--thinking-low-model PROVIDER/MODEL` | Override the model for Agents declaring low thinking |
| `--thinking-medium-model PROVIDER/MODEL` | Override the model for Agents declaring medium thinking |
| `--thinking-high-model PROVIDER/MODEL` | Override the model for Agents declaring high thinking |
| `--env NAME` | Pass a named host environment variable to Code; repeat for multiple variables |
| `--json` | Write the complete Run result as JSON |

Choose at most one input option. Omission supplies `{}`; a Loom may reject that input. JSON strings, numbers, arrays and other JSON values are passed without wrapping them in a `prompt` object. Files and stdin must contain valid UTF-8. The CLI rejects invalid encoding or malformed JSON before opening the Kernel data directory; valid JSON may still fail the Loom's input schema. Relative CLI paths resolve against the caller's working directory. Paths inside a JSON business input follow that Loom's contract; the CLI does not rewrite them.

Agent runs need a model for their declared purpose: `--model` selects the default, while the three `--thinking-*-model` options select low, medium and high thinking models. These options choose models; they do not change an Agent's thinking level. Unspecified purposes inherit saved Kernel settings. Thinking purposes do not fall back to the default model. For example, `intloom run ./my-loom/dist --thinking-high-model openai/gpt-4o --input-file input.json` configures an Agent that declares high thinking.

Set the provider's required credentials in the process environment. The CLI does not load `.env` automatically. Code-only runs need no model. Model overrides are not saved. See [Kernel settings](../../packages/kernel/README.md#settings-and-directories) for inheritance and working-directory rules.

Code workers receive Kernel's baseline environment and any variables explicitly selected with `--env`. For example, `--env SERVICE_API_KEY` passes the existing host variable. A missing variable or a `NAME=value` argument is an input error; the diagnostic does not print the supplied value. Model provider credentials normally stay in the host process and do not need `--env`.

The CLI follows the Run until its result is ready. An interactive terminal can answer text, confirmation, single-choice and multiple-choice questions. Use a JSON argument or input file for a Run that may ask questions; `--input-file -` consumes stdin for JSON and cannot also collect answers. If a Run needs an answer without an available interactive terminal, the CLI cancels it and exits 1. Ctrl-C and SIGTERM request cancellation, wait for cleanup, and exit 130 and 143 respectively. Run records remain in the selected data directory; the CLI does not clear them after execution. Desktop integration and CLI history/continuation commands are not available.

Each data directory allows one active scheduling host. Two concurrent CLI runs cannot share the same `--data-dir`, including the default `~/.intloom`; the second reports that the directory is occupied. Run them sequentially, or choose separate data directories with separate settings, Store and history. The CLI does not provide a shared daemon or queue.

Text mode writes the business value to stdout. The Run ID, technical status and file paths go to stderr in both output modes. Confirmed file writes appear as `Delivered: <path>`; available declared artifacts appear as `Output <name>: <path>`, including when Code returns no value. A technical success does not certify business quality: inspect the value and delivered files, especially model-generated content.

Human error output includes an available underlying cause message, such as a missing file's path, followed by guidance and validation issues. It does not dump error stacks or arbitrary diagnostic details. JSON mode preserves Kernel's complete result.

## JSON, help and exit codes

For a valid `check` or `build` operation, `--json` writes one object to stdout:

```json
{"command":"check","projectDir":"/absolute/my-loom","result":{"passed":true}}
```

`result` is the unmodified Compiler result, including its issues on failure. An issue's relative `file` is resolved against `projectDir`. An unexpected command failure instead returns `error: { "code": "CLI_ERROR", "message": "..." }` in place of `result`.

For a completed Run, JSON output is `{ "command": "run", "result": RunResult }`. The result retains the technical conclusion, business value and file receipts; see [Kernel results](../../packages/kernel/README.md#reading-history-and-results). Before a Run result is available, JSON failures use `{ "command": "run", "error": { "code": "CLI_ERROR", "message": "..." } }`. Invalid UTF-8, malformed JSON and invalid `--env` selections use `INPUT_ERROR` and exit 2. Argument-parsing errors instead produce a usage error on stderr and exit 2, even when `--json` is present. Help and version output are text.

| Exit code | Meaning |
| --- | --- |
| `0` | Check/build succeeded, or the Run succeeded without a Workflow business error or incomplete declared outputs |
| `1` | Check/build or Run failed; a Workflow business error or incomplete declared outputs also exits 1 |
| `2` | Unsupported command, invalid arguments, invalid input encoding or JSON, or an invalid environment variable selection |
| `130` / `143` | Run cancelled by SIGINT / SIGTERM |

Use `intloom --help`, `intloom help run`, `intloom check --help` or `intloom --version`. Help and version do not load Compiler or Kernel.

## Development and maintenance

From the repository root:

```sh
bun run build:dev
intloom-dev --help
intloom-dev check examples/hello-loom
intloom-dev build examples/hello-loom
intloom-dev run examples/hello-loom/dist --input '{"nickname":"Ada"}'
```

The global development launcher preserves the caller's working directory and points to this checkout. The `intloom` npm launcher delegates to the matching `@intloom/cli` version. See [development and verification](../../docs/maintainers/development.md).

`src/bin.ts` connects process I/O to `src/command.ts`, which owns argument parsing, author commands and diagnostics. `src/run.ts` adapts the Kernel service to terminal input, questions, cancellation and results. Compiler owns preparation; Kernel owns execution and persistent facts. Both are direct CLI dependencies. Looms declare their own runtime and public-declaration dependencies, including SDK when referenced; installing the CLI does not supply a Loom's missing dependencies.

Package tests cover command parsing, the development launcher and real Kernel runs, including inputs, questions, cancellation and result reporting. Root archive-consumer checks install the launcher and its dependencies independently. Keep those checks distinct from real provider or business-quality verification.
