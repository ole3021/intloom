# Build Artifacts and loom.json {#artifact}

`dist/` is the installable package root. `dist/loom.json` describes the selected exports, public input, model requirements, resources, and file inventory. The executable functions and Zod schemas remain in the JavaScript modules.

## Package Contents {#files}

| Path | Purpose |
| --- | --- |
| `package.json` | npm package manifest: identity, runtime and declaration dependencies, public metadata, and generated exports |
| `loom.json` | Loom manifest: compiled entries, resources and artifact metadata |
| `*.js`, `*.mjs` | ESM implementations, preserving module layout |
| `*.d.ts`, `*.d.mts` | Type declarations for consumers |
| `*.js.map`, `*.mjs.map` | Source maps with embedded TypeScript source |
| `README.md`, resources, Skills | Root README when present, explicit resources, and selected Skill trees |

The package exposes exactly two npm paths: the root `.` and `./loom.json`. With `entry`, the root preserves the selected module's exports and types. With `entries`, Compiler generates a root module and declarations exporting only the selected definitions by ID, for example `import { ingest, query, lint } from "@example/notes"`. Neither form invents a default export. Development scripts, `devDependencies`, and `publishConfig` stay in the source project. The build preserves `private`.

## Compiled References {#references}

With `loomProtocol: "0.8"`, `migrations` maps package versions to compiled module and export references. Workflow questions and opt-in Agent questions appear in the definition. Compiler checks the modules without running a migration.

`package.name` and `package.version` identify the package. Each `entries[ID].entry` selects a module, export and kind (`code`, `agent` or `workflow`).

Compiler copies an explicit `defaultEntry` into `loom.json` at the top level. The ID contributes to `artifact.buildId`. It selects the operation for a new Run and leaves the package's JavaScript exports unchanged.

`skills` records paths and metadata. Optional `tools.entry` and `tools.steps` supply parameter projections. The manifest carries no live model connection, credentials, Run records, or dynamically saved file paths.

## Artifact Fields {#inventory}

Compiler copies `loomProtocol: "0.8"` into `loom.json` and writes artifact format `5`. A single `entry` becomes `entries.main`. `entries[ID].output` describes file checks. The Workflow's business result schema is in `entries[ID].definition.result.schema`. Agents in `tools.steps` use static paths such as `documents.review.check`. Executable callbacks stay in the modules.

| Field | Contract |
| --- | --- |
| `formatVersion` | `5` |
| `files` | Sorted, unique `{ path, sha256 }` entries, including `package.json` and excluding `loom.json` |
| `buildId` | SHA-256 of the normalized manifest including the inventory, excluding the ID itself |
| `definition.input` | `kind` of `default` or `custom`, optional `schema` hint and `display` information |
| `definition.result.schema` | Required for a Workflow, as is `definition.input.schema` |
| `definition.requiredPurposes` | Distinct required purposes across branches, loops and child calls |
| `definition.entryAgent?`, `definition.steps?` | Agent metadata and the recursive tree of Code, Agent, Ask, Map, loop and Workflow nodes. Loops and children contain `steps`. Children include both schemas. Routes carry a target or cases with `by` or `select: true` |
| `definition.mapOutput?` | `true` when the entry has an output adapter |

Rebuild after changing packaged files. A build ID covers the submitted package; Kernel's installation ID also accounts for resolved dependencies. For verification, compare the archive with `artifact.files` plus `loom.json` and [install it separately](../develop/distribution.md#consumer). See [build and load internals](../internals/loading.md).
