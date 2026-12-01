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
| `bun run test` | Test SDK contracts, Compiler, Kernel execution and persistence, the development launcher, and Hello and Meeting Notes behavior |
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

Bun creates the `intloom` and `intloom-build` workspace links once their declared binaries exist. The filtered build prepares the CLI and its framework dependencies; CI uses this same preparation. Subsequent `clean` operations retain those links while removing build output.

## Development CLI

`build:dev` places `intloom-dev` in the directory reported by `bun pm bin -g`. It points to this checkout and the Node executable used during installation. Run it from any directory:

```sh
intloom-dev --help
intloom-dev --version
intloom-dev check examples/hello-loom
intloom-dev build examples/hello-loom
```

For an isolated launcher, run `bun run build:dev --bin-dir /path/to/bin`. Add that directory to `PATH`. The installer preserves a command owned by another checkout and reports the conflict.

## Application shells

- Browser preview of Studio: `bun run --cwd apps/app dev:web`.
- Native Studio: `bun run --cwd apps/app dev`. Electrobun may need its native platform dependencies.
- Website: `bun run --cwd apps/site dev`.

Studio is a shell without Kernel integration. The website renders the English and Chinese homepage and Loom catalog, and reads the English Markdown in this documentation directory. Its Cloudflare configuration serves `dist/` as static assets.

## Test scope

SDK tests cover Code, Agent and flat Workflow contracts, shared definition reading and typed user answers. Compiler tests cover schema-only roots, independent definition loads, metadata, resources, diagnostics and output preservation on failure.

Hello has three focused business tests in `test/integration/hello-loom.test.mjs`: public nickname constraints, timed greeting/user introduction, and weather success/failure/cancellation. They use a controlled clock/weather and a test context, not a test framework packaged inside the example. They do not replace the actual Kernel archive-consumer check below.

The archive test installs framework archives in a temporary author project, builds the examples and a project Loom fixture, and installs the packed outputs in an independent runtime project. It checks public declarations and exercises both project npm bindings, Hello as Code, the two Trip Planner Agent examples, and Meeting Notes as a Workflow. Both Trip Planner examples run from a fresh build and from their npm-installed packages. The tests relate RUN results to EXE and Step history, check the managed Trip Planner tool call while generation is still active, and distinguish confirmed Storage writes from other files. Model-backed tests use scripted responses at the host adapter boundary. The data consumer also verifies registered installations, Store and execution history across reopen. Third-party dependencies come from npm; these tests do not log in, publish or alter the user's global npm prefix.

To run the focused consumer after building the CLI and its framework dependencies:

```sh
node --test test/e2e/npm/authoring.test.mjs
```

Kernel package tests exercise RUN/EXE state, local source and Store isolation, input description and async schema boundaries, default and explicit working directories, questions/authorization, Node permissions, cooperative/forced cancellation, managed cleanup, crashes and interruption finalization. Persistence tests verify transaction rollback and that incompatible system databases are refused without modifying user records. Permission-based cleanup-failure tests require a non-root user.

Set `INTLOOM_ARCHIVES_DIR` to retain the tested framework archives. Set `INTLOOM_REQUIRE_ARCHIVES=1` with that directory to consume existing archives without Bun or a workspace build. Each archive's SHA-256 is checked before installation. `TURBO_FORCE=true` reruns build and type tasks; test results are not cached by Turbo.

The focused Meeting Notes integration builds the example and executes its Workflow in Kernel with scripted model responses through the configured adapter. It checks branches, Storage writes and continuation without live model requests. The Agent checks distinguish plain text, malformed JSON and JSON that fails the author's schema; they also check that the final structured candidate does not include earlier tool-round text. Live provider evaluation, native desktop interaction and deployment are outside these checks. Report local macOS and Linux/container results separately, with Node versions and whether archives or workspace builds were consumed. Local checks do not establish that the remote CI matrix or a registry release passed.
