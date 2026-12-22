# entry() 与公开入口 {#entry}

`entry(options)` 将 Code、Agent 或已构建的 Workflow 公开为入口，并可补充输入提示。返回的定义带有 `kind: "entry"`。在 `loom.yaml` 里用 `entry` 或 [entries](/zh/docs/reference/loom-yaml#entries) 中的一项选择这个导出。每次 Run 只用一个入口。

## options {#options}

| 字段 | 类型与行为 |
| --- | --- |
| `exec` | 必填，目标组件定义。Workflow 需要先调用 `.build()` |
| `inputSchema?` | 仅用于 Code 或 Agent，完整替代默认 [LoomInput](/zh/docs/reference/loom-input) |
| `inputDescription?` | 与提交形状相符的 [InputDescription](/zh/docs/reference/input-description) |
| `fromEntryInput?` | 仅用于 Code 或 Agent。`(input) => value` 接收解析后的公开输入，返回目标输入或对应的 Promise |
| `toEntryOutput?` | `(value, input) => result`，只用于 Code 或 Agent，可异步返回公开结果 |

下面的入口只把名字交给内部函数，返回问候时再带上调用者提供的 `id`。这个字段是业务数据，和 Intloom 用来查询提交回执的 `requestId` 相互独立：

```ts
import { code, entry } from "@intloom/loom-sdk";
import { z } from "@intloom/loom-sdk/zod";

export default entry({
  inputSchema: z.strictObject({ id: z.string(), name: z.string().trim().min(1) }),
  fromEntryInput: ({ name }) => name,
  exec: code({ fn: (name: string) => `Hello, ${name}!` }),
  toEntryOutput: (greeting, input) => ({ id: input.id, greeting }),
});
```

## 调用顺序 {#order}

1. 调用者提交 `z.input<typeof schema>`。Kernel 在准备阶段解析公开输入，得到 `z.output<typeof schema>`。
2. 如果配置了 `fromEntryInput`，等待它返回。没有适配器时直接使用解析值，默认 Agent 入口按 `prompt` 规则处理。Workflow 的首个节点和 `step.input` 都收到解析后的 Workflow 输入。
3. 执行组件并校验结果。成功后，`toEntryOutput` 的第二个参数仍是适配前的解析值。映射失败时不会把内部结果作为备用交付。

同一个组件用作步骤或工具时，不会调用入口适配器。Workflow 通过[终止步骤](/zh/docs/reference/routing#terminal)交付。Code 或 Agent 返回对象中的 `next`、`data` 和 `error` 仍是普通业务字段。

## 直接导出组件 {#bare}

直接导出的 Code 和 Agent 可使用模块级 `inputSchema` 和 YAML 适配器，如 `fromEntryInput: ./adapt.ts#adapt`。[Workflow](/zh/docs/reference/workflow#input) 始终自己提供两个 Schema。可以直接导出，也可以用 `entry({ exec, inputDescription })` 添加提示。直接导出 Workflow 时模块可重新导出同一个输入 Schema。禁止覆盖入口 Schema 或添加入口适配器，包括 YAML 适配器。

不要重复声明公开 Schema 或适配器。类型推断和验证方法见[设计入口与输入](/zh/docs/develop/entry)。
