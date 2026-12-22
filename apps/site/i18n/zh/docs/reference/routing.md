# 业务值与路由 {#routing}

步骤的 JSON 值和下一位置一起提交。在步骤选项中设置 `route`，即可在输出校验和转换后选出一个目标。

## 业务值 {#result}

用领域联合类型表达预期内的决定，例如 `{ kind: "approved", draft: string }` 或 `{ kind: "rejected", issues: string[] }`。直接返回对象。`data`、`error` 和 `next` 都是普通字段，不控制流程。`false`、`0`、`""` 和 `null` 都是有效值。Workflow 数据节点不能省略返回值、返回 `undefined` 或 `Promise<void>`。

## 如何确定下一步 {#next}

| 选项 | 行为 |
| --- | --- |
| 省略 | 按顺序继续；到达末尾时返回最后一个值 |
| `route: "save"` | 跳到后面的同级节点 `save` |
| `route: { by: "kind", cases: { approved: "save", rejected: "explain" } }` | 按转换后的值查找字段。判别联合在目标位置收窄。 |
| `route: { select: n => n > 0 ? "has_rows" : "empty", cases: { has_rows: "save", empty: "explain" } }` | 同步的 `select(value, step)` 返回分支键。目标仍接收完整的联合类型。 |

分支键是非空业务字符串。`by` 也可以将数字和布尔值转换为字符串键。应声明所有可能的分支，包括每个可能的字面量键。运行时若缺少字段或找不到匹配项，步骤会失败。多条路径汇合时，目标接收各路径传入值的联合类型。

目标必须是同一序列中的后续节点或允许的控制标记。不能回跳、跳入循环体或跨 Workflow 边界。用 `[CONTINUE]` 跳过最近一层循环本轮的剩余步骤，`[BREAK]` 退出该循环，`[END_WORKFLOW]` 从当前 Workflow 返回。参见[循环结果](/zh/docs/reference/workflow#targets)。

## 最终结果 {#terminal}

最终值要通过 Workflow 的 `outputSchema` 校验。子流程将它返回给调用步骤。作为入口时，Kernel 将它放入 `RunOutcome.value`。可用 [outcome()](/zh/docs/reference/outcome) 添加摘要和有序明细。

业务拒绝可以对应 `completed`。发生[技术故障](/zh/docs/reference/errors)时抛出异常。组件调用成功后，若路由或输出转换失败，[续跑](/zh/docs/internals/recovery)时可以复用这次调用的结果。
