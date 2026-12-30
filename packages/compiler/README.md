# @intloom/compiler

## Check and build

`check(sourceDir)`, `inspect(sourceDir)` and `build(sourceDir)` share one preparation pipeline. Pass a nonempty directory path, using `"."` for the current directory. An omitted, non-string, empty or NUL-containing argument returns `INVALID_SOURCE_DIR`. A path that cannot be resolved to an accessible directory returns `SOURCE_ERROR`. An options object as the second argument returns `UNSUPPORTED_OPTIONS`. The [verification guide](../../skills/loom-develop/references/verification.md#check-and-build) covers the CLI.

`check` returns `{ passed: true }`. `inspect` returns `{ passed: true, manifest }`. `build` returns `{ built: true, outputDir, manifest }`. The absolute `outputDir` preserves the caller's path, including links to the source directory. Internally the compiler uses the real source directory. `manifest` contains the emitted manifest. Success can include nonempty `warnings` for cleanup failures.

On failure the flag is `false` and `issues` is nonempty. Issues have a code and message, with a source-relative file, field path, one-based line and column and repair suggestion when known. `src/contracts.ts` defines the result types. Presentation and exit status belong to CLI.

## Compilation stages

`packageNameIssue` is shared by source validation and CLI initialization. Both reject Node built-ins and reserved npm names. `src/typescript/program.ts` reserves the source-root `package.json` and `loom.json` for generated metadata. `src/typescript/declarations.ts` accepts references to delivered JSON data and preserves errors from the strict NodeNext consumer. `src/components/inspect.ts` checks input hints against the projected public schema, including definitions whose TypeScript types were erased.

`src/prepare.ts` owns the temporary directory. Each stage consumes the preceding stage's result. `check` and `inspect` go through final verification without writing `dist/`. Preparation loads modules without invoking business callbacks. Both module inspection processes omit the host’s `TAVILY_API_KEY` from the inherited environment. They still execute module initialization code with local account permissions.

| Stage | Responsibility |
| --- | --- |
| `src/source/package.ts` | Read package metadata and `loom.yaml`; resolve entries, the optional main Agent, adapters and migration exports |
| `src/analyze-source.ts` | Compile ESM, declarations and source maps; prepare ordinary resources; check imports, declarations and definitions |
| `src/output/assemble.ts` | Copy selected Skills, check the inventory and write `loom.json` |
| `src/output/verify.ts` | Load the completed package independently and compare definitions and file contents |

`src/source/read.ts` reports declaration issues from `loom.yaml` and `package.json` in that order. `SOURCE_ERROR` covers unreadable files, `INVALID_YAML` and `INVALID_JSON` cover parsing, and `INVALID_DECLARATION` covers schema violations and unusable npm identities. `package-json.ts` detects duplicate keys before materialization, including nested and escaped equivalents.

`checkPackageForInit` uses the same package reader to check an existing source package and its SDK dependency before the CLI creates files.

Compiler copies `loomProtocol: "0.8"` into `loom.json` and writes [artifact format 5](../../docs/reference/artifact.md). A single `entry` becomes `entries.main`. The SDK emits `definition.steps` as a recursive tree. Check `definition.result.schema` for Workflow results and `output` for declared file checks. Executable callbacks stay in the modules.

With `entries`, the SDK checks that an optional `defaultEntry` matches a declared ID. Both `inspect` and `build` preserve the ID in `manifest.defaultEntry` and include it in the build ID. Omitting the field leaves it absent regardless of entry order. Using it with `entry` fails validation.

For `entries`, check each input and adapter independently. Both inspection passes cover every declared operation. A Workflow supplies both schemas and rejects entry adapters. Use the SDK's `walkWorkflow` to find Agents inside loops and child calls. Model and tool references use static paths. The package shares resources, Skills and a single file inventory. `src/output/manifest.ts` selects `./intloom-entries.js` as the generated root with matching declarations. Only declared IDs are exported. A single `entry` keeps its original module exports.

`src/typescript/file-operations.ts` inspects emitted modules for direct `fs.write`, `fs.mkdir` and `fs.remove` calls. It records known relative paths and stable directory prefixes as optional `fileOperations` in `loom.json`. `test/artifact.test.ts` checks deterministic ordering and dynamic inputs. Kernel owns path confirmation and write behavior.

The [source contract](../../skills/loom-develop/references/package.md#source-package) is independent of directory names. `src/typescript/program.ts` uses fixed strict NodeNext options, ignoring the author's `tsconfig.json`. It enables Node types for a declared `@types/node`. The generated assertions in `assertions.ts` import every manifest root. They use the author's declared and installed SDK when available to preserve the identity of its unique symbols, falling back to Compiler's SDK. The `--listFiles` pass checks `.ts`, `.mts` and JSON inputs. Reject local handwritten declarations, JavaScript implementations, links, private paths and root output (`OUTPUT_AS_INPUT`). Installed dependencies may be linked.

The source reader parses `dependencies` once with npm's specifier parser. Local references and invalid specs return `LOCAL_DEPENDENCY` and `INVALID_DEPENDENCY`. The Loom itself cannot declare optional or peer dependencies or peer metadata. `devDependencies` stay in the source project. `src/typescript/imports.ts` checks emitted static imports and literal dynamic imports, including package self-references, managed capabilities and JSON attributes. Installed names and versions are checked against direct SemVer specs and npm aliases. Tags, remote URLs and transitive resolution are outside this version check.

`src/typescript/declarations.ts` checks `exports["."].types` with a strict consumer selecting the entry value. Use the staged declarations' English `--explainFiles` records to identify type providers, including `@types` packages and aliases. External references outside that graph get a separate resolution pass so they cannot introduce ambient types into the consumer. A later check uses the original consumer config to verify access to the public schema and `parse` at the location found by inspection.

`src/components/inspect.ts` loads emitted modules, then uses SDK readers on the selected entry, main Agent and composed components. Unselected exports do not register definitions or Skills. Each of the two Node processes has 30 seconds, its own result file and must exit normally with a valid result. Standard output is discarded; failure diagnostics retain up to the last 8 KiB of standard error. Module initialization runs with process permissions.

`src/resources/` validates every explicit resource, including a child covered by a parent. A selected Skill needs an exact `SKILL.md`. Reject symbolic links, collisions, empty directories and files excluded by npm. `src/output/inventory.ts` checks file paths and SHA-256 digests across both loads. Only files actually copied for selected Skills may be added after discovery. `manifest.ts` seals the inventory and normalized metadata into the [artifact](../../skills/loom-develop/references/package.md#compiled-references-and-defaults). Source maps use the published layout. The final load must preserve all files, including `loom.json`, and the SDK's definition, adapter, schema, Skill and tool projections.

## Writing dist/

`src/output/replace.ts` moves the previous directory aside, then renames the verified package into place. Readers may see a briefly missing path between renames. A write failure reports `OUTPUT_WRITE_FAILED` and attempts restoration. If restoration fails, `OUTPUT_RESTORE_FAILED` identifies the retained `.intloom-previous-*/dist` backup. Once the package is in place, cleanup failures return `CLEANUP_FAILED` warnings. On failure any cleanup diagnostics follow the primary error.

## Testing

Build SDK first. Run `bun run typecheck`, `bun run build` and `bun run test` in this package. The build clears its own `dist/` before emitting. The npm archive includes the sources referenced by the library's JavaScript maps. From the workspace root, `bun run verify` checks the archive contents and maps, installed CLI, strict declaration consumption and independent Loom runs. A local Compiler check does not install dependencies or execute a Kernel Run.
