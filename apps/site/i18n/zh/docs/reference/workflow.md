# workflow() 与 WorkflowBuilder {#workflow}

`workflow()` 创建构建器。每次调用 `.step(name, options)` 都会追加一个命名步骤，并返回新的构建器。`.build()` 生成 `WorkflowDefinition`，包含 `kind: "workflow"` 和按声明顺序排列的 `steps` 数组。至少需要一个步骤。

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

每个 [Step](/zh/docs/reference/step) 用 `exec` 调用同包的 Code 或 Agent，或用 `ask` 征求决定。所有步骤属于同一次 Run。只有实际调用组件时才创建 EXE。暂不支持嵌套 Workflow、跨 Loom 调用和循环结构。

构建器会跟踪各条可达路径的结果类型。Compiler 根据公开 Schema 和适配器检查第一个连接。Kernel 在运行时检查实际数据和[路由](/zh/docs/reference/routing)。复核后分支交付的写法见[用 Workflow 安排步骤和分支](/zh/docs/develop/workflow)。
