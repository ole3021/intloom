# Creating a Loom Package: dev init {#init}

`intloom dev init [DIR]` creates a minimal Code entry. Replace the placeholder in `main.ts` before running it; the placeholder builds but reports that the Loom is unimplemented. Add `--project` for a project Loom.

## Choose a Directory and Package Name {#name}

```sh
intloom dev init ./my-greeting --name @example/my-greeting
```

`./my-greeting` can be new or existing. Omit the directory or pass `.` to work in the current directory. `@example/my-greeting` is the package name. Without `--name`, the CLI uses the existing package name or the directory name. Choose a valid npm name that avoids reserved names and Node.js built-ins.

In an existing repository, `intloom dev init . --project` preserves Git metadata, the license, any README and unrelated files. It reuses `package.json` unchanged if it meets the [package requirements](../../loom-authoring/references/package.md#packagejson), declares a compatible `@intloom/loom-sdk` in `dependencies` and matches any explicit name. A conflict there or an existing `loom.yaml`, `loom.json` or `main.ts` stops initialization before writing.

Here `--project` sets `usage: project` and takes no value. Use `intloom init` to [initialize the separate working project](../../reference/intloom-json.md#init). With `--json`, success includes `projectDir` and `result.name`.

## What's Created? {#files}

| File | What you can change |
| --- | --- |
| `package.json` | Package name, version, description, and dependencies. Starts with `private: true` |
| `loom.yaml` | Display name, purpose, and entry location |
| `main.ts` | Replace the placeholder with your operation |
| `README.md` | Add input instructions and expected results if a README is missing |

Install the SDK, implement the entry, [inspect the structure](inspect.md) and build:

```sh
cd my-greeting
npm install
intloom dev inspect
intloom dev build
```

This creates a Loom source package. To run several Looms in a shared work project, see [intloom.json](../../reference/intloom-json.md).
