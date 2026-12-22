# LoomInput 与输入资源 {#loom-input}

Code 和 Agent 入口默认使用 SDK 的 `LoomInput`。要在 Workflow 入口使用相同的路径处理和 `input.read` 权限摘要，从 `@intloom/loom-sdk` 导入 `loomInputSchema`，并指定 `inputSchema: loomInputSchema`。它是一个只读对象，三个字段都可以省略，不接受其他字段。

```ts
type LoomInput = {
  readonly prompt?: string;
  readonly files?: readonly string[];
  readonly folders?: readonly string[];
};
```

## 字段和路径 {#fields}

| 字段 | 含义 | CLI 简写 |
| --- | --- | --- |
| `prompt` | 文字，默认结构允许空字符串 | `--prompt TEXT` |
| `files` | 执行环境中的绝对文件路径数组 | `--file PATH`，可重复 |
| `folders` | 执行环境中的绝对目录路径数组 | `--folder DIR`，可重复 |

CLI 会解析路径简写中的相对路径。完整 JSON 中的路径按原值提交。默认输入的文件和目录会在准备时检查可用性并解析实际路径。字段保存路径，不会把文件内容嵌入 JSON。

默认 Agent 入口要求非空白 `prompt`，不接受文件或目录作为材料。需要模型处理文本文件时，可以先用一个 [Code 步骤](/zh/docs/reference/code)读取并选择要发给模型的内容。

## 自定义结构 {#custom}

自定义 Schema 取代整个默认对象，可以要求其他字段，也可以接受字符串等 JSON 值。即使字段也叫 `files`，含义和数量仍由作者定义。Meeting Notes 用只含一项的元组表示一个文件，用另一个对象分支表示文字。读取发生在 `prepare` 步骤。

`--field` 可以按原字段名填写简单值。自定义数组或复杂联合类型优先用完整 JSON。参阅 [run 的输入选项](/zh/docs/cli/commands/run#input)。

## 附件与输入的关系 {#attachments}

`--attach-file` 和 `--attach-dir` 指定的路径通过独立的 `inputResources` 传给服务。对于 Code 和 Workflow 入口，Kernel 会记录这些路径，在准备阶段检查它们。即使任务已经受理，附件不可用仍会导致输入校验失败。Agent 入口不接受附件。

Kernel 不会把附件路径写入传给 `fn` 的输入。`CodeContext` 和 `AgentContext` 也都没有提供附件列表。例如，使用默认输入时，只传 `--attach-file notes.txt`，输入仍为 `{}`。要把文件的绝对路径放进 `files`，请用 `--file notes.txt`。目录则用 `--folder` 填入 `folders`。使用自定义 Schema 时，请按 Loom 的要求填写相应的路径字段。

路径字段的[输入控件](/zh/docs/reference/input-description)只辅助填写。当前本机执行没有以这些选择为界的文件访问隔离。
