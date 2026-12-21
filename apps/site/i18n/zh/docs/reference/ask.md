# context.user.ask() 与 AskResult {#ask}

Code 通过 `context.user.ask(request)` 提问，得到 `Promise<AskResult<Q>>`。函数等待回答通过校验，或在允许时等待使用者选择跳过。暂缓后 Promise 仍在等待。

## AskRequest {#request}

在 Code 步骤中用 `key?: string` 标识重试时仍然相同的决定。键中应包含文档修订号等业务条件。Kernel 比对原任务中同一步骤的问题，重新校验先前的提交，只有校验后的值仍然一致才复用。没有键时，新的尝试会再次提问。

每道题都需要 `mode` 和非空白的 `question`。可用 `context?: string` 补充材料。`allowSkip?` 和 `allowDefer?` 是两个独立的布尔选项，默认都不启用。`schema?` 接受 Zod Schema 或受支持的 JSON Schema 对象。

| `mode` | 自定义校验前的回答 | 额外字段 |
| --- | --- | --- |
| `text` | `string` | 无 |
| `confirm` | `boolean` | 无 |
| `single` | `Selection` | `options`、`allowCustom?` |
| `multiple` | `readonly Selection[]`，至少一项，不能重复 | `options`、`allowCustom?` |

`options` 是非空数组，每项为 `{ value: string, label: string }`。两个字符串都不能为空，`value` 必须唯一。选择已有选项时，`Selection` 是 `{ kind: "option", value }`。允许 `allowCustom: true` 时也可以是 `{ kind: "custom", text }`，文字去掉首尾空白后不能为空。

## 返回值和类型推断 {#result}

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

回答通过后返回 `{ status: "answered", value }`。提供 Zod Schema 时，`AskAnswer<Q>` 使用它的输出类型。允许跳过时，`AskResult<Q>` 还包含 `{ status: "skipped" }`。确认题选择「否」会得到 `answered` 和 `false`。取消任务会中止等待并拒绝 Promise。

## 校验和更正 {#validation}

在可选 Schema 处理前后，系统都会按题型检查回答。允许使用异步校验和转换，最终值仍需符合题型。要求文字非空时可以用 `z.string().trim().min(1)`。输入类型明显不相符的 Schema 可能在问题显示前就被拒绝。

请把作答要求写在 `question` 或 `context`。[回答未通过校验](/zh/docs/internals/interaction#answer)时，原 `questionId` 保持有效，并附带已提交的草稿和校验提示。历史保留之前的尝试。Kernel 将有效答案保存后再交给 Code。参阅[让使用者参与任务](/zh/docs/develop/interaction)和 [answer](/zh/docs/cli/commands/answer#forms)。
