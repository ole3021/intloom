# Arranging Steps and Branches with Workflow {#workflow}

A Workflow can enforce a rule such as “save only after review passes.” Decide how the task can end, name each step, and identify the data the next step needs.

## Enforce One Rule First {#review}

This smaller version accepts an original and an existing draft. It returns issues when review fails and saves the draft otherwise. Its two steps omit the automatic revision in Meeting Notes. Use this as `main.ts` in a separate project, declare `permissions: [storage.create]` in `loom.yaml`, and configure a `reasoning` model.

```ts
import { agent, code, workflow } from "@intloom/loom-sdk";
import { z } from "@intloom/loom-sdk/zod";

const text = z.string().trim().min(1);
const input = z.strictObject({ source: text, draft: text });
const reviewer = agent({
  modelPurpose: "reasoning",
  instructions: `Compare the draft against the source as evidence.
List any unsupported claims or omissions. Use an empty list to approve.`,
  resultSchema: z.strictObject({ issues: z.array(text) }),
});

export default workflow(input)
  .step("review", {
    exec: reviewer,
    input: { transform: (_, step) => JSON.stringify(step.input) },
    output: {
      transform: ({ issues }) =>
        issues.length
          ? { error: { issues }, next: "[END_WORKFLOW]" }
          : { data: "approved" },
    },
  })
  .step("save", {
    input: { transform: (_, step) => step.input.draft },
    exec: code({
      async fn(draft: string, context) {
        await context.fs.write({ path: "minutes.md", content: draft, deliver: true });
        return "Saved minutes.md";
      },
    }),
  })
  .build();
```

`step.input` preserves the validated public input. The reviewer returns issues without regenerating the full text. `save` takes the draft from the original input so it can't accidentally save the review comments.

## Understand What Travels Between Steps {#data}

The first step receives the value prepared by the entry. Later steps normally receive the complete result of the last step that ran, such as `{ data: "approved" }`. Use `input.transform` to supply a string or another shape.

`output.transform` chooses what to commit and where to go next. In the example, `error` carries review feedback and `[END_WORKFLOW]` ends the Workflow normally. Omitting `next` continues in declaration order.

## Allow One Revision {#revision}

The full version declares `revise`, `recheck`, and `save` after `review`. On a first pass, `review` returns `next: "deliver"`. The mapping `next: { deliver: "save" }` bypasses revision. Otherwise, execution continues to revision and a second review.

When saving, `step.steps.revise ?? step.steps.draft` selects the draft to deliver. A second failed review never reaches `save`. Each path moves forward, giving the revision count a clear upper bound.

See [Workflow definitions](../reference/workflow.md), [Step data flow](../reference/step.md), and [routing rules](../reference/routing.md).
