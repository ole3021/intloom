# Development and verification

Use the [Intloom glossary](glossary.md) for names in code, documentation and the interface. Check for an existing term first. Propose a new term with its English and Chinese names, a definition and a concrete example. For a rename, identify affected callers and agree on compatibility before changing public contracts. Update the glossary, translation, references and tests together. Review the meaning in context and run `bun run verify:site` to check term pairs, links and examples.

Use Node 26.13.0 and Bun 1.4.4. Bun manages dependencies and runs workspace scripts; library and CLI builds produce Node ESM JavaScript and declarations.

Read [Loom implementation status](../../skills/loom-develop/references/status.md) for the supported Code, Agent and Workflow paths. Core checks do not imply that full workspace verification passes.

## Commands

| Command | Behavior |
| --- | --- |
| `bun install --frozen-lockfile` | Install the locked dependency graph |
| `bun run clean` | Remove workspace `dist/` outputs |
| `bun run build` | Build framework/app workspaces and all Loom examples through Turborepo |
| `bun run typecheck` | Check workspace sources and TypeScript tooling |
| `bun run check` | Check the development toolchain, Biome and types |
| `bun run test` | Test SDK contracts, Compiler, Kernel execution and persistence, CLI commands and runs, website output, and the Loom examples |
| `bun run test:e2e` | Install framework archives, build the Loom examples and a project-only Loom fixture, then independently install and run their archives and check public declarations; requires current builds and third-party npm dependencies |
| `bun run verify:automation` | Check source formatting, authoring links, GitHub configuration, release planning and publication checks without building packages |
| `bun run verify:quick` | Run the product PR checks: automation, release planning, fresh archives, types and selected SDK, Compiler, Kernel, CLI and documentation tests |
| `bun run verify:workspace` | Check sources, build and typecheck the product, then run package, engineering and integration tests |
| `bun run verify:product` | Run `verify:workspace` and test the installed npm archives |
| `bun run verify:site` | Check website sources, types and authoring docs, then run static and Chromium tests against one build |
| `bun run verify` | Run `verify:product` and `verify:site` |
| `bun run build:dev` | Build the CLI and install the `intloom-dev` development command |

Biome checks the website in `apps/site`. The imported standalone homepage reference, its bundled preview, and the design skill's copy are retained as design snapshots rather than formatted as application sources.

### Pull requests and releases

`CI · Quick Checks` runs on Ubuntu for PRs targeting `main` and pushes to `main`. A new revision cancels earlier checks on the same PR. Each push to `main` runs independently. **Detect changes** uses the entire PR diff. **Merge checks** requires every selected job to pass. Product changes run `verify:quick`. A manual run on `main` refreshes the product checks and website build.

Repository metadata and npm publishing changes can run `verify:automation` alone. Documentation, `skills/loom-develop/` and website changes run `verify:site`. Website deployment changes also run the automation tests. Shared build inputs and package files used by the website trigger both product and website checks.

Feature PRs can merge before the package versions change. Fetch tags and run `bun run release:prepare --allow-pending --plan-only` to see changes since each package's last release. When preparing a batch, update the affected versions and release notes together. `bun run release:prepare --plan-only` requires every changed delivery to have a new version. `bun run release:prepare` also verifies and packs the product locally.

### Full regression

