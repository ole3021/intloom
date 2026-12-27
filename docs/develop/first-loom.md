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

`code()` defines a component that runs a function. Here, `fn` reads `prompt` from the default input, trims whitespace around the name and returns the greeting.

Under the title in `README.md`, add a note for users: “Pass a name in `prompt` to get a greeting. If you omit the name or leave it blank, the Loom returns `Hello, world!`.”

## 2. Check, Build, and Run {#build}

```sh
intloom loom build
intloom run ./dist --prompt Ada --json
intloom run ./dist --input '{}' --json
```

Build checks the source and writes `dist/`. Save the `runId` from each submission receipt. Run this command for each ID, replacing `RUN_ID`:

```sh
intloom result RUN_ID --value --json
```

If `result.status` is `not-ready`, check the same ID again later. Both Runs should finish with `result.outcome.status.reason` set to `completed`. Check `result.outcome.value`: expect `"Hello, Ada!"` for `Ada` and `"Hello, world!"` for `{}`.

## 3. Change the Default Greeting {#edit}

Replace `"world"` in `main.ts` with `"friend"`. Update the explanation of empty input in `README.md` as well. Rebuild and try an explicit empty object, then a name with surrounding spaces:

```sh
intloom loom build
intloom run ./dist --input '{}' --json
intloom run ./dist --input '{"prompt":" Ada "}' --json
```

Check both new IDs. You should get `Hello, friend!` and `Hello, Ada!`. Look up the earlier Run with `{}` again. Its result is still `Hello, world!`.

## 4. Where to Go Next {#next}

This version lets you omit the name. If you want to require a nickname, [design a custom entry and input](entry.md). The published [Hello Loom](../../examples/hello-loom/README.md) uses a `nickname` field and adds the time and weather.

To build something with several steps like Meeting Notes, start with [Designing a Loom](design.md).
