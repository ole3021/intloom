# intloom.json: Project Configuration {#project}

`intloom.json` lives at the root of a project that uses Looms. It enables packages with `usage: project`, constrains versions, and can store project model selections. A standalone Loom source package doesn't need this file.

## Initialize and Enable {#init}

To try this without a published Loom, follow the [local Notes example](../../skills/loom-develop/references/verification.md#test-a-project-only-loom). It builds the Loom and enables `./dist` in a separate project.

For a project-only Loom from npm, run the commands below in your project directory. Replace `@example/project-loom` and `^1.2` with the package name and version range you trust. If the package is missing locally and globally, `project add` installs it globally.

```sh
intloom project init
intloom project add '@example/project-loom@^1.2'
intloom project list
intloom project status
```

`init` and `project init` create an empty `looms` map, preserve a valid configuration byte for byte, and report invalid JSON or fields. Use `--project DIR` to select another root. No command searches parents or children. Initialize each root before changing settings.

`project add NAME` rechecks the existing source or pins the selected version for a new entry. `project add NAME@RANGE` selects npm explicitly. Check existing paths before confirming. In scripts, `--json` returns `confirmation-required` and exit code 1; repeat with `--confirm` after review. No business code runs or business directories are created at this step. Acknowledgement does not enable overwrites.

`list` shows each installation. To disable a Loom, run `intloom project remove NAME`, replacing `NAME` with the package name. This clears path approvals and keeps business files and installed packages in place.

`project status` checks each operation's model selections, local credentials and reasoning effort. Pending path confirmations and Store issues affect every operation in the package. These checks cannot guarantee that a remote service accepts the key or offers the model.

In `project status --json`, each item in `result.looms` reports `readiness`:

| `readiness` | `ready` | Meaning |
| --- | --- | --- |
| `ready` | `true` | All operations are ready |
| `partial` | `false` | Some operations can run. For example, a Code entry can still run when a review operation lacks a reasoning model |
| `unavailable` | `false` | No operation is ready, or the package could not be loaded |

The command exits `0` when every enabled Loom is ready and `1` if any is `partial` or `unavailable`. For a loaded package, `info.defaultEntry` identifies the default operation when declared. Check `info.entries` for each operation's `entryId`, `ready`, `missingPurposes` and `effortPlan`. A plan can report `unsupported_effort` even when all required models are available.

## File Structure {#fields}

This assumes `@example/project-loom` is an installed project-only Loom. Substitute your actual name and acceptable version range.

```json
{
  "schemaVersion": "0.6",
  "looms": {
    "@example/project-loom": "^1.2.0"
  }
}
```

| Field | Constraints |
| --- | --- |
| `schemaVersion` | Required string `"0.6"` |
| `looms` | Required map of package names to exact versions, npm semantic version ranges, `*` or relative `file:` sources |
| `models?` | Project selections by purpose, overriding the same global purposes. See [model selection](models.md#selection) |
| `providers?` | Project connections keyed by provider type and connection ID (`instance`) |

`*` doesn't opt into prereleases. `latest`, paths, and URLs can't serve as version ranges here. Only the explicitly selected root is checked. Ancestor configuration and `package.json` can't substitute for its `intloom.json`.

## Use a Local Build {#file}

From the Intloom project, run `intloom project add ../notes/dist`. From the Loom source directory, use `intloom project add ./dist --project ../playground`. Keep the `./` prefix: a bare `dist` is a package name and may trigger a global npm install. Both commands resolve the directory from the caller and save its path relative to the real project root:

```json
{
  "schemaVersion": "0.6",
  "looms": {
    "@example/notes": "file:../notes/dist"
  }
}
```

The directory must contain a complete build with `usage: project`, a matching package name and resolvable dependencies. A version range for that name in `package.json` still applies. `project status --json` reports `project-file` as the source. Fix a moved, damaged or incompatible build at its source or bind a new directory. Intloom never builds it, installs it or falls back to npm.

Use `intloom run --package @example/notes --project . --entry read` from the Intloom project for an operation named `read`. Each new Run checks the current build; continuations keep their original copy. Changing entries, versions or sources preserves the Store for the same real project root and package name. Check existing paths and migrations again after a change. `project remove` leaves the build and its data intact.

## Installation Resolution {#resolve}

For npm sources, resolution proceeds in this order:

1. Kernel prefers the package in the selected root's `node_modules`, even without `package.json`. Use your chosen package manager. A broken or incompatible installation must be repaired locally.
2. A declaration under `package.json.dependencies` also allows Node.js lookup of hoisted dependencies. A non-version source requires the actual dependency. Development-only, peer-only and optional declarations are unsupported.
3. If absent, Kernel checks the npm global installation. Both the project range and any npm version requirement apply. Resolve an incompatible global version manually or install a compatible copy in the project.
4. When both installations are absent, `project add` runs `npm install -g` with lifecycle scripts disabled, then verifies the installed Loom before enabling it. This changes the npm global prefix and can make the package available to other projects. It leaves the project's dependencies, lockfiles and `node_modules` untouched. A custom global directory must match `npm root -g` for automatic installation. If you decline path confirmation, the global package remains installed.

## Model Connections for a Project {#providers}

For example, add these fields to the root configuration, replacing the sample endpoint and model ID with a trusted connection:

```json
{
  "schemaVersion": "0.6",
  "looms": {},
  "providers": {
    "openai_compatible": {
      "team": {
        "baseUrl": "https://models.example.org/v1",
        "authMethod": "api_key",
        "apiKeyEnv": "TEAM_MODEL_KEY",
        "models": { "team/chat": {} }
      }
    }
  },
  "models": {
    "default": { "type": "openai_compatible", "instance": "team", "model": "team/chat" }
  }
}
```

Set `TEAM_MODEL_KEY` in a regular `.env` file at that root and exclude it from version control and build resources. The provider worker reads the named value when needed. Review the endpoint before adding a key. Local Looms run with your file access.

Project model references look up project connections first, then global connections by type and ID. An invalid selection or missing key is an error. Unset purposes inherit the complete global selection and connection. Use global authorization for subscriptions. Check `intloom config show --project . --effective`.

## Inspect and Run {#run}

Replace `./my-project` with the project directory, `@example/project-loom` with an enabled package name and `input.json` with your input file. For a Loom with several operations, add `--entry ID` to `run` unless you want to use a declared default.

```sh
intloom loom list --project ./my-project
intloom loom info @example/project-loom --project ./my-project
intloom run --package @example/project-loom --project ./my-project --input-file input.json
```

The project root is the working directory. You can't override it with `--work-dir`. The project must be outside Kernel's data directory. `config model ... --project DIR` changes shared selections, so check the scope first. See [config](../cli/commands/config.md#scope).

`loom info` shows known `write`, `mkdir` and `remove` paths. The compiler can identify literal relative paths, simple constants and stable directory prefixes in direct `context.fs` calls. Dynamic inputs, indirect calls and external tools may be invisible. Treat this as a review aid. On a clone or move to a different real path, review existing paths again and let the Loom rebuild its internal state from project files.

`intloom.json` keeps reviewed file operations in `approvedFileOperations` by package. Review changes to these paths and `file:` sources before trusting a project. Removing a binding clears its approvals. Rebuilding local Kernel data leaves project files and configuration intact. Keep durable business data in the project so a fresh Run can reconstruct auxiliary indexes.
