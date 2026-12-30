# loom.yaml: Loom Declaration {#manifest}

Declare the protocol, entry, usage, working directory and resources in the package root. Meeting Notes uses:

```yaml
loomProtocol: "0.8"
name: Meeting Notes
description: Turn meeting text into reviewed Markdown minutes and a short summary.
entry: ./main.ts
permissions:
  - input.read
  - storage.create
```

## Fields {#fields}

| Name | Type, default, and purpose |
| --- | --- |
| `loomProtocol` | Required string `"0.8"`; keep the quotes |
| `name` | Nonblank display name, trimmed |
| `entry` or `entries` | Exactly one. A module reference for one entry, or a nonempty map of named operations in `"0.8"` |
| `defaultEntry?` | A key in `entries` to use when the caller omits `--entry`. Omit with `entry` |
| `description?` | User-facing description |
| `mapInput?` | Input adapter for a bare Code or Agent. For a wrapped Code or Agent, declare it on `entry()`. Workflows reject entry adapters |
| `agent?` | Optional main Agent reference. Conversational execution remains unavailable |
| `usage?` | `standalone` by default, or `project` for a Loom that must be enabled in a project |
| `requireWorkDir?` | Boolean, default `false`. A standalone Loom setting this to `true` needs a usable requested or saved directory |
| `permissions?` | Array of `input.read` and `storage.create`, default `[]` in source |
| `output?` | Static output declarations for Code, default `{}`. See [file delivery](files.md#declared) |
| `resources?` | Array of relative file or directory paths, default `[]` |
| `migrations?` | In `"0.8"`, map complete package versions to [shared Store migration modules](../../skills/loom-develop/references/package.md#shared-store-migrations). Append changes in SemVer order |

Omit YAML `input`, `inputSchema`, and legacy `execution.scope`. Declare public input in the [entry module](entry.md).

## Named Entries {#entries}

```yaml
loomProtocol: "0.8"
name: Notes
usage: project
defaultEntry: query
entries:
  ingest: ./ingest.ts
  query: ./main.ts#query
  lint:
    name: Check notes
    description: List broken references.
    entry: ./checks.ts#lint
```

With `defaultEntry: query`, `run` uses `query` even though `ingest` comes first. Pass `--entry lint` to run the check instead. Inspection and build fail if `defaultEntry` refers to an unknown ID or appears alongside `entry`.

A sole entry is selected automatically. A single item in `entries` keeps its ID. For several entries without a default, the caller must choose one. See [version requirements](versions.md#update) before distributing a Loom with a default.

Each key is a stable ID and the package's named export. Use an ASCII letter, `_` or `$` first, then letters, digits, `_` or `$`. Avoid the reserved IDs `default` and `__proto__`. If `name` is absent, the interface displays the ID. A single `entry` has ID `main`.

Each value selects a module directly or supplies an object with `entry`, optional `name`, `description`, `mapInput` and `output`. With `entries`, put adapters and outputs on the relevant entry. Each operation can have its own input, tools and Step names. Settings, permissions, resources, migrations and shared data belong to the package. See [a working example](../develop/entry.md#operations).

## Module References {#modules}

References start with `./` and select a `.ts` or `.mts` implementation inside the package. `./main.ts` selects the default export. `./main.ts#review` selects the named export `review`. Package names, URLs, declaration files, and paths outside the package are invalid. The values selected by `entry`, `agent`, and `mapInput` must match their respective types.

## Resources and Permission Summary {#resources}

List ordinary resources explicitly, for example `resources: ["./resources/template.md"]`. The root `README.md` is included when present. Selected [Skills](skills.md) are included separately. Avoid symbolic links, `..`, backslashes, globs, empty directories, and files npm excludes. The root `dist/` can't serve as an input.

Default `LoomInput` supports file selection, so the compiled summary includes `input.read`. Declare it explicitly when custom input supplies user files. Permissions describe intended use. They currently provide no process isolation or per-operation approval.
