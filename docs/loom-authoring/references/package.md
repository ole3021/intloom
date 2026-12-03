# Package and declaration

This page defines the `0.6` author contract. Check [implementation status](status.md) before treating it as an available toolchain.

## Source package

```text
my-loom/
├── package.json
├── loom.yaml
├── README.md
├── src/
│   └── main.ts
└── assets/ or skills/   # only when the business needs them
```

Keep each input schema with the code that owns it, or in a shared module when several definitions use it. Ordinary imported code is compiled as code, not copied wholesale through `resources`.

## package.json

- `name` is the complete npm package identity; `version` is that package's own semantic version.
- `type` is `"module"`.
- `description` is a short explanation of the capability for users, not its framework implementation.
- `dependencies` contains packages required by emitted JavaScript **or public declarations**, including business libraries and child Looms.
- `devDependencies` contains author tools. When using the CLI, declare `@intloom/cli` here if the project supplies its own CLI. The CLI owns its Compiler dependency; the Loom does not need to declare Compiler as well.
- A centrally or globally supplied CLI can replace that local tool dependency. It cannot replace an SDK dependency needed to resolve imports in the author's source or published declarations.
- Use installable package versions or URLs for distributable dependencies, not workspace-only paths.

### SDK dependency

Use the SDK's public types rather than copying local versions of them. An SDK dependency belongs in `dependencies` when emitted JavaScript or `.d.ts` files reference it. It can be development-only when it is used solely while authoring and neither kind of published file references it. A Loom with no SDK references need not install it merely to receive Kernel capabilities.

Type-only imports disappear from JavaScript, but not necessarily from declarations. For example, an exported function accepting `CodeContext` still needs that type to be resolvable by a TypeScript consumer. The SDK installed with Compiler does not satisfy the Loom's own dependency contract.

Do not add Kernel, a model framework or a Compiler to a Loom's runtime dependencies merely because IntLoom uses them internally. Declare a package only when the Loom actually depends on it.

## loom.yaml

