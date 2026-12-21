# IntLoom

IntLoom lets you package related operations as a Loom and run them locally. Define each operation as Code, an Agent or a flat Workflow with the SDK, then check and build the package with Compiler. Kernel executes one selected operation per Run. Operations can share resources, settings and a persistent Store. Workflow Steps run in sequence. A Workflow can wait for an answer, pause and continue under the same Run ID.

The [Loom authoring contract](docs/loom-authoring/README.md) and [implementation status](docs/loom-authoring/references/status.md) describe the paths demonstrated by Hello Loom, Trip Planner Simple, Trip Planner and Meeting Notes. The [CLI](apps/cli/README.md) requires Node.js 26.4.0 or later. Run `intloom` for the interactive workspace and use `--json` for scripts. Both modes share Run IDs through local Kernel protocol `0.16`. Hosts can also use the Kernel library directly. Desktop run integration is not implemented.

In 0.7.2, use `intloom dev init [DIR]` to create a Loom in a new or existing directory. Add `--project` to create a project Loom. Run `intloom init` in a working directory to [enable project Looms](docs/reference/intloom-json.md), including [local builds](docs/cli/dev/run.md#project). For [multiple entries](docs/develop/entry.md#operations), pass `--entry ID` to `intloom run` in scripts. Use `intloom wait RUN_ID --json` to wait for a result or a request for attention.

Review [Kernel upgrades](docs/cli/commands/kernel.md#upgrade), [file writes](docs/reference/fs.md) and [shared data](docs/reference/storage.md). Existing 0.6 builds remain usable. New Looms use declaration `0.7` for named entries, Workflow questions, opt-in Agent questions and shared Store migrations.

## Develop

Use Node 26.13.0 and Bun 1.4.4.

```sh
bun install --frozen-lockfile
bun run build --filter=@intloom/cli
bun install --frozen-lockfile
bun run --cwd apps/site playwright-core install --only-shell chromium
bun run verify
bun run build:dev
intloom-dev --help
```

`build:dev` builds the CLI and installs the `intloom-dev` launcher. It uses `~/.intloom-dev` for its service and data. The release CLI uses `~/.intloom`. An explicit `--data-dir` overrides either default.

```sh
intloom-dev dev check examples/hello-loom
intloom-dev dev build examples/hello-loom
intloom-dev run examples/hello-loom/dist --input '{"nickname":"Ada"}'
```

Start with the [SDK quickstart](packages/loom-sdk/README.md) or [examples](examples/README.md). The [Loom reference](docs/loom-authoring/README.md) and [Agent authoring skill](docs/loom-authoring/SKILL.md) cover the authoring contract. For implementation details, see [Compiler](packages/compiler/README.md) and [Kernel runtime](packages/kernel/README.md#code-runs).

| Workspace | Current contents |
| --- | --- |
| `packages/loom-sdk` | Loom schemas, Agent/Workflow builders, contexts and tool contracts |
| `packages/compiler` | Shared Loom checking and build pipeline |
| `packages/kernel` | Local Run scheduling, Code and Agent execution, business questions, file delivery, History and scoped SQLite storage |
| `apps/cli` | Node CLI and global development launcher tooling |
| `apps/app` | Electrobun, React, Vite and Tailwind shell |
| `apps/site` | Bilingual Rspress homepage and Loom catalog, with repository documentation |
| `examples/*` | Hello Loom, Trip Planner Simple, Trip Planner and Meeting Notes, all using declaration format `0.6` |

See [development and verification](docs/maintainers/development.md) for commands and check coverage, and [publishing npm packages](releases/README.md) for release preparation.
