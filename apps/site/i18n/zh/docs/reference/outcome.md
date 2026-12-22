# outcome()、LoomOutcome 与 RunOutcome {#outcome}

`outcome(content)` 创建一份包含摘要、可选明细和可选 JSON 数据的业务结果。客户端可以用 `readLoomOutcome(value)` 识别它。Kernel 将它放在任务的技术结果 `RunOutcome` 中交付。

## LoomOutcomeContent {#content}

| 成员 | 约定 |
| --- | --- |
| `summary` | 必填，说明结论的非空白纯文本 |
| `items?` | 按顺序排列的 `LoomOutcomeItem` 只读数组 |
| `items[].label`、`items[].text` | 必填，非空白纯文本 |
| `items[].path?` | 执行主机上的文件或目录路径，不能为空白。相对路径从 `workDir` 算起 |
| `data?` | JSON 业务数据，可以是 `null`、`false` 或 `0` |

```ts
import { code, outcome } from "@intloom/loom-sdk";

export default code({
  fn: () => outcome({
    summary: "The survey covers ten participants.",
    items: [{ label: "Would continue", text: "8 out of 10" }],
    data: { agreed: 8, total: 10 },
  }),
});
```

这个函数添加 `format: "intloom.loom-outcome/v1"`，保留 `data` 的推断类型。它不会写文件或验证调查数字。`readLoomOutcome(value: unknown)` 对符合格式的值返回解析后的 `LoomOutcome`，其他情况返回 `undefined`。客户端仍需处理纯文本、其他 JSON 和没有返回值的情况。

## 从组件交付 {#delivery}

- Code 可以直接返回 `outcome(...)`。Code 或 Agent 入口也可以使用 [toEntryOutput](/zh/docs/reference/entry#order)。
- 结构化 Agent 可以用 `resultSchema.transform(...)` 转换校验后的回复。模型无需在回复中填写显示格式标记。
- Workflow 可以直接返回 `outcome(...)`。用 `outputSchema: outcomeSchema()` 声明摘要和可选明细。`outcomeSchema(dataSchema)` 还会用指定的 Schema 校验 `data` 字段。调用方收到整个对象。

## RunOutcome {#run}

[result](/zh/docs/cli/commands/result) 为 `ready` 时，`result.outcome` 包含 `runId`、`workDir`、结束状态 `status`、可选的 `value`、`files` 和 `outputs`。失败和取消时另有技术错误 `error`。将其中的 `result.outcome.value` 传给 `readLoomOutcome` 即可识别业务结果。

Meeting Notes 可能正常结束，只列出复核发现的问题，没有生成文件。需要分别检查[业务结论](/zh/docs/develop/outcomes#verify)和[文件回执](/zh/docs/reference/files)。`items` 中的路径只说明位置，无法证明文件由本次任务创建。
