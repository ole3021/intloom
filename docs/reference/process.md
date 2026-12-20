# context.process.run() and ProcessReceipt {#process}

`context.process.run(input: ProcessInput): Promise<ProcessReceipt>` starts one local command. Kernel passes the argument array directly, without a shell, and ignores standard input. Use it for noninteractive commands.

## ProcessInput {#input}

| Field | Type and behavior |
| --- | --- |
| `command` | Nonempty executable name or path |
| `args` | Required `readonly string[]`. Use `[]` for no arguments |
| `cwd` | Required working directory. Relative paths resolve from `context.workDir` |
| `timeoutMs?` | Positive integer in milliseconds. No command timer when omitted |
| `maxOutputBytes?` | Positive integer, default 1,048,576 bytes shared by stdout and stderr |
| `env?` | `Record<string, string>` overlaid on the command environment |

```ts
import { code } from "@intloom/loom-sdk";

export default code({
  async fn(_, context) {
    const result = await context.process.run({
      command: "node",
      args: ["--version"],
      cwd: context.workDir,
      timeoutMs: 5000,
    });
    if (result.status !== "exited" || result.exitCode !== 0 || result.truncated)
      throw new Error("Could not read the Node.js version.");
    return result.stdout.trim();
  },
});
```

`node` must be available on the command's search path. Put each argument in its own array element. Shell operators, redirection, and glob syntax are passed literally.

## ProcessReceipt {#receipt}

| Field | Meaning |
| --- | --- |
| `status` | `exited`, `launch-failed`, `timed-out`, or `signaled` |
| `exitCode`, `signal` | Numeric code or `null`; signal name or `null` |
| `stdout`, `stderr` | Captured UTF-8 text |
| `truncated` | Whether the combined output exceeded the byte limit |
| `command`, `args`, `cwd` | Executable, argument list, and resolved directory |
| `startedAt`, `durationMs` | ISO start time and elapsed milliseconds |
| `error?` | Launch error message when available |

`exited` includes nonzero exits. Check the status and exit code together. Invalid arguments, invalid UTF-8 output, and Run cancellation can reject the promise. Avoid returning partial text as a complete result when `truncated` is true.

## Access and Lifetime {#access}

Managed commands run with the local account's privileges. Kernel tracks their process groups for cleanup. Don't rely on a background child surviving completion. Restrict the executable and arguments in code. See [security](../guide/security.md) and [cancellation](../develop/errors.md#cancel).
