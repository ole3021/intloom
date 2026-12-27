# Asking Users for Decisions {#interaction}

Choose where to ask based on who needs the answer and how long the wait may last.

- For a required decision between steps, use a [Workflow question](../../skills/loom-develop/references/workflow.md#workflow-questions). An `ask` Step can wait across service restarts without keeping a process alive.
- For a decision inside a running Code function, call `context.user.ask`. In a retryable Step, supply a stable `key` only if the same question still refers to the same decision. For a document review, include the revision.
- To let the model ask when needed, set `ask: true` on the [Agent](../reference/agent.md). It can call `askUser` and can choose to proceed without a question.

## Decide What the Answer Changes {#decision}

Suppose you want a person to decide whether the minutes should include Friday as a proposed deadline. This standalone entry demonstrates how to ask before saving. The published Meeting Notes uses automated review and doesn't ask this question.

```ts
import { code } from "@intloom/loom-sdk";

export default code({
  async fn(_, context) {
    const answer = await context.user.ask({
      mode: "confirm",
      question: "Keep Friday as a proposed delivery date?",
      context: "Chen will confirm the schedule with the client by Wednesday.",
      allowDefer: true,
    });
    return answer.value ? "Friday is tentative." : "Delivery date unspecified.";
  },
});
```

No is a valid answer. The branches retain the proposed date or omit it. Neither turns Friday into a commitment. If you also allow skipping, handle `answer.status === "skipped"` before reading `value`.

## Verify from Two Terminals {#test}

Try `intloom run ./dist --input '{}'` to answer directly in the terminal. To test the same question from a second terminal, start a separate Run with `--json`. Expect exit code `3` and find the question in `result.questions`. You can also query the returned `runId`.

```sh
intloom run ./dist --input '{}' --json
intloom state RUN_ID --questions --json
```

When the question appears, copy its `questionId`. In a second terminal using the same data directory, defer it and then answer:

```sh
intloom answer QUESTION_ID --defer
intloom answer QUESTION_ID --yes
intloom result RUN_ID --value
```

Deferring leaves the function waiting on the same question ID. An accepted answer lets the task continue. Once it finishes, expect `Friday is tentative.` If the result isn't ready, check again later with the original Run ID.

## When Can You Avoid a Question? {#alternatives}

Collect material needed on every run at the entry. Let Code or an Agent handle decisions the evidence supports. Put follow-up suggestions in the final result. Create a question only when continuing depends on an answer.

Answers and rejected attempts may appear in history. Never ask for credentials. See [user.ask](../reference/ask.md) for modes, result types, and validation, and [answer](../cli/commands/answer.md) for command syntax.