`CI · Full Regression` runs independently on `main`: Linux daily at 18:17 UTC and macOS on Mondays and Fridays at 19:17 UTC. A maintainer can select `linux`, `macos` or `both` manually and optionally enter an earlier commit SHA from `main`. Historical checks use the scripts and local actions in that revision, so choose a commit that includes them. Each run pins its target, builds the [seven archives](#test-scope) on Linux, rehearses planned installs and upgrades, and checks the website in Chromium.

Each selected platform runs the complete workspace tests. Node 26.4.0 and 26.13.0 install and exercise the CLI and Looms. Node 22.22.0, 24.0.0 and 26.0.0 install the libraries, run two Loom entries, reopen their results and check that CLI installation fails the engine requirement. A single Apple silicon runner (`macos-26`) compares its own builds with the Linux archives and tests those Linux archives across the Node versions.

Neither CI workflow publishes npm packages. After merging the versions and release notes, start **Release · Verify and Publish** once on `main`. Choose **Linux + macOS** (default) or **Linux**. The run waits for quick checks on that merge. Once the release checks pass, an empty plan succeeds without running full regression, publishing packages or deploying the website. With packages to publish, the workflow runs a fresh full regression, verifies the rebuilt archives, publishes the planned packages and GitHub Releases, then deploys and checks the tested website. See [publishing npm packages](https://github.com/ole3021/intloom/blob/main/releases/README.md) for setup and recovery.

### Local setup

On a fresh checkout, prepare the workspace authoring binaries and Chromium after the first frozen install:

```sh
bun run build --filter=@intloom/cli
bun install --frozen-lockfile
bun run --cwd apps/site playwright-core install --only-shell chromium
bun run verify
```

Bun creates the `intloom` workspace link once the declared binary exists. The filtered build prepares the CLI and its framework dependencies; CI uses this same preparation. Subsequent `clean` operations retain that link while removing build output.

## Development CLI

The workspace and single-command modes share one binary. The CLI requires Node 26.4.0 or later. Run `intloom-dev` in a terminal to open the workspace. Use `--json` and read `runId` in scripts. Set `INTLOOM_CLI_LANG=en` or `zh-CN` to check translations.

`intloom-dev` uses `~/.intloom-dev` for its Kernel, Run history, settings and Loom data. `intloom` and `int` share `~/.intloom`. Use `--data-dir` to override the default and choose a temporary directory for upgrade and recovery tests. Credentials saved by `provider login` are scoped to the data directory and kept in the system credential store.

`bun run build:dev` installs `intloom-dev` in the directory reported by `bun pm bin -g`. The launcher runs this checkout's `apps/cli/dist/bin.js` with the Node executable used during installation. After editing CLI sources, rebuild with `bun run build --filter=@intloom/cli`. Relative Loom paths resolve from your current directory. From the repository root:

```sh
intloom-dev --help
intloom-dev --version
intloom-dev loom build examples/hello-loom
intloom-dev run examples/hello-loom/dist --input '{"nickname":"Ada"}'
```

In this example, `run` uses the existing Loom build. To build the Loom and run it in one command, use `intloom-dev run --source examples/hello-loom --input '{"nickname":"Ada"}'`. If the build fails, the CLI stops before submitting a Run. The CLI has no package publishing command.

For an isolated launcher, run `bun run build:dev --bin-dir /path/to/bin`. Add that directory to `PATH`. The installer preserves a command owned by another checkout and reports the conflict. See the [CLI guide](../../apps/cli/README.md) for installed package runs, input files, models, JSON output and exit codes.

## Application shells

- Browser preview of Studio: `bun run --cwd apps/studio dev:web`.
- Native Studio: `bun run --cwd apps/studio dev`. Electrobun may need its native platform dependencies.
- Website: `bun run --cwd apps/site dev`.

Studio is a shell without Kernel integration. The website provides the homepage, Loom catalog and documentation in English and Chinese. It reads English Markdown from this repository and Chinese translations from `apps/site/i18n/zh/`. Its Cloudflare configuration serves `dist/` as static assets.

## Test scope

SDK tests cover component contracts, typed routes and exits, nested loops and static schemas. Compiler tests check definition loading, recursive model and resource discovery, `inspect`, diagnostics and output preservation. `test/integration/workflow-docs.test.mjs` compiles the complete Workflow examples from the tutorial, reference and authoring guide as public entries. Kernel's `test/workflow-composition.test.mjs` checks nested recovery, path isolation and history reconstruction.

Example unit tests live next to the source. Run them after building the workspace dependencies with `bun run --cwd examples/hello-loom test`, `bun run --cwd examples/meeting-notes test` or `bun run --cwd examples/trip-planner test`. They check nickname and greeting rules, weather cancellation, meeting input and Markdown, itinerary variants and packaged pace guidance. Trip Planner Simple has no separate business transformation. The installed tests check its input and text response.

The archive test installs the `intloom` launcher in an isolated tools directory and resolves its Compiler and Kernel dependencies from local archives. The installed CLI checks and builds the examples in a separate author directory. Their packed outputs and a project-only Loom fixture are then installed with Kernel in an independent runtime project. The consumer type-checks the public declarations and runs Hello as Code, both Trip Planner Agents and the Meeting Notes Workflow. Both Trip Planners run from a fresh build and an npm installation. The tests relate results to Executions and committed Steps, observe an active Agent tool call and check the delivered minutes. The CLI exercises all four builds from this same authoring pass. Model and weather requests use offline responses. The structured itinerary check follows a tool call through the installed provider adapter, validates its returned reference and reads the final result, receipt and tool history. The destination question is a completed business result. Only an actual pending question accepts an answer.

The archive check executes independent installed CLI processes against the local HTTP Kernel. The submitting CLI exits before a Code Loom is allowed to ask; subsequent calls read state, defer and answer by question ID, and read the same Outcome before and after restart. It also exercises model settings, global/project bindings, JSON files/stdin, validation errors, SIGINT detachment and explicit cancellation. It reopens the data directory through the embedded Kernel API to verify persisted results, Executions, History and deliveries.

The recovery fixture kills that installation's scheduling host while a Workflow is waiting on a managed command. The command leader exits while a member remains in its group. The new host must refuse continuation, then settle without the package once the member exits on its own. Restoring the package and explicitly resuming retries only the unfinished Step.

An isolated loopback npm registry verifies bare-name installation, exact selection without changing the default, refusal of broken installations, and the model and working-directory sources shown by the installed CLI. The authoring check also initializes a Code Loom, packs its build, and consumes its declarations and executable entry outside the source tree. File lookup checks that moved and redirected deliveries remain in the recorded result and that a symlink outside the working directory cannot be used to locate the file. Pseudo-terminal tests cover command prompts and handoffs between commands and the interactive workspace.

`test/e2e/npm/fixtures/toolbox.mjs` supplies a format `5` project-only Loom. The archive checks cover named imports and declarations, a `file:` binding, independent inputs, shared storage, a delivered file and continuation after rebuilding at the same version. They check model purposes across the package in the full preview and for the selected entry at submission. Tests for `wait` include timeout, interruption, questions and completed or failed Runs.

`test/e2e/npm/fixtures/command/upgrade.mjs` runs a published 0.7.1 CLI alongside the candidate. It checks that 0.8 refuses the old service and database, the original Workflow can finish with its own Store, and a new data directory starts independently.

The data consumer starts and stops the archived server twice against one data directory. A project-only Loom writes keys in both storage scopes on its first Run and reads them on its second. The consumer checks the old Run, Execution and History after reopening and verifies that removed host methods are absent. Third-party dependencies come from npm; the fixture does not publish or alter the user's global npm prefix.

To run the focused consumer after building the CLI, its dependencies and Kernel:

```sh
node --test test/e2e/npm/authoring.test.mjs
```

`bun run --cwd packages/kernel test` builds Kernel and exercises loading, Run/Execution boundaries, model and directory settings, KV isolation, file conflicts and overwrites, questions, cancellation and cleanup. Fault injection tests restart the server after an interruption with the original package changed or removed. Persistence tests cover rollback, History reconstruction and rejection of older system databases without modifying their contents. The state tests apply `test/fixtures/run-state-merge.json`, including continued, repeated and missing revisions. Permission-based cleanup-failure tests require a non-root user.

`bun run test:e2e` packs the five framework and CLI packages once. Each test file installs into an isolated directory. Set `INTLOOM_ARCHIVES_DIR` to retain the packages (`packages.json`) and the Hello and Meeting Notes builds (`looms.json`). Set `INTLOOM_REQUIRE_ARCHIVES=1` with that directory to consume the same archives without Bun or a workspace build. The npm suite checks SHA-256 and npm integrity before installation and compares each official Loom's manifest, including `buildId`, with a fresh build. The Trip Planners remain private examples. `TURBO_FORCE=true` reruns build and type tasks.

The focused Meeting Notes integration builds the example and runs its Workflow through the configured adapter. It checks branches, file delivery, name conflicts and continuation. Agent checks distinguish text, malformed JSON and JSON that fails the author's schema; the final structured candidate excludes earlier tool-round text. `test/live/agent-examples.mjs` is separate from `verify` and sends synthetic inputs to the specified model service. Report its business assertions and HTTP responses separately from offline checks, and local macOS results separately from Linux or remote CI.
