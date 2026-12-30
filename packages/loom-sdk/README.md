# @intloom/loom-sdk

Build Looms in TypeScript. Use `code()` for application logic, `agent()` for tasks that need a model, and `workflow({ inputSchema, outputSchema })` to connect steps.

## Create a greeting

Start in an empty directory with the Intloom CLI on your PATH. This example runs without a model.

```sh
npm init -y
npm pkg set name=my-greeting type=module
npm install @intloom/loom-sdk
```

Create `main.ts`:

```ts
import { code } from "@intloom/loom-sdk";

export default code({
  fn({ prompt }) {
    return `Hello, ${prompt?.trim() || "World"}!`;
  },
});
```

Select the entry in `loom.yaml`:

```yaml
loomProtocol: "0.8"
name: Greeting
entry: ./main.ts
```

## Run the Loom

```sh
intloom loom build
intloom run ./dist --prompt Ada
```

Use the Run ID printed by `intloom run` in `intloom wait RUN_ID`. The greeting is `Hello, Ada!`.

To offer several operations, replace `entry` with [named entries](../../skills/loom-develop/references/package.md#named-entries) in `entries`. In Intloom 0.9.1 or later, set the optional top-level `defaultEntry` to an ID in `entries` to run that operation when the caller omits `--entry ID`. An explicit choice takes precedence. A sole entry is selected automatically.

Code, Agent tools and dynamic instructions receive the selected ID in `context.entryId`. A single `entry` uses `main`. Each operation has its own input and result. The Loom Store and migrations are shared.

## Public web research

`CodeContext.web` exposes search and page reading from Code and same-Loom Code tools. `src/tools/web.ts` defines the inputs and result types. Kernel owns provider configuration, network access and request limits. See the [author reference](../../skills/loom-develop/references/code.md#public-web-research) for usage.

## Compatibility and verification

Use `loomDeclarationSchema` and `LoomDeclaration` for the author's `loom.yaml`. The `CompiledLoom` type describes the generated `loom.json`. The `@intloom/loom-sdk/framework` export also provides `toJsonSchema()` for projecting Zod schemas and `WorkflowStep.component` for inspecting a step's target.

`ModelPurpose` covers `default`, `reasoning` and `coding`. Use `modelPurposeSchema` from `@intloom/loom-sdk/framework` to validate the same values in Agent definitions, manifests, settings and execution records.

`src/loom/` defines source and compiled formats, including `migration()`. `src/exec/` owns component types. `src/tools/user.ts` defines the question and answer shapes. A Workflow uses `.step(name, ask(request))`. Agent `ask: true` enables `askUser`. A Code question can use `key` to identify a decision on retry.

In `src/exec/workflow/`, `builder.ts` normalizes Step options and `connections.ts` checks data flow through routes, loops and exits. A built Workflow exposes only its schema parameters. `definition.ts` validates the node tree, `schema.ts` checks static contracts and `graph.ts` owns paths, traversal and route targets. Compiler and Kernel share these rules through the framework export.

For protocol `0.8` and artifact format `5`, `src/loom/describe.ts` emits recursive `definition.steps` and a Workflow's `definition.result.schema`. `entries[ID].output` describes files. Check author inference with `bun run typecheck` in this package and runtime validation with `bun run build` followed by `bun run test`. The repository's archive tests check declarations from an independent installation.
