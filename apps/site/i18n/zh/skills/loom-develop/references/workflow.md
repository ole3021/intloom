# Workflow 和 Step {#workflow-and-step}

声明 `workflow({ inputSchema, outputSchema })`，添加至少一个节点，再调用 `.build()`。构建后的定义既可以导出为入口，也可以用作同一个 Loom 内的组件。`WorkflowInput<typeof count>` 和 `WorkflowOutput<typeof count>` 描述公开边界，与内部的步骤组合无关。

```ts
import { workflow, loomInputSchema } from "@intloom/loom-sdk";
import { z } from "@intloom/loom-sdk/zod";

export const count = workflow({ inputSchema: z.string(), outputSchema: z.number() })
  .map("lines", text => text.split(/\r?\n/).filter(line => line.trim()))
  .map("length", lines => lines.length)
  .build();

export default workflow({ inputSchema: loomInputSchema, outputSchema: z.number() })
  .step("count", count, { input: ({ prompt }) => prompt ?? "" })
  .build();
```

Workflow 的两个 Schema 都必须可静态描述 JSON。可用基本类型、字面量、枚举、数组、元组、严格对象、字符串键记录、联合类型、可空值和只读值。可选字段限于对象内部。可用简单范围约束、无标志或仅带 `u` 的正则表达式。避免 `z.object()` 剥离字段、强制类型转换、默认值、自定义细化、数据转换和延迟求值。数据规范化放在序列内。Kernel 使用原始 Zod Schema 校验实际输入和每个正常出口。这些限制不扩展到内部组件的 Schema。

| 目标 | 含义 | 执行边界 |
| --- | --- | --- |
| `.step(name, component, options?)` | Code 或 Agent | 每次调用产生一次组件执行 |
| `.step(name, child, options?)` | 已构建的 Workflow | 同一个 Run 内独立的输入和结果，只有其中的 Code 和 Agent 调用创建组件执行 |
| `.step(name, ask(request), options?)` | 必须取得的决定 | 持久化的问题，无组件执行 |
| `.map(name, transform)` | 同步的 JSON 纯转换 | 独立的历史和提交位置，无组件执行 |

技术名须符合 `^[A-Za-z][A-Za-z0-9]*$`。同级名称唯一，不能遮蔽可见的外层结果。用 `label` 提供展示文案。组件步骤中的数据按以下顺序流转。

```text
parsed Workflow input / round input / preceding business value
→ optional input.transform(value, step)
→ selected input schema
→ target invocation
→ selected output schema
→ optional output.transform(value, step)
→ JSON validation and route selection
→ Workflow output validation on exit
→ commit value and next position together
```

`input: fn` 和 `output: fn` 分别等价于在对应边界设置 `{ transform: fn }`。同时需要 Schema 和转换时用 `{ schema, transform }`，只校验时用 `{ schema }`。Step Schema 会替代 Code 对应的默认值。子流程仍会校验自己的输入输出，Agent 仍会校验自己的结果。转换可以异步执行。I/O 放在 Code 中。

子流程从自己的输入开始，初始时没有本地结果。调用方只看到经过校验的返回值。双方共享 Run ID、固定构建、工作目录、Store、模型设置和文件回执。不支持递归和跨 Loom 调用。

转换函数接收 `(value, step)`。只读视图包含 `step.name`、`step.previous?.name`、`step.input`、`step.steps` 和 `step.loop`。`step.input` 是当前 Workflow 解析后的输入。`step.steps` 按本地名称提供先前的业务值，跳过的节点没有结果。分支汇合处接收各条可达路径传入值的联合类型。

## Workflow 提问步骤 {#workflow-questions}

如果 Workflow 必须等到用户决定后再继续，且服务重启后仍要保留等待状态，请使用独立提问步骤。下面的 `0.8` 示例先询问姓名，再用校验后的姓名生成确认问题：

```ts
import { ask, loomInputSchema, workflow } from "@intloom/loom-sdk";
import { z } from "@intloom/loom-sdk/zod";

export default workflow({ inputSchema: loomInputSchema, outputSchema: z.boolean() })
  .step("name", ask({
      mode: "text",
      question: "Which name should appear on the report?",
      schema: z.string().trim().min(1),
      allowDefer: true,
  }))
  .step("approve", ask(step => ({
      mode: "confirm",
      question: `Use ${step.steps.name?.value} on the report?`,
  })), { output: answer => answer.value })
  .build();
```

