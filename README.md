# Intloom

Intloom lets you package related operations as a Loom and run them locally. Define each operation as Code, an Agent or a Workflow with the SDK, then check and build the package with Compiler. Kernel executes one selected operation per Run. Operations can share resources, settings and a persistent Store. Workflow Steps run in sequence. A Workflow can wait for an answer, pause and continue under the same Run ID.

The [examples](examples/README.md) and [implementation status](skills/loom-develop/references/status.md) describe the paths demonstrated by Hello Loom, Trip Planner Simple, Trip Planner and Meeting Notes. The [CLI](apps/cli/README.md) requires Node.js 26.4.0 or later. Run `intloom` for the interactive workspace and use `--json` for scripts. Both modes share Run IDs through local Kernel protocol `0.18`. Hosts can also use the Kernel library directly. Desktop run integration is not implemented.

Installing the `intloom` package globally gives you both `intloom` and its shortcut `int`. Both use the same configuration, Kernel and history. Use `npx intloom` for a one-off command. See the [installation guide](docs/guide/install.md) for command conflicts and upgrades.

Use `intloom loom init [DIR]` for a minimal source package. Implement the entry, preview it with `intloom loom inspect DIR`, then run `intloom run --source DIR --wait`. [Start with a working example](docs/develop/first-loom.md).

[Workflows](docs/develop/workflow.md) declare their input and output schemas. Steps and Maps pass JSON values directly. A Workflow can call other Workflows in the same Loom, ask durable questions and nest sequential `forEach` and bounded `repeat` loops. [Preview the structure](docs/cli/dev/inspect.md) to check routes, model requirements and tools before a Run.

Intloom 0.8 requires `loomProtocol: "0.8"`. Finish older Runs with their original CLI, back up the old data directory and select a fresh `--data-dir` for 0.8. Review [version requirements](docs/reference/versions.md) before rebuilding Looms or configuring models.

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
intloom-dev loom build examples/hello-loom
intloom-dev run examples/hello-loom/dist --input '{"nickname":"Ada"}'
```

Start with the [SDK quickstart](packages/loom-sdk/README.md) or [examples](examples/README.md). For implementation details, see [Compiler](packages/compiler/README.md) and [Kernel runtime](packages/kernel/README.md#code-runs).

To work with a coding agent, install [loom-develop](skills/loom-develop/SKILL.md) with `npx skills add intloom.ai` or `npx skills add ole3021/intloom`. You can also ask the agent to read [SKILL.md](https://intloom.ai/SKILL.md) and describe the Loom you want. See [Developing a Loom with AI](docs/develop/with-ai.md) for examples.

| Workspace | Current contents |
| --- | --- |
| `packages/loom-sdk` | Loom schemas, Agent/Workflow builders, contexts and tool contracts |
| `packages/compiler` | Shared Loom checking and build pipeline |
| `packages/kernel` | Local Run scheduling, Code and Agent execution, business questions, file delivery, History and scoped SQLite storage |
| `apps/cli` | Node CLI and global development launcher tooling |
| `apps/studio` | Intloom Studio shell built with Electrobun, React, Vite and Tailwind |
| `apps/site` | Bilingual Rspress homepage and Loom catalog, with repository documentation |
| `examples/*` | Hello Loom, Trip Planner Simple, Trip Planner and Meeting Notes, all using declaration format `0.8` |

Use the [Intloom glossary](docs/maintainers/glossary.md) for English and Chinese terminology. See [development and verification](docs/maintainers/development.md) for commands and check coverage, and [publishing npm packages](releases/README.md) for release preparation.
