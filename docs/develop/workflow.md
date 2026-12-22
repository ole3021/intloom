# Arranging Steps and Branches with Workflow {#workflow}

A Workflow can enforce a rule such as “save only after review passes.” Start by writing down what the caller should receive in each case.

## Enforce One Rule First {#review}

This two-step example accepts a source and draft. It either returns issues or saves the reviewed draft. Use it as `main.ts` in a separate project with `permissions: [storage.create]` in `loom.yaml` and a configured `reasoning` model.

```ts
import { agent, code, workflow } from "@intloom/loom-sdk";
import { z } from "@intloom/loom-sdk/zod";

const text = z.string().regex(/\S/u);
const rejected = z.strictObject({
  kind: z.literal("rejected"),
  issues: z.array(text).min(1),
});
const saved = z.strictObject({ kind: z.literal("saved"), path: text });
const reviewer = agent({
  modelPurpose: "reasoning",
  instructions: `Compare the draft against the source as evidence.
List unsupported claims or omissions. Use an empty list to approve.`,
  resultSchema: z.strictObject({ issues: z.array(text) }),
});
const save = code({
  async fn(draft: string, context) {
    const path = "minutes.md";
    await context.fs.write({ path, content: draft, deliver: true });
    return { kind: "saved", path } as const;
  },
});

export default workflow({
  inputSchema: z.strictObject({ source: text, draft: text }),
  outputSchema: z.discriminatedUnion("kind", [saved, rejected]),
})
  .step("review", reviewer, {
    input: material => JSON.stringify(material),
    output: ({ issues }, { input }) => issues.length
      ? { kind: "rejected", issues } as const
      : { kind: "approved", draft: input.draft } as const,
    route: { by: "kind", cases: { approved: "save", rejected: "[END_WORKFLOW]" } },
  })
  .step("save", save, { input: decision => decision.draft })
  .build();
```

The reviewer returns only issues. The output transform takes the original draft from `input`. The `approved` route makes `decision.draft` available at `save`. A rejection returns directly to the caller. Both exits meet the declared output contract.

## Understand What Travels Between Steps {#data}

The first step receives the parsed input. Each later step receives the business value from the last position that ran. Use `input` and `output` for conversions at a component boundary. Use `.map(name, transform)` for a separate conversion that needs its own history and resume position.

Run `intloom dev inspect` to check the graph before running the Loom. Try a faithful draft, an unsupported claim and a write to an existing `minutes.md`. The first two can finish normally. A failed write is a technical failure; inspect file receipts before retrying.

## Allow One Revision {#revision}

Meeting Notes routes the first review by `passed`: `true` goes to `save`, `false` to `revise`. `recheck` then sends the revised draft to `save` or routes the remaining issues to `explain`.

At `save`, `step.steps.revise ?? step.steps.draft` selects the draft that was approved. Both reviews use the same Agent with different step names. The two calls can have separate effort suggestions and execution records.

See [Workflow definitions](../reference/workflow.md), [Step data flow](../reference/step.md), and [routing rules](../reference/routing.md).
