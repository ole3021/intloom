# @intloom/compiler

The checking and build backend used by IntLoom authoring commands. It prepares project code, definitions, metadata and resources for distributable npm packages. The installed backend runs on the Node.js releases supported in [package.json](package.json); consumers do not need Bun to invoke it.

## Contract support

The [Loom authoring reference](../../docs/loom-authoring/README.md) owns the package contract. Compiler accepts declaration format `0.6` without upgrading legacy declarations or output. The [implementation-status reference](../../docs/loom-authoring/references/status.md) distinguishes build checks from runtime support.

## Commands and library

Prefer the CLI's author entry points:

```sh
intloom check ./my-loom
intloom check ./my-loom --details
intloom build ./my-loom
```

Compiler also provides `intloom-build check` and `intloom-build build` for direct use. With no arguments, `intloom-build` builds the current directory. Check/build accept an optional directory, defaulting to `.`. Both CLIs use the same command implementation; exit codes are 0 for success, 1 for project/check/build failures and 2 for usage errors.

```ts
import { build, check } from "@intloom/compiler";

const result = await check({ projectDir: "./my-loom" });
if (!result.ok) console.error(result.diagnostics);

const built = await build({ projectDir: "./my-loom" });
if (built.ok) console.log(built.outputDir);
```

Library results are discriminated by `ok`. Success includes the manifest/inspection and empty diagnostics; failure includes diagnostics with a code, message and available file/field/line location. `--details` displays discovered definitions, the permission summary, Skills and resources. A check result does not certify business behavior.

## Preparation and output

Check and build share preparation. Compiler type-checks and emits the referenced module graph, including modules referenced only by `inputSchema`. It discovers definitions in a fresh process, prepares remaining materials and loads the completed package in a second fresh process.

Compiler rejects direct native filesystem and child-process imports in emitted Loom modules before inspection. **Both inspections still execute module top-level code.** This is a static check and the processes are lifecycle/cache boundaries, not security sandboxes or Kernel RUNs. Compiler does not proactively invoke business functions, dynamic task instructions, schema callbacks or models; authors must keep business I/O inside execution functions.

The optional project `tsconfig.json` is inherited. Current compilation enforces strict NodeNext/ES2022 checking, declaration emission, checked JavaScript and relative TypeScript import rewriting. Definitions/resources outside the referenced graph need explicit preparation; arbitrary business behavior is not statically evaluated.

Check prepares temporary output and removes it without replacing `dist/`. Failed preparation preserves previous formal output. A successful build replaces compatible output from the same Loom and removes stale artifacts. Move an incompatible or unrelated nonempty `dist/` aside before building; Compiler does not overwrite it or upgrade it in place.

Build output contains package metadata, `loom.json`, ESM, public declarations and prepared resources. Dependencies are not bundled; runtime, optional and peer dependencies remain in package metadata, while author scripts and development dependencies are omitted. Only installable dependency specs belong in distributable output. Functions and schemas stay in executable modules rather than being serialized into JSON.

See the [package reference](../../docs/loom-authoring/references/package.md#distribution) and [verification guide](../../docs/loom-authoring/references/authoring.md#5-verify-what-will-be-delivered) for references, source maps and output metadata. Pack the successfully built output, not author source; independent installation and Kernel execution are not steps of Compiler preparation.
