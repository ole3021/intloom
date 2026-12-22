# Step 参数与数据流 {#step}

用 `.step(name, component, options?)` 直接传递上一步的业务值。`label` 和 Agent 的 `modelOptions` 不会改变连接方式。需要完整结果、转换或路由时用 `.step(name, { exec, ... })`。技术名在同一入口内唯一，标签可重复。允许 `OCR`、`PDF` 等名称，方括号保留给控制目标。

## 参数 {#options}

| 字段 | 行为 |
| --- | --- |
| `exec` | Code 或 Agent 定义 |
| `ask` | 在 `0.8` 中可提供静态[问题](/zh/docs/reference/ask)，或提供工厂函数，接收步骤视图并同步或异步返回可序列化的问题 |
| `input.transform?` | `(value, step) => supplied`，选出要校验的输入值 |
| `input.schema?` | Zod Schema，解析后得到 `exec` 能接收的输入 |
| `output.schema?` | Zod Schema，接受组件返回值或已经解析的 Agent 结果 |
| `output.transform?` | `(value, step) => result`，返回 `WorkflowStepResult` 或 `undefined` |
| `next?` | 从路由标识到后续步骤名或 `[END_WORKFLOW]` 的静态映射 |
| `label?` | 进度文案。引用和路由使用技术名 `name` |
| `modelOptions?` | 仅限 Agent 步骤，覆盖该 Agent 在此处的[强度建议](/zh/docs/reference/models#effort) |

两个转换函数都可以返回 Promise，都不会收到 `CodeContext`。对外部资源的操作放在组件中完成。

`ask` 步骤除问题外只允许设置 `output.transform` 和 `next`。省略转换时结果是 `{ data: answer }`。静态问题可以使用 Zod，工厂可以使用 JSON Schema。完整示例见 [Workflow 提问步骤](/zh/docs/loom-authoring/references/components#workflow-questions)。

## WorkflowView {#view}

两个回调取得相同的只读视图，内容是当前步骤提交前的状态：

| 成员 | 含义 |
| --- | --- |
| `step.name` | 当前步骤名 |
| `step.previous?.name` | 上一个实际执行的步骤名，第一步没有这一项 |
| `step.input` | 经过解析、尚未经过入口适配的公开输入 |
| `step.steps` | 按步骤名保存的已提交结果，被跳过的步骤不在其中 |
| `step.loop` | 循环内可读原始 `input`、从 0 开始的 `index` 以及 `total` 或 `max` |

第一步的 `input.transform` 收到适配后的值，没有适配器时收到解析后的公开输入。因为外部适配器可以改变类型，第一个参数会推断为 `unknown`。后续步骤收到实际前一步的完整结果。多个分支汇合时，这个参数可能是多种结果的联合类型。

例如，Meeting Notes 保存时会读取 `step.steps.revise ?? step.steps.draft`。前一步传来的是复核意见，而要保存的纪要来自更早的写作步骤。

## Schema 选择规则 {#schema}

对于 Code，Step 显式指定的 Schema 会替代对应的 `inputSchema` 或 `outputSchema`。省略 `input.transform` 时，前一步的完整结果要符合指定的输入 Schema 或函数参数。如果函数接受文字，而前一步返回数字，可以写 `input: { transform: r => r.data, schema: z.number().transform(String) }`。

对于 Agent，准备好的输入要符合 [AgentInput](/zh/docs/reference/agent#input)。先执行它的 `resultSchema`，再执行与之不同的 Step 输出 Schema。组件执行失败会跳过 `output.transform`。即使组件执行成功，之后的转换或路由仍可能在步骤提交前失败。
