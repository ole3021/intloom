# Build a greeting Loom

This standalone Loom returns a greeting without a model or network call. Check [implementation status](status.md) and the [development environment](https://intloom.ai/docs/develop/setup) first.

## Create the source project

With a compatible CLI on your path, start in a writable directory:

```sh
intloom loom init ./my-greeting --name @example/my-greeting
cd my-greeting
npm install
```

Initialization installs nothing. It preserves existing files and can reuse a compatible `package.json`. Resolve conflicting names, dependencies or files before proceeding. See [package requirements](package.md#source-package).

## Implement the entry

Replace the placeholder in `main.ts`:

```ts
import { code } from "@intloom/loom-sdk";

export default code({
  fn({ prompt }) {
    return `Hello, ${prompt?.trim() || "world"}!`;
  },
});
```

Keep the generated `entry: ./main.ts` in `loom.yaml`. Update the description in both manifests and explain the optional name and fallback in `README.md`. The default input supplies `prompt`. For required fields, use a [custom public input](package.md#public-input).

## Check the result

Run each command after the previous one succeeds:

```sh
intloom loom inspect --json
intloom loom build --json
intloom run ./dist --prompt Ada --json
```

Substitute the receipt’s `runId` for `RUN_ID`:

```sh
intloom wait RUN_ID --timeout 60 --json
```

Expect `completed` in `result.outcome.status.reason` and `Hello, Ada!` in `result.outcome.value`. Try `intloom run ./dist --input '{}' --json` and wait for the new ID. Expect `Hello, world!`. Continue with [verification](verification.md) before distributing a build.
