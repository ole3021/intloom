# Development and verification

Use Node 26.13.0 and Bun 1.4.4. Bun manages dependencies and runs workspace scripts; library and CLI builds produce Node ESM JavaScript and declarations.

Read [Loom implementation status](../loom-authoring/references/status.md) for the current 0.6.0 Code, Agent and flat Workflow paths. Core checks do not imply that full workspace verification passes.

## Commands

| Command | Behavior |
| --- | --- |
| `bun install --frozen-lockfile` | Install the locked dependency graph |
| `bun run clean` | Remove workspace `dist/` outputs |
| `bun run build` | Build framework/app workspaces and all Loom examples through Turborepo |
| `bun run typecheck` | Check workspace sources and TypeScript tooling |
| `bun run check` | Check the development toolchain, Biome and types |
| `bun run test` | Test SDK contracts, Compiler, Kernel execution and persistence, CLI commands and runs, website output, and Hello and Meeting Notes behavior |
| `bun run test:e2e` | Install framework archives, build the Loom examples and a project Loom fixture, then independently install and run their archives and check public declarations; requires current builds and third-party npm dependencies |
| `bun run verify` | Run check, build, test and package-consumption checks |
| `bun run build:dev` | Build the CLI and install the `intloom-dev` development command |

Biome checks the website in `apps/site`. The imported standalone homepage reference, its bundled preview, and the design skill's copy are retained as design snapshots rather than formatted as application sources.

`bun run release:prepare` reports that release preparation is paused and exits unsuccessfully. Release/deployment workflows remain disabled. `Framework CI` runs verification on Linux and macOS, then consumes the same uploaded framework archives on Node 22.22.0, 24.0.0 and 26.0.0. These are engineering checks, not release certification.

On a fresh checkout, prepare the workspace authoring binaries after the first frozen install:

```sh
bun run build --filter=@intloom/cli
bun install --frozen-lockfile
bun run verify
```

Bun creates the `intloom` workspace link once the declared binary exists. The filtered build prepares the CLI and its framework dependencies; CI uses this same preparation. Subsequent `clean` operations retain that link while removing build output.

## Development CLI

`build:dev` places `intloom-dev` in the directory reported by `bun pm bin -g`. It points to this checkout and the Node executable used during installation. The executable works from any directory; relative Loom paths resolve from your current directory. From the repository root:

```sh
intloom-dev --help
intloom-dev --version
intloom-dev check examples/hello-loom
intloom-dev build examples/hello-loom
intloom-dev run examples/hello-loom/dist --input '{"nickname":"Ada"}'
```

For an isolated launcher, run `bun run build:dev --bin-dir /path/to/bin`. Add that directory to `PATH`. The installer preserves a command owned by another checkout and reports the conflict. See the [CLI guide](../../apps/cli/README.md) for installed package runs, input files, models, JSON output and exit codes. No CLI command automatically builds before running or publishes a package.

## Application shells

- Browser preview of Studio: `bun run --cwd apps/app dev:web`.
- Native Studio: `bun run --cwd apps/app dev`. Electrobun may need its native platform dependencies.
- Website: `bun run --cwd apps/site dev`.

Studio is a shell without Kernel integration. The website renders the English and Chinese homepage and Loom catalog, and reads the English Markdown in this documentation directory. Its Cloudflare configuration serves `dist/` as static assets.

## Test scope

SDK tests cover Code, Agent and flat Workflow contracts, shared definition reading and typed user answers. Compiler tests cover schema-only roots, independent definition loads, metadata, resources, diagnostics and output preservation on failure.

Hello has three focused business tests in `test/integration/hello-loom.test.mjs`: public nickname constraints, timed greeting/user introduction, and weather success/failure/cancellation. They use a controlled clock/weather and a test context, not a test framework packaged inside the example. They do not replace the actual Kernel archive-consumer check below.

The archive test installs the `intloom` launcher in an isolated tools directory and resolves its Compiler and Kernel dependencies from local archives. The installed CLI checks and builds the examples in a separate author directory. Their packed outputs and a project Loom fixture are then installed with Kernel in an independent runtime project. The consumer type-checks the public declarations and runs Hello as Code, both Trip Planner Agents and the Meeting Notes Workflow. Both Trip Planners run from a fresh build and an npm installation. The tests relate results to EXEs and committed Steps, observe an active Agent tool call and check the delivered minutes. Model responses are scripted.

The archive check executes independent installed CLI processes against the local HTTP Kernel. The submitting CLI exits before a Code Loom is allowed to ask; subsequent calls read state, defer and answer by question ID, and read the same Outcome before and after restart. It also exercises model settings, global/project bindings, JSON files/stdin, validation errors, SIGINT detachment and explicit cancellation. It reopens the data directory through the embedded Kernel API to verify persisted results, EXEs, History and deliveries.

The recovery fixture kills that installation's scheduling host while a Workflow is waiting on a managed command. The command leader exits while a member remains in its group. The new host must refuse continuation, then settle without the package once the member exits on its own. Restoring the package and explicitly resuming retries only the unfinished Step.

An isolated loopback npm registry verifies bare-name installation, exact version switches, refusal of broken installations, and the model and working-directory sources shown by the installed CLI. The authoring check also initializes a Code Loom, packs its build, and consumes its declarations and executable entry outside the source tree. A real pseudo-terminal (Python 3 on macOS, util-linux `script` on Linux) exercises selection of the delivered minutes. A recording stand-in for the desktop opener checks the exact argument and ensures a moved or redirected file is not opened.

The data consumer starts and stops the archived server twice against one data directory. A project Loom writes keys in both storage scopes on its first Run and reads them on its second. The consumer checks the old Run, EXE and History after reopening and verifies that removed host methods are absent. Third-party dependencies come from npm; the fixture does not publish or alter the user's global npm prefix.

To run the focused consumer after building the CLI, its dependencies and Kernel:

```sh
node --test test/e2e/npm/authoring.test.mjs
```

`bun run --cwd packages/kernel test` builds Kernel and exercises loading, Run/EXE boundaries, model and directory settings, KV isolation, file conflicts and overwrites, questions, cancellation and cleanup. Fault injection tests restart the server after an interruption with the original package changed or removed. Persistence tests cover rollback, migration of historical questions and authorizations, and History reconstruction. The state tests apply `test/fixtures/run-state-merge.json`, including continued, repeated and missing revisions. Permission-based cleanup-failure tests require a non-root user.

Set `INTLOOM_ARCHIVES_DIR` to retain the tested framework archives. Set `INTLOOM_REQUIRE_ARCHIVES=1` with that directory to consume existing archives without Bun or a workspace build. Each archive's SHA-256 is checked before installation. `TURBO_FORCE=true` reruns build and type tasks; test results are not cached by Turbo.

The focused Meeting Notes integration builds the example and runs its Workflow through the configured adapter. It checks branches, file delivery, name conflicts and continuation. Agent checks distinguish text, malformed JSON and JSON that fails the author's schema; the final structured candidate excludes earlier tool-round text. `test/live/agent-examples.mjs` is separate from `verify` and uses a configured provider and synthetic inputs. Report its business assertions and HTTP responses separately from offline checks, and local macOS results separately from Linux or remote CI.
