# Create Your First Loom {#first-loom}

Build a reusable greeting tool. Give it `Ada` and it replies `Hello, Ada!`. You'll run the starter, change one behavior, and verify the difference.

## 1. Create the Project {#init}

From your [development directory](setup.md), run:

```sh
intloom dev init ./my-greeting --name @example/my-greeting
cd my-greeting
npm install
```

If you already created the project with [init](../cli/dev/init.md), skip the first command, go to the existing directory, and make sure its dependencies are installed. `package.json` declares the SDK dependency. The line `entry: ./main.ts` in `loom.yaml` points to the entry module. Open `main.ts`:

```ts
import { code } from "@intloom/loom-sdk";

export default code({
  fn({ prompt }) {
    return `Hello, ${prompt?.trim() || "world"}!`;
  },
});
```

`code()` defines a component that runs a function. With the default input, `fn` can read `prompt`. It trims whitespace around the name, uses `world` when the name is missing, and returns text directly.

## 2. Check, Build, and Run {#build}

```sh
intloom dev check
intloom dev build
intloom run ./dist --prompt Ada --json
```

Continue after each command succeeds. `check` verifies the source, `build` writes `dist/`, and `run` submits the local build. Copy the `runId` from the receipt and substitute it for `RUN_ID`:

```sh
intloom result RUN_ID --value --json
```

If `result.status` is `not-ready`, check the same ID again later. Once ready, expect `completed` in `result.outcome.status.reason` and `"Hello, Ada!"` in `result.outcome.value`.

## 3. Change the Default Greeting {#edit}

Replace `"world"` in `main.ts` with `"friend"`. Update the explanation of empty input in `README.md` as well. Rebuild and try an explicit empty object, then a name with surrounding spaces:

```sh
intloom dev build
intloom run ./dist --input '{}' --json
intloom run ./dist --input '{"prompt":" Ada "}' --json
```

Check both new IDs. You should get `Hello, friend!` and `Hello, Ada!`. Check the first ID again and you'll still see the original greeting. Each run has its own input and result.

## 4. Where to Go Next {#next}

This version lets you omit the name. If you want to require a nickname, [design a custom entry and input](entry.md). The published [Hello Loom](../../examples/hello-loom/README.md) uses a `nickname` field and adds the time and weather.

To build something with several steps like Meeting Notes, start with [Designing a Loom](design.md).
