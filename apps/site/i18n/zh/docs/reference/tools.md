# 供 Agent 调用的 Code 工具 {#tools}

Agent 的 `tools` 数组接受同一个 Loom 中的 Code 定义。模型能看到工具名、用途说明和参数结构。Kernel 用这次 Agent 执行对应的 [CodeContext](/zh/docs/reference/context) 调用选中的函数。

## 声明工具 {#declare}

审稿 Agent 核对调查比例时，可以调用下面这个计算工具：

```ts
import { agent, code } from "@intloom/loom-sdk";
import { z } from "@intloom/loom-sdk/zod";

const percentage = code({
  name: "percentage",
  description: "Compute the percentage of surveyed people who agreed.",
  inputSchema: z.strictObject({
    agreed: z.int().nonnegative(),
    total: z.int().positive(),
  }).refine(({ agreed, total }) => agreed <= total),
  outputSchema: z.number().min(0).max(100),
  fn: ({ agreed, total }) => (agreed / total) * 100,
});

export default agent({
  instructions: "Check reported percentages. Keep the sample size in your answer.",
  tools: [percentage],
});
```

`name` 必须符合 `^[A-Za-z_][A-Za-z0-9_-]*$`，在同一个 Agent 内唯一。`description` 必须包含非空白文字。数组中直接放定义，不能用字符串、以名称为键的映射，也不会根据导出名称推断工具名。

## 参数和结果处理 {#arguments}

| 阶段 | 行为 |
| --- | --- |
| 构建 | `inputSchema` 必须能投影为对象类型的 JSON Schema。省略时生成不允许额外属性的空对象结构 |
| 调用 | 参数必须是对象。Kernel 按原始 Schema 校验，包括自定义规则。没有 Schema 时只接受 `{}` |
| 参数被拒绝 | 不执行 `fn`，适配器可以向模型报告参数无效 |
| 成功 | 模型收到经过校验的 JSON 值。返回 `void` 时，适配器用 `{"ok":true}` 确认完成 |
| 执行失败 | 抛出异常、取消或输出校验失败会中止这次 Agent 调用 |

## 执行限制 {#limits}

Kernel 按顺序执行工具，每次 Agent 调用最多执行八次工具调用。带工具时，内置适配器最多允许五轮模型调用，包括最终答复。一轮中可以有多次工具调用。到达上限仍未取得最终答复时，这次执行失败。

工具记录包含编号、名称、时间和状态，不保留完整参数和返回值。返回的材料可能会发给模型，应在函数中限定操作和数据范围。必须完成的计算可以安排为 [Workflow 步骤](/zh/docs/develop/execution#workflow)。
