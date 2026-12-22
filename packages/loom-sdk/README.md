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
loomProtocol: "0.8"
name: Greeting
entry: ./main.ts
```

## Run the Loom

```sh
intloom dev build
intloom run ./dist --prompt Ada
```

Use the Run ID printed by `intloom run` in `intloom wait RUN_ID`. The greeting is `Hello, Ada!`.

To offer several operations, replace `entry` with [named entries](../../docs/loom-authoring/references/package.md#named-entries) in `entries`. Select one with `--entry ID`. Code, Agent tools and dynamic instructions receive `context.entryId`. A traditional `entry` uses `main`. Each operation has its own input and result. The Loom Store and migrations are shared.

## Compatibility and verification

`src/loom/` defines source and compiled formats, including `migration()`. `src/exec/` owns Code, Agent and Workflow types. `src/tools/user.ts` defines the question and answer shapes. A Workflow Step selects either `exec` or `ask`. Agent `ask: true` enables `askUser`. A Code question can use `key` to identify a decision on retry.

Compiler copies `loomProtocol: "0.8"` into `loom.json` and writes artifact format `4`. A single `entry` becomes `entries.main`. For each operation, `entries[ID]` contains the entry reference, `definition`, `output`, optional adapters and tools. The static definition includes labels, routes, the optional loop descriptor and required model purposes. Executable callbacks stay in the modules.

Use `.step(name, component, options?)` to pass the preceding business value directly. `label` and Agent `modelOptions` leave this connection intact. Use `.step(name, { exec, ... })` for complete Step results, transforms and routes. Technical names are unique within an entry; labels can repeat. `OCR` and `PDF` are valid. Square brackets are reserved for control targets.
