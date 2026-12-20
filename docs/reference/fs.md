# context.fs: FileTools {#fs}

`context.fs` provides asynchronous UTF-8 file and directory operations. Each method takes one object. Relative `path` and `directory` strings resolve against `context.workDir`. Absolute paths refer to the local execution environment.

## Methods {#methods}

The last column shows the value after `await`. Paths, content, descriptions, and prefixes are strings. Flags are booleans.

| Method | Arguments | Resolved value |
| --- | --- | --- |
| `read` | `{ path }` | File contents as `string` |
| `write` | `{ path, content }` | `void`. Creates or replaces a file without a delivery receipt |
| `save` | `{ path, content, description?, overwrite? }` | `void`. Preserves existing files by default and registers eligible deliveries |
| `mkdir` | `{ path }` | `void`. Creates missing directories recursively |
| `stat` | `{ path, followSymlinks? }` | `FileInfo` or `null` for a missing path. Default inspects the link itself |
| `list` | `{ path }` | `readonly DirectoryEntry[]` for immediate children |
| `mkdtemp` | `{ directory, prefix? }` | Absolute path to a new temporary directory; default prefix `loom-` |
| `remove` | `{ path, recursive? }` | `void`. Missing paths are allowed. Default: `recursive: false` |

`FileInfo` contains `type` and numeric `size` in bytes. `DirectoryEntry` contains `name` and `type`. The possible types are `file`, `directory`, `symlink`, and `other`. A supplied temporary prefix must contain only letters A–Z or a–z, digits, `_`, or `-`, with at least one character.

## Saving a Deliverable {#save}

```ts
await context.fs.mkdir({ path: "minutes" });
await context.fs.save({
  path: "minutes/review.md",
  content: "# Review\n",
  description: "Reviewed minutes",
});
```

Create the parent directory first. On a conflict, `save` raises an execution error with `details.code === "EEXIST"` unless `overwrite: true` was requested. A successful save under `workDir` outside temporary storage creates a [file receipt](files.md). Use `write` for scratch content and keep it in `tempDir`.

## Errors and Access {#errors}

Unknown arguments and missing required fields produce validation errors. Optional top-level fields may be `undefined`. Invalid UTF-8 and filesystem failures produce execution errors. `details.code` carries an OS code when available.

Local Looms run with the user's file access, including outside `workDir`. Kernel cleans up directories created by `mkdtemp` when their tool scope closes. Validate user-controlled paths and restrict destructive operations to known targets.
