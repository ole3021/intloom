# Workflow 定义与组合 {#workflow}

用 `workflow({ inputSchema, outputSchema })` 开始编排，依次添加节点，调用 `.build()` 得到可复用的定义。一个 Loom 可以把这份定义作为入口，也可以在包内其他 Workflow 中调用它。

## 输入与输出 {#input}

两个 Zod Schema 都必须声明。首个节点收到解析后的输入。所有正常出口都必须满足 `outputSchema`，包括从循环内提前返回的路径。`WorkflowInput<typeof flow>` 表示调用方提交的输入，`WorkflowOutput<typeof flow>` 表示经过校验的返回值。构建完成后的类型仅依赖这两个 Schema。

需要 [LoomInput](/zh/docs/reference/loom-input) 的标准路径解析和权限检查时，使用 `loomInputSchema`。公开入口可以直接导出定义，也可以用 [entry](/zh/docs/reference/entry) 指定 `component` 并按需增加 `inputHints`。输入输出契约由 Workflow 统一声明。数据适配放在流程内部；重复声明入口 Schema、设置入口适配器或 YAML 适配器都会被拒绝。

可用 JSON 基本类型、字面量、枚举、数组、元组、`z.strictObject()`、字符串键记录、联合类型、可空值和只读值。可选字段限于对象内部。可投影长度和数值范围、简单正则表达式（无标志或仅 `u`）、标题和描述。需要可读结果时用 `outcomeSchema()` 或 `outcomeSchema(dataSchema)`。

编译器会拒绝剥离字段、强制转换、填入默认值、自定义细化、转换或依赖延迟求值的 Schema。用 Map 或 Code 规范化数据。该限制适用于每个 Workflow 的输入输出，包括子 Workflow。内部 Code、Agent 和问题 Schema 保留各自的规则。Kernel 仍会运行原始 Zod 校验器。

## 添加步骤与 Map {#builder}

```ts
import { code, workflow } from "@intloom/loom-sdk";
import { z } from "@intloom/loom-sdk/zod";

export const count = workflow({
  inputSchema: z.string(),
  outputSchema: z.int().nonnegative(),
})
  .map("lines", text => text.split(/\r?\n/).filter(line => line.trim()))
  .step("measure", code({ fn: (lines: readonly string[]) => lines.length }))
  .build();

export default workflow({
  inputSchema: z.array(z.string()),
  outputSchema: z.number(),
})
  .forEach("documents", body => body.step("count", count), {
    initial: 0,
    reduce: (sum, n) => sum + n,
  })
  .build();
```

输入 `["Planning\nReview", "Follow up"]` 时，两次调用分别返回 `2` 和 `1`，外层 Workflow 返回 `3`。子流程接收自己的输入，开始时没有历史结果。父流程通过 `count` 取得返回的数字。双方共享同一个 Run、构建、工作目录、Store、模型设置和文件回执。不支持递归和跨 Loom 调用。

用 [`.step(name, component, options?)`](/zh/docs/reference/step) 调用 Code、Agent、`ask(...)` 或已构建的 Workflow。`.map(name, transform)` 在同样的只读视图上执行同步纯转换。它有独立的历史和提交位置，不创建组件执行。每个数据节点都必须返回 JSON。没有业务内容时显式返回 `null`。

技术名必须符合 `^[A-Za-z][A-Za-z0-9]*$`。同级名称唯一，循环体不能遮蔽可见的外层名称。同一组件可在不同位置复用，展示文案放在 `label` 中。

## 顺序循环 {#targets}

可串联或嵌套多个 `forEach` 和 `repeat`。回调返回非空的循环体构建器。每轮能读取先前的外层结果和本轮已提交的结果。`step.loop` 描述最内层的本轮数据：原始 `input`、从 0 开始的 `index`，以及 `total` 或 `max`。循环外按循环名读取整体结果。

| 循环 | 结果与控制 |
| --- | --- |
| `forEach(name, body, options?)` | 接收数组，按顺序收集每轮末值，包括 `null`。`[CONTINUE]` 跳过收集；`[BREAK]` 收集后退出。可选 `map` 在收集前执行。一起提供 `initial` 和 `reduce` 可逐项归并。空输入返回 `[]` 或 `initial`。 |
| `repeat(name, body, { max, until, onLimit? })` | 逐轮传递状态。`max` 是正整数。`[CONTINUE]` 消耗一轮，先判断 `until(state)`，再检查上限。`[BREAK]` 立即返回状态。达到上限时按 `onLimit` 转到后续同级节点；省略时 Run 失败。 |

`map`、`reduce` 和 `until` 应为同步纯函数。`[BREAK]` 和 `[CONTINUE]` 只作用于当前 Workflow 内最近的循环。`[END_WORKFLOW]` 将当前值直接作为本 Workflow 的返回值。参见[路由](/zh/docs/reference/routing)和[复核示例](/zh/docs/develop/workflow)。

## 预览与续跑 {#preview}

`intloom loom inspect` 展示静态路径 `documents.count.measure`。历史中则用 `documents[0].count.measure` 和 `documents[1].count.measure` 区分两次执行。续跑复用已提交的 Map、已完成的调用和之前的轮次。聚合失败时从已提交的循环体结果重试。外部写入在完成记录落盘前可能重复，应保证可以安全重试。
