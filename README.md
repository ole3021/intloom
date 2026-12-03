# IntLoom

This checkout implements the **0.6.0 authoring and runtime core**: SDK definitions → Compiler check/build → compiled package → Kernel Code, Agent or flat Workflow RUN. It includes packaged Agent Skills, managed same-Loom Code tools, persistent Stores, cancellation and explicit Workflow continuation. Loom declarations use format `0.6`.

The [Loom authoring contract](docs/loom-authoring/README.md) and [implementation status](docs/loom-authoring/references/status.md) describe the paths demonstrated by Hello Loom, Trip Planner Simple, Trip Planner and Meeting Notes. The [CLI](apps/cli/README.md) checks, builds and runs Looms; hosts can also use the Kernel library directly. Desktop run integration is not implemented.

## Develop

Use Node 26.13.0 and Bun 1.4.4.

```sh
bun install --frozen-lockfile
bun run build --filter=@intloom/cli
bun install --frozen-lockfile
bun run verify
bun run build:dev
intloom-dev --help
```

`build:dev` builds the CLI and installs the `intloom-dev` launcher:

```sh
intloom-dev check examples/hello-loom
intloom-dev build examples/hello-loom
intloom-dev run examples/hello-loom/dist --input '{"nickname":"Ada"}'
```

For authoring, use the [Loom reference](docs/loom-authoring/README.md) or [Agent authoring skill](docs/loom-authoring/SKILL.md). See the [examples](examples/README.md), [SDK implementation](packages/loom-sdk/README.md), [Compiler](packages/compiler/README.md) and [Kernel runtime](packages/kernel/README.md#code-runs) for source and implementation responsibilities.

| Workspace | Current contents |
| --- | --- |
| `packages/loom-sdk` | Loom schemas, Agent/Workflow builders, contexts and tool contracts |
| `packages/compiler` | Shared Loom checking and build pipeline |
| `packages/kernel` | Local Run scheduling, Code and Agent execution, business questions, file delivery, History and scoped SQLite storage |
| `apps/cli` | Node CLI and global development launcher tooling |
| `apps/app` | Electrobun, React, Vite and Tailwind shell |
| `apps/site` | Bilingual Rspress homepage and Loom catalog, with repository documentation |
| `examples/*` | Hello Loom, Trip Planner Simple, Trip Planner and Meeting Notes, all using declaration format `0.6` |

See [development and verification](docs/maintainers/development.md) for commands and check coverage. Release and deployment workflows are paused.
