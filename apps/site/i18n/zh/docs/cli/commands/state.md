# 查找任务和查看进度：runs 与 state {#state}

不知道任务编号时，用 `runs` 查找。已有 Run ID 时，用 `state` 读取这次任务当前的状态。两条命令都只读取一次。

## 筛选任务 {#runs}

```sh
intloom runs
intloom runs --loom @intloom/meeting-notes --limit 5
intloom runs --loom @example/notes --entry save
intloom runs --status open --phase running --json
intloom runs --active
```

用 `runs --entry ID` 按实际运行的入口筛选（用 `entry` 声明时为 `main`），或用 `runs --project DIR` 按项目筛选。两者可组合使用。

列表按创建时间从新到旧排列。`--loom` 使用不带版本号的包名。`--status` 区分尚未结束的 `open` 和已结束的 `ended`。`--active` 只列出当前服务正在调度的任务。已经中断、仍需确认停止情况的任务可能是 `open`，却不在活动列表里。

`--phase` 可以选 `preparing`、`running`、`pausing`、`paused`、`cancelling`、`finalizing` 或 `finished`。要同时查看已暂停和已释放执行进程、正在等待独立问题回答的 Workflow，用 `--status open`。

文本默认列出 10 条，JSON 默认 100 条。`--limit` 接受 1 到 1000。使用 `--json` 时读取 `result.entries`，并检查 `result.issues` 是否列出了当前版本无法读取的记录。若有 `result.nextCursor`，保留原筛选条件，加上 `--cursor CURSOR` 读取下一页。

## 看一次任务的进度 {#snapshot}

```sh
intloom state RUN_ID
intloom state RUN_ID --json
intloom state RUN_ID --questions --json
```

第一行显示便于阅读的摘要。第二行返回完整快照，第三行只查待答问题。使用 `--json` 时，`result.status` 为 `found` 表示查到了任务。先看 `result.snapshot.state` 中的这几项：

- `phase` 为 `paused` 时，检查 `pause`，先恢复任务。运行中的 Workflow 若有 `questions`，请核对每道题的 `questionId`，再用 [answer](/zh/docs/cli/commands/answer) 回答。`--questions` 只保留处理问题所需的状态和题目。
- 若 `workflow.waitingFor` 仍存在，`questions` 为空且阶段为 `running`，表示回答已保存。请核对是否需要手动续跑。
- 有 `interruption` 时，先看中断说明。需要继续原任务时，查阅[续跑条件](/zh/docs/cli/commands/cancel-resume#resume)。
- `resultReady` 为 `true` 时，用 [result](/zh/docs/cli/commands/result) 读取结论。正常完成、失败和取消都可能有结果。

如果返回 `not-found`，请核对数据目录和编号。手上只有请求编号时，先[查提交回执](/zh/docs/cli/commands/receipt)。

## 用量统计包含几次调用？ {#usage}

在完整[快照](/zh/docs/reference/state#snapshot)中，查看 `result.snapshot.state` 下的 `agentExecutionCount` 和 `usage`。例如，`agentExecutionCount` 为 `3`，`usage.reasoningTokens.reportedBy` 为 `2`，表示三次 Agent 执行中，只有两次报告了推理用量。`usage.reasoningTokens.known` 是这两次的合计，第三次用量未知。

如果连 `reasoningTokens` 这一项都没有，说明没有一次执行报告过这项用量。要逐步核对，可以查看 [history](/zh/docs/cli/commands/history#usage)。

`state` 区分当前轮和已完成轮数：`index: 7`、`completed: 7`、`total: 19` 表示正在处理第 8 批，已完成 7/19。限次循环显示 `max`。查看 `resumeReason` 判断可续跑的原因。Run 分别统计 Agent 执行、生成、修正、模型请求、工具调用及已知 Token 数；缺失总量时标记用量不完整。结算时 `elapsedMs` 包含执行、等待和暂停时间，模型耗时在执行期间单独统计。
