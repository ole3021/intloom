# File Receipts and Declared Outputs {#files}

`RunOutcome.files` records confirmed writes by this Run. `RunOutcome.outputs` reports checks on the paths declared by a Code entry. A path in the [business value](outcome.md#content) can appear independently of both.

## RunFile Receipts {#receipts}

Use `await context.fs.write({ path, content, deliver: true })` to deliver UTF-8 text. For an eligible write inside `workDir` and outside temporary storage, Kernel records:

| Field | Meaning |
| --- | --- |
| `path` | Absolute path at save time |
| `change` | `created` or `overwritten` |
| `description?` | Optional text from older Looms |

History retains each delivery. `files` keeps the latest delivery per path, including writes before failure or cancellation. Writes without `deliver: true`, files created by commands and pre-existing files produce no receipts. Meeting Notes can deliver a different filename on each Run without a static declaration.

## Static `output` Declarations {#declared}

For a Code entry with fixed deliverables, use a map in `loom.yaml`:

```yaml
output:
  summary:
    type: markdown
    path: minutes.md
  attachments:
    type: files
    paths: [actions.txt, decisions.txt]
```

Each nonempty key names an output. `markdown`, `file`, and `folder` take a single `path`. `files` takes a nonempty `paths` array. Each accepts `description`. The reserved `summary` name requires `markdown`. Use concrete working-directory-relative paths without `..`, backslashes, or globs.

Kernel checks Code declarations at finalization. A path must resolve inside `workDir` and outside temporary storage, match the requested kind, and, for a directory, be nonempty. The check doesn't evaluate Markdown quality or establish who wrote a file.

## Reading `outputs` {#status}

`status` is `none` for no applicable declarations, `ready` when all pass, or `incomplete` with `issues` containing `name`, `path`, and `reason`. A technical `completed` can coexist with `incomplete`.

`result` maps names to recorded references, including available paths from a partial group. `current` uses those references for an external working directory. For a Kernel-allocated directory, it is populated only after successful execution with a `ready` check. These are recorded observations. Use [result --locate](../cli/commands/result.md#locate) on a receipt to check present access.
