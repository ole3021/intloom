# Step 参数与数据流 {#step}

用 `.step(name, component, options?)` 调用 Code、Agent、`ask(...)` 或已构建的 Workflow。省略输入转换时，组件直接收到前一步的业务值。`label` 和 Agent 的 `modelOptions` 不会改变连接方式。

## 参数 {#options}

| 字段 | 行为 |
| --- | --- |
| `input?`、`output?` | 函数 `fn` 是 `{ transform: fn }` 的简写。对象形式还可指定 Schema。 |
| `input.transform?` | `(value, step) => supplied`，选出要校验的输入值 |
| `input.schema?` | Zod Schema，解析后得到组件能接收的输入 |
| `output.schema?` | Zod Schema，接受组件返回值或已经解析的 Agent 结果 |
| `output.transform?` | `(value, step) => result`，返回待提交的 JSON 值 |
| `route?` | 一个固定目标、`{ by, cases }` 或 `{ select, cases }`，见[路由](/zh/docs/reference/routing) |
| `label?` | 进度文案。引用和路由使用技术名 `name` |
| `modelOptions?` | 仅限 Agent 步骤，覆盖该 Agent 在此处的[强度建议](/zh/docs/reference/models#effort) |

两个转换函数都可以返回 Promise，都不会收到 `CodeContext`。对外部资源的操作放在组件中完成。

`.step("approve", ask(request))` 直接提交已接受的答案。可设置 `label`、输出转换和 `route`。静态[问题](/zh/docs/reference/ask)可以使用 Zod，工厂可以使用 JSON Schema。完整示例见 [Workflow 提问步骤](/zh/docs/loom-authoring/references/components#workflow-questions)。

## WorkflowView {#view}

两个回调取得相同的只读视图，内容是当前步骤提交前的状态：

| 成员 | 含义 |
| --- | --- |
| `step.name` | 当前步骤名 |
| `step.previous?.name` | 上一个实际执行的步骤名，第一步没有这一项 |
| `step.input` | 当前 Workflow 解析后的输入 |
| `step.steps` | 按步骤名保存的已提交结果，被跳过的步骤不在其中 |
| `step.loop` | 循环内可读原始 `input`、从 0 开始的 `index` 以及 `total` 或 `max` |

首步的 `input.transform` 收到 Workflow 解析后的输入；在循环体开头则收到当前元素或状态。后续步骤收到实际上一步的业务值。多个分支汇合时，这个参数可能是多种结果的联合类型。

例如，Meeting Notes 保存时会读取 `step.steps.revise ?? step.steps.draft`。前一步传来的是复核意见，而要保存的纪要来自更早的写作步骤。

## Schema 选择规则 {#schema}

对于 Code，Step 显式指定的 Schema 会替代 Code 对应的默认值。例如，`input: { transform: row => row.count, schema: z.number().transform(String) }` 会向 Code 提供字符串。即使调用步骤有额外转换，子 Workflow 仍会校验自己的输入和输出。

对于 Agent，准备好的输入要符合 [AgentInput](/zh/docs/reference/agent#input)。先执行它的 `resultSchema`，再执行与之不同的 Step 输出 Schema。组件执行失败会跳过 `output.transform`。即使组件执行成功，之后的转换或路由仍可能在步骤提交前失败。
