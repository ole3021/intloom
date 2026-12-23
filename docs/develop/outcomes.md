# Designing Results and Delivering Files {#outcomes}

Give users a conclusion they can read at a glance, files to take away, and data a program can reuse. You can deliver all three or just the part the task needs.

## Choose a Return Format {#value}

A greeting can be a string. A percentage calculation can return a number. Meeting Notes needs both scannable highlights and a location for the complete minutes, so it uses the SDK's `outcome()`.

This entry saves approved text as a Markdown file. It demonstrates delivery only and assumes the content has already been reviewed. Declare `permissions: [storage.create]` in `loom.yaml`:

```ts
import { code, entry, outcome } from "@intloom/loom-sdk";
import { z } from "@intloom/loom-sdk/zod";

const input = z.strictObject({ minutes: z.string().trim().min(1) });

export default entry({
  inputSchema: input,
  component: code({
    inputSchema: input,
    async fn({ minutes }, context) {
      const path = "minutes.md";
      await context.fs.write({ path, content: `${minutes}\n`, deliver: true });
      return outcome({
        summary: "The minutes are ready.",
        items: [{ label: "Minutes", text: "Markdown", path }],
        data: { saved: true },
      });
    },
  }),
});
```

Wait for `write` to succeed before reporting success. `items` describes the result to a reader and `data` serves programmatic consumers. `path` points to a location. Kernel creates the requested receipt when the write succeeds.

## Handle Filename Conflicts {#conflict}

Saving preserves an existing `minutes.md` by default. Run twice in the same working directory and the second attempt encounters `EEXIST`. This minimal version fails to avoid overwriting the file. Meeting Notes tries a numbered filename and propagates any other write error.

## Verify Delivery {#verify}

```sh
intloom result RUN_ID --value --json
intloom result RUN_ID --files --json
intloom result RUN_ID --locate ABS_PATH --json
```

Check the business result, write receipts, and current availability separately. After a rename, the first two may still refer to the old path. A Workflow can deliver the outcome from its last executed step and keep intermediate results in their business shapes.

See the [Outcome reference](../reference/outcome.md) and [file delivery rules](../reference/files.md).
