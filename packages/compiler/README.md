# @intloom/compiler

## Check and build

`check(projectDir, options?)` and `build(projectDir, options?)` share one preparation pipeline. Both require a project directory; neither currently takes any option fields. Argument parsing, presentation and exit status belong to the [author CLI](../../docs/loom-authoring/references/authoring.md#4-check-and-build).

`check` returns `{ passed: true }`; `build` returns `{ built: true, outputDir, loomJson }`, where `outputDir` is absolute and `loomJson` is the content of the emitted `loom.json`. A failure returns the corresponding flag set to `false` and a nonempty `issues` array. Each issue has a code and message, plus a location or suggestion when known. The public types are in `src/contracts.ts`.

## Compilation stages

`src/prepare.ts` owns the lifetime of a temporary working directory. No stage calls the Loom's business callbacks to check their results.

| Stage | Input → result |
| --- | --- |
| `src/resolve.ts` | Project directory → validated package metadata, `loom.yaml` and resolved source references |
| `src/analyze-source.ts` | Source package → compiled ESM, declarations and maps, checked runtime imports, component findings and file locations |
| `src/assemble.ts` | Source and analysis → complete temporary package, including referenced Skills and `loom.json` |
| `src/verify.ts` | Temporary package and analysis → check result from independently loading the delivered package |

`src/typescript.ts` checks the entry against the source's public schema, or `LoomInput` when omitted. Both author commands check the source and generated assertions even when the project's `tsconfig.json` sets or inherits `noCheck: true`. The assertions use Compiler's own SDK dependency; a Loom needs the SDK only when its source or delivered files reference it. Local handwritten declarations in TypeScript's source graph are retained alongside emitted declarations; JavaScript sidecars take precedence over inferred declarations for the same module. Their imports and re-exports, including `import()` types and type-only `require()` imports, must resolve inside the build or name a consumer dependency. An optional manifest adapter is a compile root: check its callability without invoking it or requiring its return type to match the target.

If a handwritten sidecar hides a local JavaScript implementation from TypeScript's graph, Compiler follows the affected relative runtime imports and recompiles with those JavaScript modules as roots. It follows the supported explicit `.ts`, `.mts`, `.js` and `.mjs` paths. Type-only references, including `export type *`, do not pull in a JavaScript sidecar; value re-exports and side-effect imports do. All resulting modules receive the same type, dependency and capability checks.

`src/declarations.ts` checks the declarations that will ship. A package import or triple-slash `reference types` must declare the package supplying its resolved types in `dependencies`, `optionalDependencies` or `peerDependencies`. For example, `export type { Options } from "semver"` needs `@types/semver`; using `semver` in the emitted JavaScript also requires `semver`. A package that supplies its own types can satisfy both. An npm alias must be declared under the referenced alias name. Compiler reads TypeScript's English `--explainFiles` resolution records; if emission introduces an import absent from its source, Compiler resolves it from the staged declarations.

The [Loom distribution contract](../../docs/loom-authoring/references/package.md#distribution) limits npm exports to the entry module and `./loom.json`. Runtime imports and declaration references back to the Loom by its own package name report `PACKAGE_SELF_REFERENCE` against the source file, even if an author-only alias resolves during compilation.

A retained `/// <reference path="…">` must point to a delivered file inside the package. Compiler rebases emitted references to local declarations it copied and reports missing or external targets against the originating source.

After copying sidecars and resolving declaration dependencies, Compiler checks the staged `exports["."].types` and its references with strict NodeNext, `noEmit` and `skipLibCheck: false`. This check does not extend the author config or load unrelated declarations as roots. It reports TypeScript's diagnostic against the originating file with a repair suggestion; line and column are retained for handwritten declarations.

Public declaration imports of Node built-ins require `@types/node` as a consumer dependency; implementation-only built-in imports do not. Consumers enable Node types in their TypeScript configuration when using these declarations.

Analysis prepares metadata and ordinary resources before loading modules. Resource checks inspect both the declared path and its resolved target, so aliases cannot include private configuration or previous build output. Both loads start a fresh Node process and use the same traversal in `src/components/inspect.ts` and SDK readers. Verification reads the on-disk manifests and compares schema references, Skill references and Agent tool parameters across loads.

## Writing dist/

`check` never writes to `dist/`. Compiler sets both `outDir` and `declarationDir` to the temporary package before invoking TypeScript. Failures in any of the four stages preserve existing output. Only after verification does `build` call `writeOutput` in `src/write-output.ts`: it clears the output directory, even when the previous package had a different identity, and copies in the complete prepared package. A failure during this write is reported; previous files are not restored.

## Testing

Build the SDK dependency first. From this package, `bun run typecheck`, `bun run build` and `bun run test` check the public types, emit the library and exercise real projects through `check` and `build`. From the workspace root, `bun run test:e2e` checks the installed CLI and compiler, delivered declarations and installed Looms. Runtime behavior belongs to Kernel and the [authoring contract](../../docs/loom-authoring/README.md).
