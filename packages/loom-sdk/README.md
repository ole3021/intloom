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
schemaVersion: "0.6"
name: Greeting
entry: ./main.ts
```

## Run the Loom

```sh
intloom check
intloom build
intloom run ./dist --prompt Ada
```

Use the Run ID printed by `intloom run` in `intloom result RUN_ID`. The greeting is `Hello, Ada!`.
