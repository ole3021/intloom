# IntLoom CLI

The CLI checks and builds Loom packages with Compiler, and runs built or installed Looms with Kernel. The current checkout implements the `0.6` contract; a local build is not evidence that this CLI version has been published. See [implementation status](../../docs/loom-authoring/references/status.md) before choosing installed tools.

## Check and build

Create a new standalone Code Loom with the installed CLI:

```sh
intloom dev init ./my-greeting --name @example/my-greeting
cd my-greeting
npm install
intloom check
intloom build
intloom run ./dist --input '{"prompt":"Ada"}'
```

`dev init` writes a private source package with a user README, `loom.yaml`, a Code entry and a dependency on the matching SDK. It uses the directory name when `--name` is omitted and refuses existing destinations. It does not install dependencies or start Kernel. With `--json`, success includes `projectDir` and `result.name`. See [independent package verification](../../docs/loom-authoring/references/authoring.md#5-verify-what-will-be-delivered) to test a packed build.

```sh
intloom check ./my-loom
intloom build ./my-loom
intloom check ./my-loom --json
```

The directory defaults to the current working directory. Relative paths are resolved from where you invoke the command. Quote paths containing spaces; use `--` before a directory beginning with `-`, for example `intloom check --json -- '-my-loom'`.

Check leaves `dist/` unchanged. A successful build replaces it with a standalone npm package. See the [Compiler contract](../../packages/compiler/README.md) for inspection behavior and output layout. With a project-local CLI dependency, invoke your package's scripts, such as `bun run typecheck` and `bun run build`; the bare `intloom` command requires the executable on `PATH`.

Text output reports `Checked <absolute project path>` or `Built <absolute output path>`. Compiler issues go to stderr in their original order, with absolute file locations when known and a separate `Hint:` for suggestions.

## Run a Loom

On macOS or Linux, `run` submits to the local Kernel and prints the accepted Run ID. A second CLI can use that ID after the first has exited:

```sh
run_id=$(intloom run ./my-loom/dist --input '{"nickname":"Ada"}')
intloom state "$run_id"
intloom result "$run_id"
```

To run a standalone npm Loom, supply its name or an exact version:

```sh
intloom run @example/welcome-loom --input '{"nickname":"Ada"}'
intloom run @example/welcome-loom@2.0.0 --input '{"nickname":"Ada"}'
```

A bare name uses the installed version without checking the registry. If the package is absent, Kernel asks npm to install the bare name, using npm's configured tag. An exact version authorizes a global install, upgrade or downgrade in the service's selected prefix. The version stays installed after the Run. A broken installation, a load error, or a prefix Kernel cannot match is reported without starting a Run. Existing directories keep their path meaning; use `./name` to unambiguously select a local build.

To select **only an existing installation**, including a project Loom:

```sh
intloom run --package @example/welcome-loom --input '{"nickname":"Ada"}'
intloom run --package @example/project-loom --project ./my-project --input-file input.json
```

The package form uses Kernel's [discovery and project dependency rules](../../docs/loom-authoring/references/runtime.md#package-discovery-and-dependencies). The service discovers global packages using `npm root -g` at startup. A project can still use its own installation when there is no global directory. To select a different global root, start that directory's Kernel with `kernel start --global-modules-dir DIR`. `--package` selects an existing installation.

| Option | Meaning |
| --- | --- |
| `--package NAME` | Select an installed package instead of a build directory |
| `--project DIR` | Select a project for `--package` |
| `--global-modules-dir DIR` | Override the npm global modules directory |
| `--input JSON` | Supply a JSON value, preserving its type |
| `--input-file FILE` | Read JSON from a UTF-8 file; `-` reads stdin |
| `--work-dir DIR` | Select a standalone Loom's business working directory; cannot be combined with `--project` |
| `--data-dir DIR` | Select the Kernel data directory; the default is `~/.intloom` |
| `--env NAME` | Pass a named host environment variable to Code; repeat for multiple variables |
| `--json` | Write `{"command":"run","runId":"…"}` on acceptance |

Choose at most one input option. Omission supplies `{}`; a Loom may reject that input. JSON strings, numbers, arrays and other JSON values are passed without wrapping them in a `prompt` object. Files and stdin must contain valid UTF-8. The CLI rejects invalid encoding or malformed JSON before opening the Kernel data directory; valid JSON may still fail the Loom's input schema. Relative CLI paths resolve against the caller's working directory. Paths inside a JSON business input follow that Loom's contract; the CLI does not rewrite them.

Kernel checks the model purposes required by the whole Loom before accepting a Run. A missing purpose produces an error without a Run ID. Use `intloom config show` to see saved global settings, or select `--project DIR` or `--loom BUILT_DIR` for that scope. `config set` replaces the selected scope; `{}` clears it. For example, to configure the default model just for one standalone build:

```sh
printf '%s\n' '{"default":{"id":"openai/gpt-4o"}}' |
  intloom config set --loom ./my-loom/dist --input-file -
```

Use `config show --effective` for model IDs, capabilities and the scope supplying each value. Add `--project DIR` for that project's view. To inspect a particular build or installed package, use `--loom TARGET`; for an enabled project package add `--project DIR`. The selected Loom's report also includes its actual binding, required and missing model purposes, and the working-directory choice (`project`, `request`, saved `loom`, per-`run`, or `required`). `--work-dir DIR` previews a one-time standalone directory. These reads do not install a package or create a Run. `config set --loom PACKAGE_NAME` saves settings for that standalone npm installation.

The shared service uses saved settings. The old `run --model` and `--thinking-*-model` switches report a migration error. Set provider credentials in the environment that **starts the Kernel**. Code-only Runs need no model. See [Kernel settings](../../packages/kernel/README.md#settings-and-directories) for inheritance and working-directory rules.

Code workers receive Kernel's baseline environment and any variables explicitly selected with `--env`. For example, `--env SERVICE_API_KEY` passes the invoking shell's value to this Run. If that command starts Kernel, the selected names are omitted from the new service's environment. A missing variable or a `NAME=value` argument is an input error; the diagnostic does not print the supplied value. Model provider credentials normally stay in the host process and do not need `--env`.

## Find a Run and answer a question

`intloom runs` lists Runs newest first. Use `--limit N` and `--cursor CURSOR` to page, or `--active` for the Runs scheduled by the current service. `intloom history RUN_ID` reads the Run's complete history in recording order. `state` reads once; `intloom RUN_ID` follows updates and allows interactive answers. Opening a Run, exhausting stdin or pressing Ctrl-C leaves the Run and its questions in place. `intloom` in a terminal lets you select a Loom; a built directory or project can also be opened directly.

At the Loom selection or input prompt, EOF leaves without submitting a Run. At a stop or restart confirmation, EOF keeps the active service running. Ctrl-C interrupts either prompt with exit code `130`.

`intloom answer QUESTION_ID ANSWER` needs only the question ID from `state`. For confirmation use `/true` or `/false`; for a single choice use its stable value, and for multiple choices a JSON array such as `'["rail","walk"]'`. A leading `//` escapes a literal slash. Use `/skip`, `/defer` or `/custom 'your text'` where the question allows it. A deferred or invalid submission keeps the same question ID. Once an answer has been accepted it cannot be replaced. A question in a finished Loom's business output has no such ID.

`intloom cancel RUN_ID` requests cancellation; the final technical conclusion comes from Kernel. After a host crash the new service checks the old worker and its managed command groups. While a group still exists, `result` stays `not-ready`. Once Kernel verifies they all stopped, it settles the Run from its records without executing the Loom. Older Runs or incomplete launch records can remain `not-ready`. Only `intloom resume RUN_ID` retries an eligible Workflow Step, using the original Run ID, package and work directory.

`result` text mode prints the Loom's summary and ordered items or its ordinary text/JSON value. `Location:` resolves a Loom-supplied path against the Run's working directory. `Delivered:` reports a confirmed write, and `Output` a declared path found at finalization. These receipts do not guarantee that the file is still present.

In a terminal, `intloom RUN_ID` offers numbered choices for delivered files Kernel can still read inside the Run's working directory. Enter a number to open one using macOS `open` or Linux `xdg-open` in your desktop session. Press Enter to leave without opening anything. Kernel checks the receipt and resolves the path again when you select it. Moving a file or losing access does not change the recorded Outcome. `intloom result RUN_ID` remains a single read.

## Manage the local Kernel

Run, query and settings commands acquire the same persistent service for their `--data-dir`. `kernel status` only probes; `kernel start` starts or reuses the service. The service stays running when clients exit. `kernel stop` and `kernel restart` list active Runs and ask before cancelling them. In a script use `--force` to agree to cancel **all active Runs of that instance**. A normal stop waits for cleanup. Service operations, Run requests and events use the same loopback HTTP port, without a token or login.

## JSON, help and exit codes

For a valid `check` or `build` operation, `--json` writes one object to stdout:

```json
{"command":"check","projectDir":"/absolute/my-loom","result":{"passed":true}}
```

`result` is the unmodified Compiler result, including its issues on failure. An issue's relative `file` is resolved against `projectDir`. An unexpected command failure instead returns `error: { "code": "CLI_ERROR", "message": "..." }` in place of `result`.

Migrate scripts that previously read a final value from `run --json`: take its `runId`, then call `result RUN_ID --json`. The `result` field is `{ "status": "not-ready" }`, `{ "status": "not-found" }` or `{ "status": "ready", "outcome": … }`. A ready `result.outcome` is the complete [Kernel Outcome](../../packages/kernel/README.md#reading-history-and-results); `value` can be absent or explicitly `null`. Check `result.outcome.status.reason` for the technical conclusion.

Before an Outcome is available, JSON failures use `{ "command": "run", "error": { "code": "CLI_ERROR", "message": "..." } }`. Invalid UTF-8, malformed JSON and invalid `--env` selections use `INPUT_ERROR` and exit 2. Argument-parsing errors instead produce a usage error on stderr and exit 2, even when `--json` is present. Help and version output are text.

| Exit code | Meaning |
| --- | --- |
| `0` | Request succeeded; for `run` this means accepted, for `result` a technically completed Run |
| `1` | Command failure, missing Run/question, unconfirmed stop, or a failed/cancelled Outcome |
| `2` | Unsupported command, invalid arguments, invalid input encoding or JSON, or an invalid environment variable selection |
| `3` | `result` was read successfully but the Outcome is not ready |
| `130` / `143` | CLI interrupted by SIGINT / SIGTERM |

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

`src/bin.ts` connects process I/O to `src/command.ts`. `src/run.ts` submits to `@intloom/kernel/client`; `src/manage.ts` handles one-shot queries and service commands, and `src/interactive.ts` follows a Run. `src/io.ts` owns command signals and line prompts; `src/input.ts` and `src/output.ts` own input and output representations. Compiler owns preparation; Kernel owns execution and persistent facts. Looms declare their own runtime and public-declaration dependencies.

Package tests cover command parsing, the development launcher and real Kernel runs, including inputs, questions, cancellation and result reporting. Root archive-consumer checks install the launcher and its dependencies independently. Keep those checks distinct from real provider or business-quality verification.
