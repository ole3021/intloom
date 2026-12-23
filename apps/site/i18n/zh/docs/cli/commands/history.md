# 追查执行过程：history {#history}

`history` 按发生顺序显示任务记录。要知道 Meeting Notes 的初稿有没有通过复核，可以查找 `review` 之后是直接保存，还是先进入 `revise`。

## 从摘要找到详情 {#detail}

```sh
intloom history RUN_ID
intloom history RUN_ID --json
intloom history RUN_ID --failures
intloom history RUN_ID --entry HISTORY_ID --json
intloom history RUN_ID --execution EXECUTION_ID --json
```

文本突出关键事件。JSON 中的 `result.entries` 按顺序列出摘要。以下三个选项每次只能选一个：

- `--failures` 只保留 `status` 为 `failed` 的记录。复核判定不合格可能属于正常的业务结果，未必会出现在这里。
- `--entry` 使用摘要里的正整数 `historyId`，读取当时记录的 `result.entry.data`。
- `--execution` 使用 `executionId` 读取 `result.execution`。每次调用 Code 或 Agent 步骤都会产生新的执行编号。Agent 执行期间调用的 Code 工具记在该 Agent 的 `toolCalls` 中。

嵌套 Workflow 的 `stepPath` 标识调用位置和循环索引。`documents[0].review.check` 和 `documents[1].review.check` 分别对应两项。Map、循环和子流程调用都有自己的提交记录。只有内部的 Code 和 Agent 调用会创建组件执行。

组件返回之后，步骤还可能在整理数据或选择下一步时失败。核对前后记录，尤其是续跑过的任务。一次续跑成功后，之前的失败仍然留在历史中。

独立提问步骤记录步骤尝试和问题，没有 `executionId`。Code 和 Agent 的提问归属相应的组件执行。`unavailable` 表示当前版本无法读取该条记录。其他记录仍可访问，即使原来的 Loom 已经移除。

## 核对模型用量 {#usage}

在 `result.entries` 中找到 `type` 为 `agent-receipt` 的记录。要核对 Meeting Notes 的第一次复核，找 `effort.step` 为 `review` 的那一条。用 `--entry` 单独查询时，以下字段在 `result.entry.data.facts` 中：

- `model` 是使用的模型。`effort.requested` 是请求中指定的推理强度，采用服务默认值时可以省略。
- `effort.reported` 是服务报告的强度，`usage.reasoningTokens` 是服务报告的推理用量。服务可能只提供其中一部分。`0` 是已知数值，缺省表示未知。

一次 Agent 执行可能发出多次模型请求，包括格式修正和工具调用后的后续请求。如果请求在服务报告用量前失败或取消，对应回执没有 Token 数。只要有请求缺少总量，[state](/zh/docs/cli/commands/state#usage) 就会标记 `metrics.incomplete`，并保留已知用量的小计。分享记录前请删去输入、回答和其他敏感信息。
