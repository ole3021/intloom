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

`src/typescript.ts` checks the entry against the source's public schema, or `LoomInput` when omitted. An optional manifest adapter is a compile root: check its callability without invoking it or requiring its return type to match the target. Analysis prepares metadata and ordinary resources before loading modules. Both loads start a fresh Node process and use the same traversal in `src/components/inspect.ts` and SDK readers. Verification reads the on-disk manifests and compares schema references, Skill references and Agent tool parameters across loads.

## Writing dist/

`check` never writes to `dist/`. Failures in any of the four stages preserve existing output. Only after verification does `build` call `writeOutput` in `src/write-output.ts`: it clears the output directory, even when the previous package had a different identity, and copies in the complete prepared package. A failure during this write is reported; previous files are not restored.

## Testing

Build the SDK dependency first. From this package, `bun run typecheck`, `bun run build` and `bun run test` check the public types, emit the library and exercise real projects through `check` and `build`. From the workspace root, `bun run test:e2e` checks the installed CLI and compiler, delivered declarations and installed Looms. Runtime behavior belongs to Kernel and the [authoring contract](../../docs/loom-authoring/README.md).
