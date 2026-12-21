# loom.yaml: Loom Declaration {#manifest}

The source package's root `loom.yaml` selects the public entry and declares usage, working directory requirements, and resources. New packages use `0.7`. Meeting Notes illustrates the supported `0.6` declaration:

```yaml
schemaVersion: "0.6"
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
| `schemaVersion` | String `"0.7"` or `"0.6"`. Keep the quotes |
| `name` | Nonblank display name, trimmed |
| `entry` | Module reference selecting the public entry |
| `description?` | User-facing description |
| `fromEntryInput?` | Input adapter reference for a bare component. With `entry()`, declare it in code |
| `agent?` | Optional main Agent reference. Conversational execution remains unavailable |
| `usage?` | `standalone` by default, or `project` for a Loom that must be enabled in a project |
| `requireWorkDir?` | Boolean, default `false`. A standalone Loom setting this to `true` needs a usable requested or saved directory |
| `permissions?` | Array of `input.read` and `storage.create`, default `[]` in source |
| `output?` | Static output declarations for Code, default `{}`. See [file delivery](files.md#declared) |
| `resources?` | Array of relative file or directory paths, default `[]` |
| `migrations?` | In `"0.7"`, map complete package versions to [shared Store migration modules](../loom-authoring/references/package.md#shared-store-migrations). Append changes in SemVer order |

Omit YAML `input`, `inputSchema`, and legacy `execution.scope`. Declare public input in the [entry module](entry.md).

## Module References {#modules}

References start with `./` and select a `.ts` or `.mts` implementation inside the package. `./main.ts` selects the default export. `./main.ts#review` selects the named export `review`. Package names, URLs, declaration files, and paths outside the package are invalid. The values selected by `entry`, `agent`, and `fromEntryInput` must match their respective types.

## Resources and Permission Summary {#resources}

List ordinary resources explicitly, for example `resources: ["./resources/template.md"]`. The root `README.md` is included when present. Selected [Skills](skills.md) are included separately. Avoid symbolic links, `..`, backslashes, globs, empty directories, and files npm excludes. The root `dist/` can't serve as an input.

Default `LoomInput` supports file selection, so the compiled summary includes `input.read`. Declare it explicitly when custom input supplies user files. Permissions describe intended use. They currently provide no process isolation or per-operation approval.
