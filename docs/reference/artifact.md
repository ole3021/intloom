# Build Artifacts and loom.json {#artifact}

`dist/` is the installable package root. `dist/loom.json` describes the selected exports, public input, model requirements, resources, and file inventory. The executable functions and Zod schemas remain in the JavaScript modules.

## Package Contents {#files}

| Path | Purpose |
| --- | --- |
| `package.json` | Identity, runtime and declaration dependencies, public metadata, and generated exports |
| `loom.json` | Compiled declaration and artifact metadata |
| `*.js`, `*.mjs` | ESM implementations, preserving module layout |
| `*.d.ts`, `*.d.mts` | Type declarations for consumers |
| `*.js.map`, `*.mjs.map` | Source maps with embedded TypeScript source |
| `README.md`, resources, Skills | Root README when present, explicit resources, and selected Skill trees |

The package exposes exactly two npm paths: the root `.` and `./loom.json`. With `entry`, the root preserves the selected module's exports and types. With `entries`, Compiler generates a root module and declarations exporting only the selected definitions by ID, for example `import { ingest, query, lint } from "@example/notes"`. Neither form invents a default export. Development scripts, `devDependencies`, and `publishConfig` stay in the source project. The build preserves `private`.

## Compiled References {#references}

With `schemaVersion: "0.7"`, `migrations` maps package versions to compiled module and export references. Workflow questions and opt-in Agent questions appear in the definition. Compiler checks the modules without running a migration.

`package.name` and `package.version` identify the npm package. `name` is the display name. `entry` gives `module`, `export`, and `kind` (`code`, `agent`, or `workflow`). `inputSchema` and `fromEntryInput` refer to exports when present. A bare Workflow schema can select the `inputSchema` property.

`skills` records paths and metadata. Optional `tools.entry` and `tools.steps` supply parameter projections. The manifest carries no live model connection, credentials, Run records, or dynamically saved file paths.

## Artifact Fields {#inventory}

Formats `1` and `2` keep `definition` under `artifact`. Format `3` keeps each `definition` under `entries[ID]` alongside that operation's `entry`, `output`, optional adapters, input schema and tools. The package has one inventory and one build ID.

| Field | Contract |
| --- | --- |
| `formatVersion` | Number `1` for `schemaVersion: "0.6"`, `2` or `3` for `schemaVersion: "0.7"` |
| `files` | Sorted, unique `{ path, sha256 }` entries, including `package.json` and excluding `loom.json` |
| `buildId` | SHA-256 of the normalized manifest including the inventory, excluding the ID itself |
| `definition.input` | `kind` of `default` or `custom`, optional `schema` hint and `display` information |
| `definition.requiredModels` | Distinct required purposes across all branches |
| `definition.entryAgent?`, `definition.steps?` | Agent position information, step names, component kinds, suggestions, and route maps as applicable |
| `definition.toEntryOutput?` | `true` when the entry has an output adapter |

Rebuild after changing packaged files. A build ID covers the submitted package; Kernel's installation ID also accounts for resolved dependencies. For verification, compare the archive with `artifact.files` plus `loom.json` and [install it separately](../develop/distribution.md#consumer). See [build and load internals](../internals/loading.md).