静态 `ask` 定义可用 Zod 或 JSON Schema。Kernel 可以从固定构建中重新加载原静态校验器。同步或异步的问题工厂接收步骤视图，必须返回可序列化的问题。此处可以使用 JSON Schema 或省略校验规则，不能返回依赖运行时闭包的 Zod 校验器。

步骤直接收到答案：`{ status: "answered", value }`；设置 `allowSkip: true` 后，也可能是 `{ status: "skipped" }`。暂缓后仍等待同一道题。`ask` 步骤可以指定 `label`、输出转换和 `route`。在问题本身声明校验规则。

Kernel 先保存问题再释放执行进程。校验未通过时问题保持待答；接受时先保存答案，再确认并继续。如果继续时失败，续跑会使用已保存的答案。只有当步骤结果和下一位置一起提交后，进度才会推进。

## 结果和流程控制 {#result-and-control}

每个成功的数据节点都返回 JSON 值。没有业务内容时显式返回 `null`。不允许省略返回值、返回 `undefined` 或 `Promise<void>`。`data`、`error`、`next` 都是普通业务字段。用领域联合表达预期内的拒绝，技术故障抛出异常。

省略 `route` 时按顺序继续。设置后，在输出转换完成时选择唯一目标：

- `route: "save"` 选择后续同级节点。
- `route: { by: "kind", cases: { ready: "save", needs_review: "explain" } }` 收窄判别联合。分支键是非空业务字符串，可以包含下划线。布尔和数字字段使用对应的字符串键。
- `route: { select: value => value > 0 ? "some" : "none", cases: { some: "save", none: "explain" } }` 保留完整的业务类型。`select(value, step)` 同步执行。
- `[END_WORKFLOW]` 从当前 Workflow 返回，即使当前位置在嵌套循环内。`[BREAK]` 和 `[CONTINUE]` 控制本 Workflow 内最近的一层循环。

声明所有可能的分支。未知分支键会使步骤失败。禁止回跳和跨作用域跳转。`.build()` 检查所有正常出口的类型。作为入口执行时，校验后的最终值成为 `RunOutcome.value`。

用 `intloom loom inspect [DIR] [--entry ID] [--json]` 检查源码，预览 Schema、节点、路由、模型用途和工具。`--step-effort` 通过 `documents.review.check` 定位 Agent。运行时路径包含索引，如 `documents[16].review.check`。

## 顺序循环 {#sequential-loops}

```ts
import { code, workflow } from "@intloom/loom-sdk";
import { z } from "@intloom/loom-sdk/zod";

const length = code({ fn: (s: string) => s.length });
export default workflow({ inputSchema: z.array(z.string()), outputSchema: z.number() })
  .forEach("rows", flow => flow.step("measure", length), {
    label: "Rows",
    initial: 0,
    reduce: (sum, n) => sum + n,
  })
  .build();
```

顺序循环可串联或嵌套。回调返回非空的循环体构建器。首个节点接收本轮元素或状态，`step.loop.input` 保留该原始值，`step.loop.index` 从 0 开始。循环体能读取先前的外层结果和本轮已提交的结果。循环外按循环名读取整体结果。

`forEach` 提供 `step.loop.total`，按顺序收集每轮末值，包括 `null`。`[CONTINUE]` 跳过本轮聚合，`[BREAK]` 聚合当前值后退出。可选的 `map` 在收集或 `reduce` 前执行。`initial` 和 `reduce` 必须一起提供。空输入返回 `[]` 或 `initial`。

`repeat` 把每轮末尾的状态传给下一轮，首轮输入与轮末状态类型须兼容。先判断 `until(state)`，再检查总轮数上限 `max`（可读 `step.loop.max`）。`[CONTINUE]` 消耗一轮并判断 `until`，`[BREAK]` 携带状态直接退出。达到上限时可用 `onLimit` 指定后续步骤接收最后状态；省略时任务终止失败。续跑保留轮数。`map`、`reduce` 和 `until` 应是同步纯函数。

续跑沿用原 Run ID、入口、固定构建、工作目录和已提交的输入。转换或路由失败后，可以复用已落盘的成功组件执行或子流程返回值。已提交的 Map 不会重复执行。循环的 `map`、`reduce` 或 `until` 失败时只重做本轮末尾计算。结果落盘前已经发生的副作用仍可能重复，请使用幂等写入或业务键。
