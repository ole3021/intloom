# @intloom/loom-sdk

Shared author definitions, types and declaration contracts for IntLoom. The SDK owns the author contract; it does not compile projects, execute Loom business functions, manage Kernel resources or publish npm packages.

## Authoring documentation

Use the [Loom package definition and authoring reference](../../docs/loom-authoring/README.md) for the current contract. Coding agents can use its [Agent Skills entry](../../docs/loom-authoring/SKILL.md), which reads the same reference files.

The current checkout exports the `0.6` Code, Agent-definition and flat Workflow contracts, along with shared definition readers. See [implementation status](../../docs/loom-authoring/references/status.md) for runtime and compatibility limits. RUN results and errors belong to Kernel, not the author SDK.

## Implementation interfaces

Import public SDK APIs from `@intloom/loom-sdk`, not its internal source paths. `src/index.ts` owns the source exports; a build emits the corresponding public declarations at `dist/index.d.ts`. Inspect the declarations for the installed version before using an API.

The package's [metadata](package.json) owns its version, exports, dependencies, scripts and supported Node.js range. SDK dependency placement in a Loom is defined in the [package reference](../../docs/loom-authoring/references/package.md#sdk-dependency), including dependencies required only by public `.d.ts` files.

See [Compiler](../compiler/README.md) for project preparation and [Kernel](../kernel/README.md) for implemented host capabilities. [Development and verification](../../docs/maintainers/development.md) describes workspace commands and coverage boundaries.
