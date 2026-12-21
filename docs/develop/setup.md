# Preparing to Develop a Loom {#setup}

For your first Loom, you'll need a terminal that can run the Intloom CLI, a text editor, and basic TypeScript knowledge. The greeting project runs locally without a model account.

## Check the Environment {#environment}

Use macOS or Linux, Node.js 26.4.0 or later, and the Intloom CLI. Check your environment:

```sh
node --version
npm --version
intloom --version
```

If the CLI is missing, follow the [installation instructions](../guide/install.md). The commands here assume `intloom` is on your `PATH`. Teams can also pin `@intloom/cli` in `devDependencies` and run it through package scripts.

## Which Tools Will You Use? {#tools}

| Tool | Role in development |
| --- | --- |
| `@intloom/loom-sdk` | Define inputs, execution logic, and results in source. The starter already declares this dependency |
| Compiler | Called by `intloom dev check` and `intloom dev build` to verify TypeScript and Loom definitions and prepare an installable package |
| Kernel | Used by `intloom run` to execute a build and provide files, questions, models, and run records |

The CLI brings its own Compiler and Kernel. A typical Loom doesn't need separate installations. Compilation uses fixed strict settings, so you can skip `tsconfig.json`. See [package configuration](../reference/package.md) for dependency choices and the [architecture overview](../internals/architecture.md) for how these tools fit together.

## Choose a Working Location {#trust}

Choose a development directory you can write to. Checks and builds execute top-level module code. A run can also access files and services available to your account. Review third-party source before installing dependencies or running commands. Debug with shareable samples and keep credentials outside the project.

Next: [Create Your First Loom](first-loom.md). If you're working with a coding assistant, also prepare the [AI authoring materials](with-ai.md). Use the [technical reference](../reference/overview.md) to look up APIs and types as you work.
