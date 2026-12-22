# Package and declaration

This page describes `0.7` declarations and the supported `0.6` subset. Check [implementation status](status.md) against your installed toolchain.

## Source package

```text
my-loom/
├── package.json
├── loom.yaml
├── README.md
├── main.ts
├── agents/
│   └── writer.ts
├── codes/
│   ├── read-reference.ts
│   └── save-report.ts
├── schemas/
│   └── input.ts
├── skills/
│   └── writing/SKILL.md
├── resources/
│   └── template.md
├── src/
│   └── format.ts
└── test/
    └── format.test.ts
```

Start with `package.json`, `loom.yaml` and `main.ts`. Add the recommended root directories as needed, or organize modules by business domain. Directory names never register components. Import the definitions you use and select the entry in `loom.yaml`.

Put Agent definitions in `agents/` and Code definitions in `codes/`. A Code can serve as a Workflow Step or as an Agent tool; tools require a name and description. Put shared schemas in `schemas/`, supporting business logic in `src/` and tests in `test/`.

Compiler uses fixed strict TypeScript settings and ignores `tsconfig.json`. No compiler setup is needed. Use `.ts` or `.mts` implementations. Relative imports can name the source file or use the corresponding `.js` or `.mjs` extension. Compiler generates declarations; local JavaScript modules and handwritten declaration inputs are unsupported. JSON data is supported with the appropriate import attribute. An explicit resource may include a JavaScript tool script.

Use regular files inside the project for code, resources and Skills. Do not link them or use the root `dist/` as input. The project itself and installed dependencies can be linked. List needed resources in `loom.yaml`, even when they live in `resources/`. Every listed path must exist, including children of listed directories. Selected Skills require the exact filename `SKILL.md`.

Import JSON data from a dedicated file, such as `import settings from "./settings.json" with { type: "json" }`. The root `package.json` and `loom.json` are reserved for package and build metadata. To expose a data type in a declaration, use `export type Settings = typeof import("./settings.json")`. Compiler checks the generated declarations from a consumer's perspective.

## package.json

- `name` is the complete npm package identity; `version` is that package's own semantic version.
- `type` is `"module"`.
- `description` is a short explanation of the capability for users, not its framework implementation.
- `dependencies` contains packages required by emitted JavaScript **or public declarations**, including the SDK and any business libraries they reference.
- `devDependencies` contains author tools. When using the CLI, declare `@intloom/cli` here if the project supplies its own CLI. The CLI owns its Compiler dependency; the Loom does not need to declare Compiler as well.
- A centrally or globally supplied CLI can replace that local tool dependency. It cannot replace an SDK dependency needed to resolve imports in the author's source or published declarations.
- Use installable package versions or URLs for distributable dependencies, not workspace-only paths.
- Loom packages accept `dependencies` and `devDependencies`. Remove `optionalDependencies`, `peerDependencies` and `peerDependenciesMeta`. Compiler checks installed versions of directly imported runtime packages against declared versions, ranges and npm aliases. Install the declared versions before building.
- For Node types, install `@types/node` in `devDependencies` for implementation use or `dependencies` if the delivered types require it. Compiler enables these types automatically.

### SDK dependency

Use `import { z } from "@intloom/loom-sdk/zod"` for the SDK's tested Zod version. You can also declare a compatible `zod` or another schema package yourself. If an exported type directly references such a package, include it in `dependencies`.

Use the SDK's public types rather than copying local versions of them. An SDK dependency belongs in `dependencies` when emitted JavaScript or `.d.ts` files reference it. It can be development-only when it is used solely while authoring and neither kind of published file references it. A Loom with no SDK references need not install it merely to receive Kernel capabilities.

Type-only imports disappear from JavaScript, but not necessarily from declarations. For example, an exported function accepting `CodeContext` still needs that type to be resolvable by a TypeScript consumer. The SDK installed with Compiler does not satisfy the Loom's own dependency contract.

Do not add Kernel, a model framework or a Compiler to a Loom's runtime dependencies merely because Intloom uses them internally. Declare a package only when the Loom actually depends on it.

## loom.yaml

