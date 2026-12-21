import { agent, code, workflow, type JsonValue } from "../../src/index.ts";

const load = code({
  async fn(_, context) {
    const cached =
      (await context.storage.get("index", { scope: "loom" })) ?? null;
    return { cached, rows: [{ count: 1 }], entry: context.entryId };
  },
});
const analyze = agent({ instructions: ({ entryId }) => `Analyze ${entryId}.` });
const two = workflow()
  .step("load", { exec: load })
  .step("analyze", {
    exec: analyze,
    input: { transform: () => "Summarize" },
    output: {
      transform: (reply, step) => {
        const data = step.steps.load?.data;
        const cached: JsonValue = data?.cached ?? null;
        if (data?.rows[0]) {
          // @ts-expect-error Nested business fields remain readonly.
          data.rows[0].count++;
          // @ts-expect-error Arrays exposed to Workflow transforms remain readonly.
          data.rows.push({ count: 2 });
        }
        return { data: { reply, cached } };
      },
    },
  });
two.build();
two
  .step("review", {
    exec: analyze,
    input: { transform: ({ data }) => JSON.stringify(data.cached) },
  })
  .step("finish", {
    exec: code({ fn: (text: string) => text }),
    input: {
      transform: ({ data }, step) => `${data}: ${step.steps.load?.data.entry}`,
    },
  })
  .build();
