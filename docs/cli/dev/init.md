# Creating a Loom Package: dev init {#init}

`intloom dev init DIR` creates a standalone Loom in a new directory. The starter uses Code to turn a name into a greeting and needs no model.

## Choose a Directory and Package Name {#name}

```sh
intloom dev init ./my-greeting --name @example/my-greeting
```

`./my-greeting` is the directory to create. `@example/my-greeting` is the package name. Omit `--name` to use the directory name. Choose a valid npm name that avoids reserved names and Node.js built-ins. `intloom init` now [initializes an existing project](../../reference/intloom-json.md#init).

The destination must be new. Even an empty existing directory won't be overwritten. With `--json`, success includes `projectDir` and `result.name`.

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