| Field | Required | Meaning |
| --- | --- | --- |
| `schemaVersion` | Yes | Use `"0.7"` for new packages. `"0.6"` continues to build in the original format |
| `name` | Yes | User-facing display name, not the npm identity |
| `entry` or `entries` | Exactly one | Select one module export or, in `"0.7"`, a nonempty map of public Code, Agent or Workflow entries |
| `description` | No | User-facing capability summary |
| `fromEntryInput` | No | Adapter reference for a bare component export. Omit this when using `entry(...)` |
| `agent` | No | Optional conversational Agent definition; runtime availability is covered by the status reference |
| `usage` | No | `standalone` (default), or `project` to require an enabled [Intloom project](runtime.md#package-discovery-and-dependencies) even when the package is installed globally |
| `requireWorkDir` | No | Boolean; omission/`false` does not require the user to select a working directory |
| `permissions` | No | Capability summary; currently `input.read` and `storage.create`. Declared needs are not runtime grants. |
| `output` | No | Static output checks for Code, saved with the Run when accepted. `context.fs.write` with `deliver: true` needs no path declaration here. |
| `resources` | No | Additional package-local files or directories needed at runtime |
| `migrations` | No | In `"0.7"`, map package versions to shared Store migration modules |

Neither declaration supports the `0.5` fields `execution.scope` and YAML `input`. The project file `intloom.json` has its own version.

### Module references

In `loom.yaml`, `entry`, `agent`, `fromEntryInput` and each value in `migrations` must start with `./` and point to a `.ts` or `.mts` implementation relative to the package root. Append `#exportName` to select a named export, as in `./main.ts#run`. The example below selects the default export.

```yaml
schemaVersion: "0.7"
name: Personal welcome
description: Enter a nickname to receive a personal welcome to Intloom.
entry: ./main.ts
```

References must resolve to actual files and exports inside the package. They are not URLs or third-party package references. A schema imported from a library may be re-exported by a package-local module. Modules referenced only by YAML must still be included in the Compiler's module graph.

The compiled `loom.json` includes the permission summary for inspection before execution. Default `LoomInput` includes input-file selection, so its compiled summary includes `input.read`. With a custom schema, declare `input.read` when the caller will supply input files or folders for the Loom. Compiler rejects direct native filesystem and child-process imports in Loom code before loading its definitions. This check is not a security sandbox; use Kernel capabilities for I/O.

### Named entries

Use stable IDs for operations a user can start separately. For example:

```yaml
schemaVersion: "0.7"
name: Notes
usage: project
entries:
  ingest: ./ingest.ts
  query: ./main.ts#query
  lint:
    name: Check notes
    description: Report broken references.
    entry: ./checks.ts#lint
```

Each key is the CLI ID and a TypeScript named export. Match `^[A-Za-z_$][\w$]*$`, excluding `default` and `__proto__`. Renaming an ID affects scripts, imports and history-based drafts. A display `name` defaults to the ID. A single `entry` uses the ID `main`.

A string selects a module export. An object requires `entry` and can add `name`, `description`, `fromEntryInput` and `output`. With `entries`, declare input adapters and output checks on the corresponding operation. Put an adapter on `entry()` when using a wrapper. Each entry owns its schema, input hints, result, Workflow graph and Agent tools. Step names may repeat across Workflows. A single operation is selected automatically. There is no `defaultEntry`.

Share the package, version, project, resources, permissions, settings, Loom Store and migrations. Use `context.entryId` inside Code, tools and dynamic Agent instructions. Each Run executes only the chosen entry. Kernel checks the combined model requirements of all executable entries, including conditional branches. `--step-effort` addresses only the selected Workflow.

### Shared Store migrations

Versions of the same installation share the Loom Store. Keep new releases compatible with existing data whenever possible. For example, a new optional preference can have a default when the key is missing. Declare a migration when you need to convert existing values before the new code runs.

Suppose package version `2.0.0` renames a preference. Add this section to a `0.7` declaration:

```yaml
migrations:
  "2.0.0": "./migrations/v2.ts"
```

In `migrations/v2.ts`:

```ts
import { migration } from "@intloom/loom-sdk";

export default migration({
  async up(store) {
    const old = await store.get("nickname");
    if (old === undefined) return;
    if (typeof old !== "string") throw new Error("Expected a nickname");
    await store.set("displayName", old);
    await store.delete("nickname");
  },
  async validate(store) {
    const name = await store.get("displayName");
    return name === undefined || typeof name === "string";
  },
});
```

Keep the original entry in future releases. If `3.1.0` needs another conversion, append `"3.1.0": "./migrations/v3.ts"`. Use complete semantic versions no higher than the package version. Compiler checks and packages the referenced exports in SemVer order. Module initialization runs during inspection, so put all migration work in the callbacks.

Kernel compares the applied versions with the beginning of the declared list. It rejects missing, reordered or inserted earlier versions. Treat released migrations as immutable. It runs each pending `up` on a staged copy and calls its optional `validate` with only `get` and `list`. Return `true` to accept the result. Throwing or returning `false` from validation keeps the original Store active. A fresh Store starts empty at the current version baseline and skips all callbacks. Initialize new data in normal Loom code.

Only the shared Store participates. Keep Run-scoped values, history, results, files and external services out of migrations. The execution process is unsandboxed and rollback cannot undo external effects. Test a fresh installation, upgrades from each supported layout, invalid data and failure recovery in a separate data directory.

Finish or cancel open Runs using that Store before migration. Resume eligible failed Workflows or explicitly give up continuation. Select the default with `intloom loom use NAME@VERSION` or migrate a local build with `intloom loom migrate ./dist`. Earlier versions without the applied migrations can no longer run against the new data. Their history remains readable.

## Public input

Use `entry()` to type the public schema, optional adapter and selected Code, Agent or Workflow together. Select that export in `loom.yaml` with `entry` or an item in `entries`. Without a custom schema, callers supply `LoomInput`, with optional `prompt`, `files` and `folders`. A custom schema replaces that structure completely.

If Code needs a file or directory, include the path in the public input. The CLI sets `files` with `--file` and `folders` with `--folder`. For Code and Workflow entries, Kernel checks and records separate attachments from `--attach-file` and `--attach-dir` as `inputResources`. They don't populate the public input, and the SDK exposes no attachment list in the execution context.

```ts
import { code, entry } from "@intloom/loom-sdk";
import { z } from "@intloom/loom-sdk/zod";

export default entry({
  inputSchema: z.object({ title: z.string().trim().min(1) }),
  fromEntryInput: async ({ title }) => title,
  exec: code({ fn: (title: string) => title.toUpperCase() }),
});
```

The caller submits `z.input<typeof schema>`. Kernel parses it once and awaits the adapter's JSON result. Without an adapter, Code receives the parsed value directly. The Code definition's own `inputSchema` applies to Steps and tools. An Agent expects a string or `{ prompt, instructions? }`, with default prompt handling described in [Agent invocation](components.md#agent). A Workflow passes the adapted value to its first Step and retains the parsed public value as `step.input`. Put the schema on `workflow(schema)` inside `entry({ exec, fromEntryInput })` for inferred Step views. If the schema lives on `entry`, use `workflow<z.output<typeof schema>>()` for the same views.

You can also export a bare component. A bare Code or Agent can use an exported `inputSchema` in the same module, including a re-export. A bare Workflow uses `workflow(schema)`. It may re-export that same schema as `inputSchema` for consumers. In this form, `fromEntryInput: ./src/adapt.ts#adapt` in YAML can select a separate adapter. Compiler rejects conflicting declarations. In both forms, it checks the adapter's parameter and awaited result against the public schema and target without invoking the function. An explicit Step schema can guard a dynamic value at runtime. Test actual data, including any untyped JavaScript, in a Run.

Clients use the Loom's public input contract. The planned cross-Loom call would use that same contract. Cross-Loom execution is unavailable; avoid relying on another Loom's internal functions or inventing a private input protocol.

### Describe the input and deliver a result

Use `inputDescription` for static text and controls. This example sends the model only the task and returns the caller's reference alongside the reply. The business reference is independent of the `requestId` used to look up a submission receipt.

```ts
import { agent, entry, type InputDescription } from "@intloom/loom-sdk";
import { z } from "@intloom/loom-sdk/zod";

const inputSchema = z.object({
  reference: z.string().trim(),
  task: z.string().trim().min(1),
});
const inputDescription = {
  fields: {
    reference: { label: "Case number", placeholder: "A-12" },
    task: { control: "multiline", description: "Describe the decision." },
  },
} satisfies InputDescription<typeof inputSchema>;

export default entry({
  exec: agent({ instructions: "Summarize the decision in one sentence." }),
  inputSchema,
  inputDescription,
  fromEntryInput: ({ task }) => task,
  toEntryOutput: (reply, input) => ({ reference: input.reference, reply }),
});
```

An inline description infers the submitted shape from `z.input`, including a schema on `workflow(schema)`. With no schema, `InputDescription` describes `LoomInput`. Use `label` and `description` at any node, `fields` for original object keys, and `items` for array elements or a single-element tuple. A field description takes precedence over Zod's `.describe()`. Use `placeholder` for free text or numbers, and `enumLabels` to label some or all existing string choices. Labels never change the values sent to the Loom.

`control` can be `text`, `multiline`, `file` or `folder`. Path controls work with a string, a string array or a one-element string tuple. The original schema determines shape, count, defaults and validation. Selecting a path grants no access. A shared hint must work in each union branch containing that field. Clients can use JSON for complex inputs. Build-time hints omit default, prefault and catch values. Object getters can describe recursion. A `z.lazy()` anywhere in the schema, including `z.json()` or a pipe's output, prevents static projection of public input and tool parameters.

Code and Agent entries can map their successful, validated value with `toEntryOutput(value, input)`. The second argument is the parsed public input before `fromEntryInput`. Return a business value or `outcome(...)` directly, synchronously or asynchronously. Keys such as `data`, `error` and `next` remain ordinary business keys. The component's EXE retains its own result. Failed or interrupted delivery never publishes that result as a fallback. Reusing a component as a Step or tool bypasses both entry adapters. A Workflow always delivers the result of its actual terminal Step.

## User-facing README

A package `README.md` explains:

1. What the Loom does, which operation to choose and when each is useful.
2. What the user supplies and any prerequisites.
3. What the user receives: text, structured information or files.
4. Relevant language, network, permission or availability limitations.

Keep SDK types, build scripts, framework migration notes and implementation evidence in developer documentation, not in the package introduction. A user-facing availability notice is appropriate when an edition is not yet usable.

The package-root `README.md` is included by default when present; it need not appear in `resources`. A missing README does not block checking/building, and Compiler does not generate one automatically. Default inclusion is an agreed contract whose current support is listed in [status](status.md).

## Distribution

Build output is intended to be an independently installable npm package containing ESM, public declarations, `loom.json`, package metadata and needed resources. Preserve the compiled module layout rather than bundling dependencies or copying the whole author project: `.ts` produces `.js`/`.d.ts`, and `.mts` produces `.mjs`/`.d.mts`. Functions and Zod schemas remain executable modules; they are not serialized into JSON. The package entry module retains its original exports rather than manufacturing a default export for a selected named definition.

The installed package exposes its root and `./loom.json`. With `loom.yaml.entry`, the root keeps the selected module and its declarations. With `entries`, Compiler generates a root ESM module and matching declarations for the selected IDs only, for example `import { ingest, query, lint } from "@example/notes"`. Other modules, resources and Skills have no npm subpaths. The source `package.json` does not need an `exports` field; its aliases are not published.

Inside the Loom, use relative paths for local imports and re-exports. Both `check` and `build` reject references to the Loom's own npm name in emitted JavaScript and delivered declarations, including literal `import()` references. With a single `entry`, you can re-export a type from that module:

```ts
// In the entry module of @demo/trip
export type { Model } from "./model.js";

// In a consuming package
import type { Model } from "@demo/trip";
```

`export type { Model }` and `export type *` need only the target's declarations. A value re-export (`export *`) or a side-effect import (`import "./setup.js"`) needs its JavaScript implementation.

`check` and `build` verify that a consumer can import the selected entry and access its public input schema. All delivered declarations must resolve their external types from declared dependencies, even for modules outside the public entry's type graph.

Development tools, author scripts and private project configuration do not belong in the runtime package. Required JavaScript and public-declaration dependencies remain package dependencies. A current-environment load check does not prove independent installation or Kernel execution.

Compiler emits separate JavaScript source maps with the corresponding TypeScript source embedded. It keeps public declarations without declaration maps. Do not embed secrets or private project material in those maps.

### Compiled references and defaults

The optional `fileOperations` list in `loom.json` describes recognizable relative paths in direct file tool calls. Each entry lists `action` (`write`, `mkdir`, `remove`), `path` and `kind` (`file`, `directory`, `path`). A fixed directory prefix can be shown for a dynamic filename. The list participates in `buildId`. Do not duplicate it in YAML. [Project enablement](../../reference/intloom-json.md#init) checks existing paths without executing business code. This preview cannot predict all dynamic paths or enforce access restrictions.

The compiled Loom manifest preserves the declaration version and the package's actual name/version. Its public entry has an explicit package-relative `module`, `export` and `kind` (`code`, `agent` or `workflow`). A custom public `inputSchema` and optional `fromEntryInput` use module/export references. For a wrapped entry, both references point at the entry export. An unwrapped Workflow schema reference additionally selects the entry's `inputSchema` property. Kernel consumes these compiled references directly.

For a single `entry`, Compiler writes `artifact.formatVersion` `1` for `0.6` and `2` for `0.7`, with `artifact.definition`. With `entries`, `0.7` uses format `3` and puts each operation's references, `definition`, `output` and optional `tools` in `entries[ID]`. Both `0.7` forms support Workflow question Steps, opt-in Agent questions and `migrations`.

Each `definition` describes the public input, an optional JSON Schema hint, the Steps and routes, and `requiredModels` across branches. Preview reads it without importing business code. The executable schema still validates input. Projection omits default and catch values and skips hints for lazy schemas. Tool inputs require an object projection, so keep them free of lazy schemas.

Each Agent position in `entryAgent` or `steps[].agent` records its model purpose. The optional `suggestion` records the [reasoning effort](components.md#reasoning-effort) and whether the Agent or Step supplied it. Older builds without these fields retain their original model requirements. Rebuild a Workflow to enable per-Step effort selection.

`artifact.files` lists each delivered file by normalized relative path and SHA-256 digest. It includes `package.json`, module code, declarations, source maps and resources. Compiler hashes the normalized manifest, including that sorted inventory and excluding `artifact.buildId` itself, to produce `buildId`. This covers `loom.json` without making its file digest depend on itself. Dependencies are resolved separately at installation. Rebuild to change packaged content.

Keep `.npmignore`, `.gitignore`, empty directories and files npm excludes from archives out of resources and Skill trees. A nested ignore rule can silently drop other files. Both author commands reject these resources. Before distribution, compare the actual tarball with the inventory plus `loom.json` and test a separate installation.

The optional compiled `tools` metadata contains model-facing parameter projections for the Agent `entry` or individual named Workflow `steps`. The Compiler supplies an empty object schema with no additional properties for a tool without an input schema. This does not modify the underlying Code definition or serialize its executable Zod schema.

Omit absent `inputSchema` and conversational `agent` references rather than writing `null` or placeholder modules. Omitted public input still means the SDK's default `LoomInput`. Normalize `usage` to `standalone`, `requireWorkDir` to `false` and absent resource/Skill collections to empty arrays in output. Files written by a Workflow are runtime facts, not compiled paths in `output`.

The SDK manifest schema owns those defaults. Resource preparation uses common containment, de-duplication and collision rules for default package documents, explicit resources and discovered Skills. A missing optional default README is not an error, but an explicitly declared missing resource is. Do not put absolute author paths, live runtime instances or Kernel execution facts in this manifest.

### Source, build and publishing metadata

The source `package.json` is the author-maintained owner of package identity, dependency declarations, development tools, public package information and any future publishing policy. The generated build manifest has the same package name/version but different responsibilities and paths; do not copy the whole source manifest into it.

- Compiler generates consumption fields such as `loom` and package exports relative to the build root. It preserves required JavaScript/public-declaration dependencies and supplied public information such as description, license, repository, homepage, keywords, author and bugs. User-facing README and license material belong with the package, not with development-only tooling.
- Development dependencies, author scripts and private project configuration stay in the source project. Compiler does not infer a smaller dependency set by deleting declared runtime dependencies merely because a particular import looks unused.
- Publishing policy such as `publishConfig` stays in the source project, not in the build package. Future CLI publishing starts from that project, reads its policy and publishes its build contents. npm does not automatically borrow the source manifest's publishing settings when another directory is submitted. The exact supported settings and CLI behavior remain future design work; Compiler is not a publishing-config interpreter.
- No separate, stricter runtime-only package and publication-specific manifest are required. The build remains a consumable package with its public information, rather than a second minimal artifact that the CLI must reconstruct for publication.

Preserve the source `private` setting in the build manifest. Following npm's convention, `private: true` prevents publication; it is not a request for a restricted-access npm package. The future CLI must respect it and must not remove it or change it to `false` to publish. A missing/false flag does not grant registry access or authorize publication. Publishing also never implies permission to change the name, version, access, registry or account, or copy authentication files into the output.

See the [shared readers](runtime.md#shared-definition-reading), [preparation sequence](authoring.md#4-check-and-build) and [implementation status](status.md) for details and limits. Richer file-artifact semantics and CLI publishing are still pending.
