# code() 与 CodeFn {#code}

`code(options)` 返回带有 `kind: "code"` 的定义。创建定义时只保存 `fn`，不会执行它。可以直接导出该定义，传给 [entry()](/zh/docs/reference/entry)，用作 [Step](/zh/docs/reference/step)，或作为[工具](/zh/docs/reference/tools)提供给 Agent。

## 参数和函数签名 {#options}

| 字段 | 约定 |
| --- | --- |
| `fn` | 必填，业务函数，可同步或异步执行 |
| `inputSchema?` | Zod Schema，作为步骤或工具的默认输入约束 |
| `outputSchema?` | 校验原始返回值的 Zod Schema，解析结果交给调用方 |
| `name?` | 模型看到的工具名，用作工具时必填 |
| `description?` | 功能说明，用作工具时必须填写非空文字 |

```ts
type CodeFn<Input = LoomInput, Output = void> = (
  this: void,
  input: Input,
  context: CodeContext,
) => Output | Promise<Output>;
```

内联函数会推断 `context` 类型。单独定义函数时可以用 `CodeFn` 或 [CodeContext](/zh/docs/reference/context) 标注类型。调用时不绑定 `this`。作者无需提供 `kind`、模型选择或执行元数据。

## 输入和输出类型 {#types}

声明 `inputSchema` 后，函数的输入类型推断为 `z.output<typeof inputSchema>`。声明输出 Schema 时，`fn` 的返回值要符合该 Schema 的**输入类型**。下面的入口会去掉标题首尾空白，并把函数返回的字符串转换成对象：

```ts
import { code, entry } from "@intloom/loom-sdk";
import { z } from "@intloom/loom-sdk/zod";

const title = z.string().trim().min(1);
const makeHeading = code({
  inputSchema: title,
  fn: (value) => `# ${value}`,
  outputSchema: z.string().transform((heading) => ({ heading })),
});
export default entry({ inputSchema: title, component: makeHeading });
```

提交 `" Review "` 会得到 `{"heading":"# Review"}`。入口输入由公开 Schema 处理，Code 自身的输入 Schema 不会再执行一次。Step 可以显式替换 Code 的输入或输出约束。详见 [Schema 选择规则](/zh/docs/reference/schema#boundaries)。

## 执行和失败 {#execution}

直接返回 [JSON 数据](/zh/docs/reference/data)。Workflow 步骤在完成可选的输出转换后，将值交给下一个节点。无业务内容时显式返回 `null`。独立 Code 和 Agent 工具可返回 `void`。独立入口还可用 `mapOutput` 转换结果。`fn` 调用的普通函数属于同一次执行，Code 工具则属于调用它的 Agent 那次执行。

需要报告失败时可抛出普通 `Error`。耗时工作要检查 `context.signal`。实际写法见[用 Code 实现业务规则](/zh/docs/develop/code)。
