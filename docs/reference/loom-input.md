# LoomInput and Input Resources {#loom-input}

Code and Agent entries default to the SDK's `LoomInput`. For a Workflow entry, import `loomInputSchema` from `@intloom/loom-sdk` and set `inputSchema: loomInputSchema` to use the same path handling and `input.read` permission summary. This readonly object has three optional fields and rejects extra keys.

```ts
type LoomInput = {
  readonly prompt?: string;
  readonly files?: readonly string[];
  readonly folders?: readonly string[];
};
```

## Fields and Paths {#fields}

| Field | Meaning | CLI shortcut |
| --- | --- | --- |
| `prompt` | Text. The default shape permits an empty string | `--prompt TEXT` |
| `files` | Absolute file paths in the execution environment | `--file PATH`, repeatable |
| `folders` | Absolute directory paths in the execution environment | `--folder DIR`, repeatable |

The CLI resolves relative paths supplied through path shortcuts. Paths inside whole JSON values are submitted as written. Preparation checks and resolves default input files and folders. The fields hold paths without embedding file contents into JSON.

A default Agent entry requires a nonblank `prompt` and rejects file or directory inputs. To process a text file with a model, start with a [Code step](code.md) that reads it and selects what to send.

## Custom Shapes {#custom}

A custom schema replaces the entire default object. It may require other fields or accept a JSON value such as a string. Even a field named `files` follows the author's semantics and cardinality. Meeting Notes uses a one-element tuple for a single file and a separate object branch for text. Its `prepare` step reads the file.

Use `--field` with the original key for simple values. Prefer whole JSON for custom arrays or complex unions. See [run input options](../cli/commands/run.md#input).

## Attachments and Business Input {#attachments}

`--attach-file` and `--attach-dir` supply separate `inputResources` to the service. For Code and Workflow entries, Kernel records the paths and checks them during preparation. An unavailable attachment can fail input validation after the run has been accepted. Agent entries reject attachments.

Kernel keeps those paths out of the input passed to `fn`. Neither `CodeContext` nor `AgentContext` exposes the attachment list. For example, with the default input, `--attach-file notes.txt` alone leaves the input as `{}`. Use `--file notes.txt` to put the absolute path in `files`, or `--folder` for `folders`. With a custom schema, supply the path in the field the Loom expects.

Path [input controls](input-description.md) help users fill in values. Local execution doesn't restrict file access to those selections.
