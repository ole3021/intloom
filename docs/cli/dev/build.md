# Building a Runnable Package: loom build {#build}

`intloom loom build` assembles the source and resources into an installable package. A successful build replaces the entire `dist/` directory in your source project. Keep files you need to preserve elsewhere.

## Build the Current Loom {#command}

```sh
intloom loom build --json
```

`intloom loom build` checks declarations, TypeScript, dependencies, components and resources before replacing `dist/`. Failed preparation leaves previous output in place. From the parent directory, run `intloom loom build ./my-greeting`. Only build trusted source: inspection imports modules with local privileges.

## Inspect the Output {#output}

On success, `result.built` is `true`, `result.outputDir` is an absolute path, and `result.manifest` contains the compiled manifest. Open `dist/` and check:

- The package name, version, and entry in `package.json` and `loom.json`.
- JavaScript for the entry, type declarations, source maps, and the resources and Skills you need.
- Whether the included instructions still tell a user how to finish the task.

A build doesn't publish the package. It preserves `private: true` from the source project. For installation checks, see [Distributing a Loom](../../develop/distribution.md).

## If a Build Fails {#failure}

Failed preparation leaves the previous output in place. Check `result.issues` before testing so you don't accidentally verify an old build. If you see `OUTPUT_RESTORE_FAILED`, use the diagnostic path to find the backup of the previous directory.

Successful results can include `warnings` about temporary file cleanup. Check those messages and the output location before [running the new build](run.md).
