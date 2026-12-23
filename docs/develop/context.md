# Using Context to Access the Runtime {#context}

Use the second argument to `fn`, `context`, to read selected files, retrieve the run's start time, or respond to cancellation. Intloom provides it for each Code invocation. You don't need to start Kernel inside a Loom.

## Use One Date for the Minutes {#time}

Work on the minutes might begin before midnight and finish the next day. Taking the date at save time could change the filename. Meeting Notes reads `context.startedAt` during preparation, calculates the date in `context.runtime.timeZone`, and passes it to the save step.

Try this entry to inspect the relevant information:

```ts
import { code } from "@intloom/loom-sdk";

export default code({
  fn(_, context) {
    context.signal.throwIfAborted();
    return {
      startedAt: context.startedAt,
      timeZone: context.runtime.timeZone,
      version: context.loom.version,
    };
  },
});
```

`startedAt` is the original start time and survives continuation. If the source gives a meeting date, preserve it separately from the run date.

## Choose a Location by Purpose {#locations}

| Material | Recommended approach |
| --- | --- |
| Source selected by the user | Take the path from the public input and use `context.fs.read` |
| Intermediate files | Use `context.tempDir`. Kernel keeps it while continuation is possible and cleans it up after completion, cancellation, permanent failure or abandonment |
| Minutes to deliver | Use `context.fs.write` with `deliver: true` in the working directory |
| Business data for this task | Use the default scope of `context.storage` |
| Preferences users agree to retain | Choose `{ scope: "loom" }` explicitly. Avoid keeping source notes across runs |

Use the supplied directories instead of guessing from the process's current directory. For external commands, specify arguments and working location through `context.process.run`. Pass `context.signal` to network requests that support cancellation.

## What Can Each Callback Access? {#access}

Dynamic Agent instructions can read the current `prompt` and run information. Step transforms receive data and a step view. For file access or a user decision, schedule a Code step or expose a Code tool where on-demand access is appropriate.

See [Context fields](../reference/context.md), [file operations](../reference/fs.md), [external commands](../reference/process.md), and [storage](../reference/storage.md).
