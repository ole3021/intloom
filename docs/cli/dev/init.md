# Creating a Loom Package: dev init {#init}

`intloom dev init [DIR]` creates Loom source files. The starter uses Code to turn a name into a greeting and needs no model. It runs standalone by default. Add `--project` to create a Loom for use in an enabled project.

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
| `main.ts` | Logic for generating a greeting from `prompt` |
| `README.md` | Input instructions and expected results for users |

`dev init` leaves dependency installation and service startup to you. Enter the directory, install the declared SDK, and [check the project](check.md):

```sh
cd my-greeting
npm install
intloom dev check
```

This creates a Loom source package. To run several Looms in a shared work project, see [intloom.json](../../reference/intloom-json.md).
