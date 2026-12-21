# 文件回执与声明输出检查 {#files}

`RunOutcome.files` 记录本次任务确认的写入。`RunOutcome.outputs` 报告对 Code 入口声明路径的检查结果。[业务返回值](/zh/docs/reference/outcome#content)中的路径可以独立于这两项存在。

## RunFile 回执 {#receipts}

使用 `await context.fs.write({ path, content, deliver: true })` 交付 UTF-8 文本。保存到 `workDir` 内的非临时位置并符合登记条件时，Kernel 记录以下字段：

| 字段 | 含义 |
| --- | --- |
| `path` | 保存时的绝对路径 |
| `change` | `created`（新建）或 `overwritten`（覆盖） |
| `description?` | 旧版 Loom 提供的可选说明 |

历史保留每次交付。`files` 按路径保留最后一次交付，包括失败或取消前已经完成的交付。未设置 `deliver: true` 的普通写入、命令生成的文件和原有文件都不会产生回执。Meeting Notes 无需静态声明，就可以在每次运行时交付不同名称的文件。

## 静态 `output` 声明 {#declared}

对于交付路径固定的 Code 入口，可以在 `loom.yaml` 中声明一个映射：

```yaml
output:
  summary:
    type: markdown
    path: minutes.md
  attachments:
    type: files
    paths: [actions.txt, decisions.txt]
```

每个非空键代表一项输出。`markdown`、`file` 和 `folder` 使用单个 `path`，`files` 使用非空的 `paths` 数组。各项都可以提供 `description`。保留名称 `summary` 要求类型为 `markdown`。请使用相对于工作目录的具体路径，不能包含 `..`、反斜杠或通配符。

Kernel 在任务结束时检查 Code 声明。路径解析后必须位于 `workDir` 中的非临时位置，类型要匹配，目录不能为空。检查不会评估 Markdown 的内容质量，也无法证明文件是谁写的。

## 读取 `outputs` {#status}

没有适用的声明时 `status` 为 `none`，全部通过时为 `ready`，否则为 `incomplete`，并在 `issues` 中提供 `name`、`path` 和 `reason`。技术状态 `completed` 和检查结果 `incomplete` 可以同时出现。

`result` 按名称保存已记录的引用。一组文件只有部分可用时，也能保留相应路径。对外部工作目录，`current` 使用这些引用。对 Kernel 分配的目录，只有执行成功且检查为 `ready` 时才填入 `current`。这些字段反映记录时的情况。要检查当前能否访问，请用回执路径查询 [result --locate](/zh/docs/cli/commands/result#locate)。
