# Create Your First Loom {#first-loom}

Build a greeting tool that replies `Hello, Ada!` when given `Ada`.

## 1. Create the Loom Source Project {#init}

From your [development directory](setup.md), run:

```sh
intloom loom init ./my-greeting --name @example/my-greeting
cd my-greeting
npm install
```

`intloom loom init [DIR]` creates a minimal Code entry. Replace the placeholder in `main.ts` before running it; the placeholder builds but reports that the Loom is unimplemented. Add `--usage project` for a project-only Loom.

Replace `main.ts` with:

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
intloom loom build
intloom run ./dist --prompt Ada --json
```

Build checks the source and writes `dist/`. Copy the `runId` from the submission receipt and use it in place of `RUN_ID`:

```sh
intloom result RUN_ID --value --json
```

If `result.status` is `not-ready`, check the same ID again later. Once ready, expect `completed` in `result.outcome.status.reason` and `"Hello, Ada!"` in `result.outcome.value`.

## 3. Change the Default Greeting {#edit}

Replace `"world"` in `main.ts` with `"friend"`. Update the explanation of empty input in `README.md` as well. Rebuild and try an explicit empty object, then a name with surrounding spaces:

```sh
intloom loom build
intloom run ./dist --input '{}' --json
intloom run ./dist --input '{"prompt":" Ada "}' --json
```

Check both new IDs. You should get `Hello, friend!` and `Hello, Ada!`. Check the first ID again and you'll still see the original greeting. Each run has its own input and result.

## 4. Where to Go Next {#next}

This version lets you omit the name. If you want to require a nickname, [design a custom entry and input](entry.md). The published [Hello Loom](../../examples/hello-loom/README.md) uses a `nickname` field and adds the time and weather.

To build something with several steps like Meeting Notes, start with [Designing a Loom](design.md).
