import {
  agent,
  code,
  workflow,
  loomInputSchema,
  type JsonValue,
} from "../../src/index.ts";
import { z } from "../../src/zod.ts";

const load = code({
  async fn(_, context) {
    const cached =
      (await context.storage.get("index", { scope: "loom" })) ?? null;
    return { cached, rows: [{ count: 1 }], entry: context.entryId };
  },
});
const analyze = agent({ instructions: ({ entryId }) => `Analyze ${entryId}.` });
const two = workflow({ inputSchema: loomInputSchema, outputSchema: z.string() })
  .step("load", load)
  .step("analyze", analyze, {
    input: { transform: () => "Summarize" },
    output: {
      transform: (reply, step) => {
        const data = step.steps.load;
        const cached: JsonValue = data?.cached ?? null;
        if (data?.rows[0]) {
          // @ts-expect-error Nested business fields remain readonly.
          data.rows[0].count++;
          // @ts-expect-error Arrays exposed to Workflow transforms remain readonly.
          data.rows.push({ count: 2 });
        }
        return { reply, cached };
      },
    },
  });
// @ts-expect-error The intermediate result is not yet a string.
two.build();
two
  .step("review", analyze, {
    input: { transform: (data) => JSON.stringify(data.cached) },
  })
  .step("finish", code({ fn: (text: string) => text }), {
    input: {
      transform: (data, step) => `${data}: ${step.steps.load?.entry}`,
    },
  })
  .build();
