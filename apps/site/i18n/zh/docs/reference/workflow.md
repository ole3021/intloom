# workflow() 与 WorkflowBuilder {#workflow}

用 `.step(name, component, options?)` 直接传递上一步的业务值。`label` 和 Agent 的 `modelOptions` 不会改变连接方式。需要完整结果、转换或路由时用 `.step(name, { exec, ... })`。技术名在同一入口内唯一，标签可重复。允许 `OCR`、`PDF` 等名称，方括号保留给控制目标。

## 公开输入 {#input}

| 写法 | 公开输入 |
| --- | --- |
| `workflow()` | 默认使用 [LoomInput](/zh/docs/reference/loom-input) |
| `workflow(schema)` | 按指定的 Schema 解析，并用它的输出类型推断 `step.input` |
| `workflow<Input>()` | 只提供 TypeScript 类型，还需在[入口](/zh/docs/reference/entry)声明相符的运行时约束 |

公开 Schema 只声明一次。使用 `workflow(schema)` 时，运行时校验和类型推断来自同一份定义。需要表单提示时，可以用 `entry({ exec, inputDescription })` 包装已经构建的 Workflow。

## 添加步骤 {#builder}

```ts
import { code, workflow } from "@intloom/loom-sdk";
import { z } from "@intloom/loom-sdk/zod";

const text = z.string().trim().min(1);
const prepare = workflow(text).step("lines", {
  exec: code({ fn: (notes: string) => notes.split(/\r?\n/) }),
});

export default prepare
  .step("count", {
    input: { transform: ({ data }) => data },
    exec: code({ fn: (lines: readonly string[]) => lines.length }),
  })
  .build();
```

提交 `"Planning\nReview"` 时，`lines` 提交 `{ data: ["Planning", "Review"] }`。`count` 取出数组，返回 `2`。使用者看到的业务结果是数字 `2`。

步骤名必须非空且唯一，首尾不能是空白或 `_`。同一个组件可以用不同的步骤名多次调用。也可以先导出尚未完成的构建器，在另一个模块中继续追加步骤。

## 支持的执行目标 {#targets}

一个 Workflow 最多包含一个顺序循环组，组内可用 Code、Agent 和 `ask` 步骤。首步接收本轮元素或状态，`step.loop.input` 在本轮内保留该原始值，`step.input` 始终是公开输入。`step.loop.index` 从 0 开始。组内 `step.steps` 能读取先前的外层结果和本轮已提交结果，组外按循环名读取整体结果。不支持嵌套或串联循环、并行步骤、回跳、跨组跳转、子 Workflow 和跨 Loom 调用。

`forEach` 提供 `step.loop.total`，默认按顺序收集每轮末步的业务值。`void` 跳过，`null` 保留，末步的业务 `error` 会带着该错误结束 Workflow。可选的 `map` 在收集或 `reduce` 前执行。`initial` 和 `reduce` 必须一起提供。空输入返回 `[]` 或 `initial`。`[CONTINUE]` 跳过本轮剩余步骤，`[BREAK]` 退出循环，两者都可携带业务值参与收集或聚合。`[END_WORKFLOW]` 用当前结果结束整个 Workflow。

`repeat` 把每轮末尾的状态传给下一轮，首轮输入与轮末状态类型须兼容。先判断 `until(state)`，再检查总轮数上限 `max`（可读 `step.loop.max`）。`[CONTINUE]` 消耗一轮并判断 `until`，`[BREAK]` 携带状态直接退出。达到上限时可用 `onLimit` 指定后续步骤接收最后状态；省略时任务终止失败。续跑保留轮数。`map`、`reduce` 和 `until` 应是同步纯函数。

构建器会跟踪各条可达路径的结果类型。Compiler 根据公开 Schema 和适配器检查第一个连接。Kernel 在运行时检查实际数据和[路由](/zh/docs/reference/routing)。复核后分支交付的写法见[用 Workflow 安排步骤和分支](/zh/docs/develop/workflow)。

```ts
import { code, workflow } from "@intloom/loom-sdk";
import { z } from "@intloom/loom-sdk/zod";

const length = code({ fn: (s: string) => s.length });
export default workflow(z.array(z.string()))
  .forEach("rows", flow => flow.step("measure", length), {
    label: "Rows",
    initial: 0,
    reduce: (sum, n) => sum + n,
  })
  .build();
```

续跑沿用原 Run ID、入口、固定构建、工作目录和已提交的输入。成功的 EXE 已落盘时从输出转换继续；Step 已提交时从下一个位置继续。`map`、`reduce` 或 `until` 失败时只重做本轮末尾计算。结果落盘前已经发生的副作用仍可能重复，请使用幂等写入或业务键。
