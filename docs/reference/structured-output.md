# Agent resultSchema and Structured Output {#structured-output}

Without `resultSchema`, an Agent returns the final text. With it, the final reply must contain one JSON value. Kernel decodes the reply and applies the original Zod schema. The caller receives the parsed value.

## Separate Model Input from the Parsed Result {#shape}

```ts
import { agent } from "@intloom/loom-sdk";
import { z } from "@intloom/loom-sdk/zod";

export default agent({
  instructions: "Compare the supplied draft and source. List factual discrepancies.",
  resultSchema: z.strictObject({
    issues: z.array(z.string().trim().min(1))
      .describe("One item per discrepancy. Use [] when the draft is faithful."),
  }).transform(({ issues }) => ({ issues, passed: issues.length === 0 })),
});
```

The model returns `{"issues":[]}`. The caller gets `{"issues":[],"passed":true}`. A `passed` field in the model reply would violate `strictObject`. Deriving the verdict here makes a contradictory pair impossible.

## Processing Order {#order}

1. Kernel projects the schema's **input** as Draft 7 JSON Schema and adds it to the instructions. The provider doesn't need a native structured-output mode. Defaults and fallback values stay out of the prompt.
2. The adapter selects the final reply. Earlier tool rounds and explicitly marked progress text are excluded.
3. The execution process decodes JSON, checks the raw data, and runs the original schema once. Asynchronous refinements and transforms are supported.
4. A distinct Step output schema can check the parsed value further. Reusing the same schema object skips a second parse. The final value must satisfy the [JSON contract](data.md).

## Failure Conditions {#errors}

Malformed JSON (including code fences or extra prose) and ordinary schema mismatches trigger one correction by default. Use `resultRetries: false` or `0` to disable it, or choose `1`–`5`. Each correction stays in the same Agent execution and uses the previous reply and validation issues. Tools and questions are disabled. An unprojectable shape, missing final response, thrown schema error, failed Step check or exhausted correction budget fails the invocation.

For a valid business rejection, return a value the schema accepts and choose the next action in the [Workflow](routing.md). See [testing with scripted replies](../develop/testing.md#branches).
