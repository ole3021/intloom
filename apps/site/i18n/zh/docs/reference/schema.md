# Schema 校验与转换 {#schema}

作者用 Zod 描述可接受的数据和转换规则。推荐从 `@intloom/loom-sdk/zod` 导入 `z`。Kernel 在对应边界选择 Schema 并异步解析，支持同步和异步的校验与转换。

## 输入类型和输出类型 {#types}

```ts
import { z } from "@intloom/loom-sdk/zod";

const quantity = z.string().regex(/^\d+$/).transform(Number).pipe(z.int());
type Submitted = z.input<typeof quantity>;
type Parsed = z.output<typeof quantity>;
```

这里 `Submitted` 是字符串，`Parsed` 是数字。使用者提交 `"17"`，后续逻辑收到 `17`。如果把该 Schema 放在 Code 输出端，`fn` 就要先返回字符串，后续调用者才会拿到数字。

## 每个边界解析什么？ {#boundaries}

| 位置 | 解析前 | 解析后 |
| --- | --- | --- |
| 公开入口 | 使用者提交的 JSON | `mapInput` 或目标接收的值 |
| Step 输入 | 上一步结果或 `input.transform` 返回值 | 传给组件的输入 |
| Workflow 返回值 | 任一正常出口收到的值 | 交给调用方或公开入口的已校验结果 |
| Code 输出 | `fn` 返回的原始业务值 | 交给输出适配器或后续步骤的值 |
| Agent 结果 | 从最终回复解码的 JSON | `resultSchema` 的解析结果 |
| 问题回答 | 符合题型的值 | 仍须符合该题型的回答 |

公开入口使用公开 Schema，不再叠加 Code 自身的输入 Schema。Step 明确指定的输入或输出 Schema 替代相应的 Code 默认项。Agent 的结果先按 `resultSchema` 校验，再应用不同的 Step 输出约束。参阅 [Step](/zh/docs/reference/step#schema)。

## 静态投影 {#projection}

Compiler 在不调用业务校验函数的前提下，尝试把输入侧结构转换成 JSON Schema。公开输入的 JSON Schema 使用 Draft 2020-12，省略默认值、预设值和兜底值。`.describe()` 可以补充说明，不能代替 `.min()` 等约束。

[Workflow 输入和输出](/zh/docs/reference/workflow#input)都必须能静态投影。用 `z.strictObject()` 拒绝未知字段。`.trim()` 等规范化操作放在 Map 或 Code 中。每次调用子流程都会校验子流程自己的契约。

使用 `z.lazy()` 时，包括 `z.json()` 内部或管道输出侧，Code 和 Agent 入口的公开输入可能只有类型标记而没有静态 JSON Schema，运行时仍执行原 Schema。工具参数必须投影为对象，不能使用这种懒加载定义。模型最终回复的要求见[结构化输出](/zh/docs/reference/structured-output)。

## 错误信息 {#messages}

用 `z.string().trim().min(1, { error: "Enter a nickname." })` 等局部规则提供更正建议。Kernel 保留问题的 `code`、`path` 和 `message`。避免在错误里回显原始材料，也不要用全局 Zod 配置改变其他组件的消息。Schema 回调不会获得 `CodeContext`。
