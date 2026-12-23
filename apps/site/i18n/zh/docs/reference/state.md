# Run 状态、执行阶段与快照 {#state}

`status` 表示 Run 是否结束，`phase` 表示当前处理阶段，`resultReady` 提示客户端何时可以读取[任务结果](/zh/docs/reference/outcome#run)。待回答的问题和中断情况各有专门字段。

## RunStatus {#status}

```ts
type RunStatus =
  | { kind: "open" }
  | { kind: "ended"; reason: "completed" | "failed" | "cancelled" };
```

`open` 包括准备、等待回答、正在取消和收尾等情况。发生中断后，即使已经没有活跃的执行进程，任务也可能仍是 `open`。收尾记录成功提交后变成 `ended`。显式续跑可以重新打开同一个 Run，历史保留先前的结论。

| `phase` | 含义 |
| --- | --- |
| `preparing` | 准备资源、加载定义、解析输入 |
| `running` | 执行组件，包括等待业务问题的回答 |
| `pausing` | 正在停止 Workflow 的当前尝试和受管命令 |
| `paused` | Workflow 仍未结束，保留输入、进度和临时材料 |
| `cancelling` | 收到取消请求后停止工作 |
| `finalizing` | 完成清理，汇总结果 |
| `finished` | 收尾结果已提交 |

## 快照字段 {#snapshot}

[state --json](/zh/docs/cli/commands/state#snapshot) 找到任务后返回 `result.snapshot`。`revision` 跟踪状态变化，`cursor` 表示[对应的历史位置](/zh/docs/internals/records#snapshot)。以下字段在 `snapshot.state` 中。需要完整快照时，请省略 `--questions`。

| 字段 | 含义 |
| --- | --- |
| `runId`、`displayName?`、`loom`、`entryKind` | 任务编号、显示名称、实际绑定的软件包和入口类型 |
| `createdAt`、`updatedAt`、`elapsedMs?` | 创建和最近更新的时间。已有结果时提供两者相差的毫秒数，包括等待和中断的时间 |
| `status`、`phase`、`resultReady` | 是否结束、当前阶段、能否读取结果 |
| `conclusion?` | 收尾后记录的执行结论。正常完成时 `conclusion.status` 为 `succeeded`，`status.reason` 为 `completed` |
| `workflow?` | 可用的 `previous`、`current` 和 `next` 运行路径。`next: null` 表示结束。`stepPath` 携带结构化路径段，`loop` 报告轮次进度，`waitingFor` 标识提问步骤关联的问题，直至继续执行 |
| `pause?` | `{ type: "user" }` 或 `{ type: "upgrade", upgradeId }`。只有对应的升级流程能自动继续暂停的任务 |
| `resumeAbandonedAt?` | 用户放弃续跑失败 Workflow 的时间 |
| `questions`、`recordedQuestions?` | 待处理或暂缓的问题；后者还包含已经关闭的问题 |
| `executions` | 实际调用的 Code 和 Agent，包括编号和已有结论 |
| `interruption?` | 检测时间、阶段和原因 |
| `files`、`outputStatus?`、`cleanupFailures` | 文件回执、声明输出检查和清理问题 |
| `agentExecutionCount`、`usage` | Agent 执行次数和已报告的 token 用量小计 |

`usage` 可以包含 `inputTokens`、`outputTokens`、`reasoningTokens` 和 `totalTokens`。每一项的 `known` 是已报告用量的合计，`reportedBy` 是报告了该项的 Agent 执行次数，报告用量为零也算一次。对照 `agentExecutionCount` 可以判断统计是否完整。推理 token 已计入输出 token，不能重复相加。

## 读取结果 {#result}

`result` 可能返回 `not-found`、`not-ready` 或 `ready`。就绪后先看 `outcome.status.reason`，再解释 `value` 和 `files`。某次组件执行即使是 `succeeded`，后续步骤转换仍可能失败。重试前先看[历史](/zh/docs/cli/commands/history)和[续跑条件](/zh/docs/cli/commands/cancel-resume#resume)。

`state` 区分当前轮和已完成轮数：`index: 7`、`completed: 7`、`total: 19` 表示正在处理第 8 批，已完成 7/19。限次循环显示 `max`。查看 `resumeReason` 判断可续跑的原因。Run 分别统计 Agent 执行、生成、修正、模型请求、工具调用及已知 Token 数；缺失总量时标记用量不完整。结算时 `elapsedMs` 包含执行、等待和暂停时间，模型耗时在执行期间单独统计。
