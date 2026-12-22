# Creating a Loom Package: loom init {#init}

`intloom loom init [DIR]` creates a minimal Code entry. Replace the placeholder in `main.ts` before running it; the placeholder builds but reports that the Loom is unimplemented. Add `--usage project` for a project-only Loom.

## Choose a Directory and Package Name {#name}

```sh
intloom loom init ./my-greeting --name @example/my-greeting
```

`./my-greeting` can be new or existing. Omit the directory or pass `.` to work in the current directory. `@example/my-greeting` is the package name. Without `--name`, the CLI uses the existing package name or the directory name. Choose a valid npm name that avoids reserved names and Node.js built-ins.

In an existing repository, `intloom loom init . --usage project` preserves Git metadata, the license, any README and unrelated files. It reuses `package.json` unchanged if it meets the [package requirements](../../loom-authoring/references/package.md#packagejson), declares a compatible `@intloom/loom-sdk` in `dependencies` and matches any explicit name. A conflict there or an existing `loom.yaml`, `loom.json` or `main.ts` stops initialization before writing.

The default is `--usage standalone`. With `--usage project`, the CLI writes `usage: project` to `loom.yaml`. Use `intloom project init` to [initialize the Intloom project](../../reference/intloom-json.md#init) where you will enable the Loom. `--project DIR` selects that project in commands such as `project add`. A successful `--json` receipt includes `sourceDir` and `result.name`. For a project-only Loom, `result.usage` is `project`.

Intloom 0.8 also accepts `dev init`, `dev inspect` and `dev build` for existing scripts. They keep their original `command` names in JSON. Only `dev init` accepts the old `--project` flag without a value. Use `loom init --usage project` in new scripts. Mixing the two forms fails before writing files.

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
intloom loom inspect
intloom loom build
```

This creates a Loom source project. To enable several Looms in one Intloom project, see [intloom.json](../../reference/intloom-json.md).
