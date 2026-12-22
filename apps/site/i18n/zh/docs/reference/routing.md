# WorkflowStepResult 与路由 {#routing}

每个成功的步骤提交一份结果。结果最多包含 `data` 或 `error` 中的一项业务数据，还可以有一个 `next` 路由标识。下一步由路由决定。只返回 `error` 不会自动停止 Workflow。

## 结果形式 {#result}

| `output.transform` 的返回值 | 含义 |
| --- | --- |
| `{ data: value }` | 提交 JSON 业务值，按顺序继续 |
| `{ error: issue }` | 提交 JSON 格式的业务问题，按顺序继续 |
| `{ next: "deliver", data: value }` | 在当前步骤的映射中查找 `deliver` |
| `{ next: "[END_WORKFLOW]" }` | 正常结束，不返回业务值 |
| `{}` 或 `undefined` | 提交空结果，按顺序继续 |

省略 `output.transform` 时，组件返回值会包装为 `{ data: value }`，`void` 则变成 `{}`。因此，组件直接返回 `{ next: "deliver" }` 会得到 `{ data: { next: "deliver" } }`。要控制执行顺序，请在转换函数里设置路由。

## 如何确定下一步 {#next}

Meeting Notes 的第一次复核采用下面的映射和转换。这里用 `makeReviewPrompt` 代表准备复核材料的函数：

```ts
{
  exec: reviewer,
  input: { transform: makeReviewPrompt },
  next: { deliver: "save" },
  output: {
    transform: (verdict) => verdict.passed
      ? { data: verdict, next: "deliver" }
      : { data: verdict },
  },
}
```

`deliver` 是这个步骤里的路由标识，`save` 是后面的步骤名。通过时跳过修订和再次复核。省略 `next` 或写 `next: undefined` 时，执行声明顺序中的下一步。`[END_WORKFLOW]` 可以直接结束 Workflow，也可以作为映射的目标。

不接受未知标识、空字符串、`next: null`、向前面跳转或跳回当前步骤。映射目标会对照完整定义检查。没有 `when`、`repeat`、`until` 或 `nextInput` 字段。

## 最终结果 {#terminal}

执行完最后一个位置也会结束 Workflow。Kernel 将最后实际执行的步骤中的 `data` 或 `error` 直接放入 `RunOutcome.value`。两者都没有时省略 `value`，显式的 `null` 会保留。两条分支都可以用 [outcome()](/zh/docs/reference/outcome) 返回便于阅读的结论。

因此，返回业务问题时，任务仍可显示为 `completed`。抛出异常或取消则按[技术错误](/zh/docs/reference/errors)处理。步骤提交对续跑的影响见[恢复原理](/zh/docs/internals/recovery)。

在循环中，`[CONTINUE]` 提前结束本轮，`[BREAK]` 退出循环组。两者均可携带 `data`。参见[循环结果](/zh/docs/reference/workflow#targets)。
