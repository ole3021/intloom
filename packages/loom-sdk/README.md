# @intloom/loom-sdk

Build Looms in TypeScript. Use `code()` for application logic, `agent()` for tasks that need a model, and `workflow()` to connect steps.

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
schemaVersion: "0.7"
name: Greeting
entry: ./main.ts
```

## Run the Loom

```sh
intloom dev check
intloom dev build
intloom run ./dist --prompt Ada
```

Use the Run ID printed by `intloom run` in `intloom wait RUN_ID`. The greeting is `Hello, Ada!`.

To offer several operations, replace `entry` with [named entries](../../docs/loom-authoring/references/package.md#named-entries) in `entries`. Select one with `--entry ID`. Code, Agent tools and dynamic instructions receive `context.entryId`. A traditional `entry` uses `main`. Each operation has its own input and result. The Loom Store and migrations are shared.

## Compatibility and verification

`src/loom/` defines source and compiled formats, including `migration()`. `src/exec/` owns Code, Agent and Workflow types. `src/tools/user.ts` defines the question and answer shapes. A Workflow Step selects either `exec` or `ask`. Agent `ask: true` enables `askUser`. A Code question can use `key` to identify a decision on retry.

Keep `0.6` format `1` and `0.7` format `2` readable alongside format `3` for named entries. `compiledEntries()` in `@intloom/loom-sdk/framework` gives hosts the same entry map for all three formats. Run `bun run typecheck`, `bun run build` and `bun run test` here. Check installed declarations and earlier SDK consumers with `bun run verify:product` from the workspace root.
