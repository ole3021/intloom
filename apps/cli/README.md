# IntLoom CLI

The IntLoom CLI checks and builds Loom packages through its only direct framework dependency, `@intloom/compiler`. Looms that import `@intloom/loom-sdk` declare it in their own dependencies. Installing the CLI does not install Kernel.

```sh
intloom check ./my-loom
intloom build ./my-loom
```

The directory defaults to `.`. A successful build writes a standalone npm package to `dist/`. Check/build failures exit 1; unsupported commands and invalid arguments exit 2. `--help` and `--version` are available. See the [Compiler contract](../../packages/compiler/README.md) for inspection behavior and output layout.

From the repository root:

```sh
bun run build:dev
intloom-dev --help
intloom-dev check examples/hello-loom
intloom-dev build examples/meeting-notes
```

The global development launcher preserves the caller's working directory and points to this checkout. The `intloom` npm launcher structure is retained for local archive-consumption checks. See [development](../../docs/maintainers/development.md).
