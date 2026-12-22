# Designing the Entry and Input {#entry}

The entry defines what users supply and what the first component receives. These can differ. For instance, your public form can require a `nickname` field while the greeting function takes a trimmed string.

## Make the Name Required {#schema}

In the [greeting project](first-loom.md), replace `main.ts` with the following. The change affects callers, so update the user instructions at the same time:

```ts
import { code, entry } from "@intloom/loom-sdk";
import { z } from "@intloom/loom-sdk/zod";

const inputSchema = z.strictObject({
  nickname: z.string().trim().min(1, { error: "Enter a nickname." }).max(50),
});

export default entry({
  inputSchema,
  inputDescription: { fields: { nickname: { placeholder: "Ada" } } },
  fromEntryInput: ({ nickname }) => nickname,
  exec: code({ fn: (name: string) => `Hello, ${name}!` }),
});
```

`inputSchema` replaces the default `LoomInput`. After validation, `fromEntryInput` extracts `nickname`, so `fn` receives a string. The placeholder `Ada` suggests what to type. Leaving the field empty won't use it as a default.

## Verify the Caller's Experience {#verify}

```sh
intloom dev build
intloom loom info ./dist --inputs
intloom run ./dist --field nickname=Ada --json
intloom run ./dist --input '{"nickname":" "}' --json
```

Check [result](../cli/commands/result.md) for both runs. The first should return a greeting. The second contains valid JSON and may have a Run ID, but it will fail entry validation. The old `--prompt` option no longer fits this entry.

## Support Alternative Inputs {#alternatives}

Meeting Notes accepts `{ prompt }` or `{ files }`. It uses a union of strict objects, with exactly one absolute path in the file branch. This rules out both missing and simultaneous sources, avoiding silent loss of material.

For a [Workflow](../reference/workflow.md#input), declare both schemas on `workflow({ inputSchema, outputSchema })`. The entry inherits them. Meeting Notes adds form hints with `entry({ exec: minutes, inputDescription })` and trims the text in `prepare`. Keep conversions inside the Workflow so a child call follows the same rules as a public Run.

Leave file reading to Code. Give the workspace [input descriptions](../reference/input-description.md) for a multiline editor or file picker. For the timing of validation and adaptation, see the [Entry reference](../reference/entry.md).

## Offer Independent Operations {#operations}

Suppose a caller wants to check a nickname without producing a greeting. Keep the greeting above and append this export to `main.ts`:

```ts
export const check = entry({
  inputSchema,
  exec: code({
    fn({ nickname }: z.output<typeof inputSchema>, context) {
      return { operation: context.entryId, nickname };
    },
  }),
});
```

In `loom.yaml`, keep `loomProtocol: "0.8"` and replace `entry: ./main.ts` with:

```yaml
entries:
  greet: ./main.ts
  check:
    name: Check nickname
    entry: ./main.ts#check
```

```sh
intloom dev build
intloom loom info ./dist
intloom run ./dist --entry check --field nickname=Ada --json
intloom wait RUN_ID --json
```

Use the returned ID in the last command. Expect `{"operation":"check","nickname":"Ada"}` in `result.outcome.value`. Test `--entry greet` separately. Here both entries reuse the same schema; each can define its own. See [named entries](../reference/loom-yaml.md#entries) and [testing a project build](../cli/dev/run.md#project).