| Field | Required | Meaning |
| --- | --- | --- |
| `schemaVersion` | Yes | Declaration format, currently `"0.6"` for this contract |
| `name` | Yes | User-facing display name, not the npm identity |
| `entry` | Yes | Package-local module reference selecting the public Code, Agent or Workflow definition |
| `description` | No | User-facing capability summary |
| `fromEntryInput` | No | Package-local module reference to a function adapting the parsed public input for the selected entry |
| `agent` | No | Optional conversational Agent definition; runtime availability is covered by the status reference |
| `usage` | No | `standalone` (default), or `project` to require an enabled [IntLoom project](runtime.md#package-discovery-and-dependencies) even when the package is installed globally |
| `requireWorkDir` | No | Boolean; omission/`false` does not require the user to select a working directory |
| `permissions` | No | Capability summary; currently `input.read` and `storage.create`. Declared needs are not runtime grants. |
| `output` | No | Static output declarations for Code, saved with the Run when accepted. Files delivered via `context.fs.save` do not need a path declaration here. |
| `resources` | No | Additional package-local files or directories needed at runtime |

The new declaration has no old `execution.scope` or YAML `input` block. The new implementation targets this contract without `0.5` compatibility, migration or old-output recognition. Do not silently ignore or translate old fields. The repository's existing implementation and generated files are not compatibility requirements or templates for this format.

### Module references

Use a concrete package-local `.ts`, `.mts`, `.js` or `.mjs` module. Without `#`, the reference selects its default export; `#exportName` selects a named export:

```yaml
schemaVersion: "0.6"
name: Personal welcome
description: Receive a friendly greeting and a short IntLoom introduction.
entry: ./src/main.ts
```

References must resolve to actual files and exports inside the package. They are not URLs or third-party package references. A schema imported from a library may be re-exported by a package-local module. Modules referenced only by YAML must still be included in the Compiler's module graph.

The compiled `loom.json` includes the permission summary for inspection before execution. Default `LoomInput` includes input-file selection, so its compiled summary includes `input.read`. With a custom schema, declare `input.read` when the caller will supply input files or folders for the Loom. Compiler rejects direct native filesystem and child-process imports in Loom code before loading its definitions. This check is not a security sandbox; use Kernel capabilities for I/O.

## Public input

For a Code or Agent entry, export a Zod schema named `inputSchema` from the entry module (a re-export is sufficient). For a Workflow, pass the schema to `workflow(schema)`; no separate schema export is needed. Without a public schema the input is `LoomInput`, containing optional `prompt`, `files` and `folders`. File and folder inputs identify execution-environment paths.

With `inputSchema`, its input replaces the default structure completely. There is no `fnInput` wrapper, merging with default fields or automatic unwrapping.

The caller submits `z.input<typeof schema>`. Kernel validates it once. With `fromEntryInput: ./src/adapt.ts#adapt`, Kernel then calls the exported function with the parsed value and awaits its JSON result. Code receives that result, an Agent expects a string or `{ prompt, instructions? }`, and a Workflow uses it as the first Step's incoming value. Its `step.input` still exposes the parsed public input. Reusing a component as a Step or tool does not run its package adapter. Compiler checks the adapter reference and callability, without invoking it or proving that the returned value fits the target. Test that connection in a Run. Public Code input is **not** parsed again through `Code.inputSchema`.

The same public input contract applies to client invocations and cross-Loom calls. Do not create a private cross-package input protocol or import another Loom's internal functions instead of its public entry.

## User-facing README

A package `README.md` explains:

1. What the Loom does and when it is useful.
2. What the user supplies and any prerequisites.
3. What the user receives: text, structured information or files.
4. Relevant language, network, permission or availability limitations.

Keep SDK types, build scripts, framework migration notes and implementation evidence in developer documentation, not in the package introduction. A user-facing availability notice is appropriate when an edition is not yet usable.

The package-root `README.md` is included by default when present; it need not appear in `resources`. A missing README does not block checking/building, and Compiler does not generate one automatically. Default inclusion is an agreed contract whose current support is listed in [status](status.md).

## Distribution

Build output is intended to be an independently installable npm package containing ESM, public declarations, `loom.json`, package metadata and needed resources. Preserve the compiled module layout rather than bundling dependencies or copying the whole author project: `.ts` produces `.js`/`.d.ts`, and `.mts` produces `.mjs`/`.d.mts`. Functions and Zod schemas remain executable modules; they are not serialized into JSON. The package entry module retains its original exports rather than manufacturing a default export for a selected named definition.

The installed package has exactly two npm exports: the package root is the module selected by `loom.yaml.entry` (with its declarations), and `./loom.json` is the compiled manifest. Other modules, resources and Skills are accessible at their package-local paths, but have no npm subpaths. The source `package.json` does not need an `exports` field; its aliases are not published.

Inside the Loom, use relative paths for local imports and re-exports. Both `check` and `build` reject references to the Loom's own npm name in emitted JavaScript and delivered declarations, including literal `import()` references. To share a type, re-export it from the entry module:

```ts
// In the entry module of @demo/trip
export type { Model } from "./model.js";

// In a consuming package
import type { Model } from "@demo/trip";
```

`export type { Model }` and `export type *` need only the target's declarations. A value re-export (`export *`) or a side-effect import (`import "./setup.js"`) needs its JavaScript implementation.

`check` and `build` type-check the declarations reachable from the packaged entry without the author's TypeScript aliases or ambient settings. `stripInternal` may remove unused internal types. If it removes `Model` while the entry still re-exports it, both commands report the missing export against the source file. Remove `@internal` from `Model` to keep it public, or remove the public reference. Correct stale re-exports in handwritten `.d.ts` files the same way.

Development tools, author scripts and private project configuration do not belong in the runtime package. Required JavaScript and public-declaration dependencies remain package dependencies. A current-environment load check does not prove independent installation or Kernel execution.

Compiler emits separate JavaScript source maps with the corresponding TypeScript source embedded. It keeps public declarations without declaration maps. Do not embed secrets or private project material in those maps.

### Compiled references and defaults

The compiled Loom manifest uses declaration format `0.6` and the package's actual name/version. Its public entry has an explicit package-relative `module`, `export` and `kind` (`code`, `agent` or `workflow`). A custom public `inputSchema` and optional `fromEntryInput` use module/export references. For a Workflow schema the reference additionally selects the entry's `inputSchema` property. Kernel consumes these compiled references directly.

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
