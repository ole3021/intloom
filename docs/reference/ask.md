# context.user.ask() and AskResult {#ask}

`context.user.ask(request)` returns a `Promise<AskResult<Q>>` for a question declared by Code. The function waits for an accepted answer or an allowed skip. Deferring keeps the promise pending.

## AskRequest {#request}

Supply `key?: string` in a Code Step to identify the same decision on retry. Include relevant business conditions such as a document revision. Kernel compares the question in the same Run and Step, revalidates the previous submission and reuses it only if the validated value still matches. Without a key the new attempt asks again.

Every request needs a `mode` and a nonblank `question`. Use `context?: string` for supporting material. `allowSkip?` and `allowDefer?` are independent booleans, disabled by default. `schema?` accepts a Zod schema or a supported JSON Schema object.

| `mode` | Answer before custom validation | Extra fields |
| --- | --- | --- |
| `text` | `string` | None |
| `confirm` | `boolean` | None |
| `single` | `Selection` | `options`, `allowCustom?` |
| `multiple` | `readonly Selection[]` with at least one distinct choice and no repeats | `options`, `allowCustom?` |

`options` is a nonempty array of `{ value: string, label: string }`. Both strings must be nonempty and each `value` must be unique. A `Selection` is `{ kind: "option", value }` for a listed value, or `{ kind: "custom", text }` for nonblank trimmed text when `allowCustom: true`.

## Result and Inference {#result}

```ts
import { code, type AskRequest } from "@intloom/loom-sdk";

const request = {
  mode: "single",
  question: "Which part of the minutes should be highlighted?",
  options: [
    { value: "decisions", label: "Decisions" },
    { value: "actions", label: "Actions" },
  ],
  allowSkip: true,
} as const satisfies AskRequest;

export default code({
  async fn(_, context) {
    const answer = await context.user.ask(request);
    if (answer.status === "skipped") return "No highlights";
    return answer.value.kind === "option" ? answer.value.value : answer.value.text;
  },
});
```

An accepted answer returns `{ status: "answered", value }`. `AskAnswer<Q>` uses the Zod output type when provided. `AskResult<Q>` also admits `{ status: "skipped" }` when skipping is allowed. Choosing No on a confirmation returns status `answered` with the value `false`. Cancellation rejects the pending operation.

## Validation and Corrections {#validation}

The mode validates the submitted value before and after the optional schema. Async refinements and transforms are supported, but the final shape must still fit the mode. Use `z.string().trim().min(1)` to require nonblank text. An obviously incompatible input schema can fail before the question is shown.

Put instructions in `question` or `context`. A [rejected answer](../internals/interaction.md#answer) leaves the same `questionId` open with the submitted draft and issues. History retains earlier attempts. Kernel saves the accepted result before returning it to Code. See [Asking Users for Decisions](../develop/interaction.md) and [answer](../cli/commands/answer.md#forms).
