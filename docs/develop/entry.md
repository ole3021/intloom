# Designing the Entry and Input {#entry}

The entry defines what users supply and what the first component receives. These can differ. For instance, your public form can require a `nickname` field while the greeting function takes a trimmed string.

## Make the Name Required {#schema}

In the [greeting example](first-loom.md), replace `main.ts` with the following. The change affects callers, so update the user instructions at the same time:

```ts
import { code, entry } from "@intloom/loom-sdk";
import { z } from "@intloom/loom-sdk/zod";

const inputSchema = z.strictObject({
  nickname: z.string().trim().min(1, { error: "Enter a nickname." }).max(50),
});

export default entry({
  inputSchema,
  inputHints: { fields: { nickname: { placeholder: "Ada" } } },
  mapInput: ({ nickname }) => nickname,
  component: code({ fn: (name: string) => `Hello, ${name}!` }),
});
```

`inputSchema` replaces the default `LoomInput`. After validation, `mapInput` extracts `nickname`, so `fn` receives a string. The placeholder `Ada` suggests what to type. Leaving the field empty won't use it as a default.

## Verify the Caller's Experience {#verify}

```sh
intloom loom build
intloom loom info ./dist --inputs
intloom run ./dist --field nickname=Ada --json
intloom run ./dist --input '{"nickname":" "}' --json
```

Read each response directly. The first should return a greeting. The second contains valid JSON and may have a Run ID, but it will fail entry validation. The old `--prompt` option no longer fits this entry.

## Support Alternative Inputs {#alternatives}

Meeting Notes accepts `{ prompt }` or `{ files }`. It uses a union of strict objects, with exactly one absolute path in the file branch. This rules out both missing and simultaneous sources, avoiding silent loss of material.

For a [Workflow](../reference/workflow.md#input), declare both schemas on `workflow({ inputSchema, outputSchema })`. The entry inherits them. Meeting Notes adds form hints with `entry({ component: minutes, inputHints })` and trims the text in `prepare`. Keep conversions inside the Workflow so a child call follows the same rules as a public Run.

Leave file reading to Code. Use [input hints](../reference/input-description.md) to request a multiline editor or file picker in the workspace. For the timing of validation and adaptation, see the [Entry reference](../reference/entry.md).

## Offer Independent Operations {#operations}

Suppose a caller wants to check a nickname without producing a greeting. Keep the greeting above and append this export to `main.ts`:

```ts
export const check = entry({
  inputSchema,
  component: code({
    fn({ nickname }: z.output<typeof inputSchema>, context) {
      return { operation: context.entryId, nickname };
    },
  }),
});
```

In `loom.yaml`, keep `loomProtocol: "0.8"` and replace `entry: ./main.ts` with:

```yaml
defaultEntry: greet
entries:
  check:
    name: Check nickname
    entry: ./main.ts#check
  greet: ./main.ts
```

```sh
intloom loom build
intloom loom info ./dist
intloom run ./dist --field nickname=Ada --json
intloom run ./dist --entry check --field nickname=Ada --json
```

With `defaultEntry: greet`, the original command still returns `Hello, Ada!`. Check that `result.outcome.entryId` is `greet`. With `--entry check`, expect `{"operation":"check","nickname":"Ada"}` in `result.outcome.value`. The two operations share an input schema here, but each can define its own. See [named entries](../reference/loom-yaml.md#entries) and [testing a project-only Loom](../cli/dev/run.md#project).
