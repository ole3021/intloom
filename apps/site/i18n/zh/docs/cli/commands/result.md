# 读取结果和文件：result {#result}

`intloom result RUN_ID` 读取这次任务的最新结论。如果还没有结束，它会告诉你结果尚未就绪。再次查询同一个编号即可。

## 等待结果 {#wait}

```sh
intloom wait RUN_ID --timeout 60 --json
```

`wait` 持续跟踪同一任务，直到结束或需要处理。省略 `--timeout` 时不设时限，也可传入 1 至 2147483 的整数秒。超时或按 `Ctrl+C` 只停止等待，任务保持原状。JSON 包含 `result.status` 和 `result.reason`：

| 原因 | 退出码 | 下一步 |
| --- | --- | --- |
| `completed` | `0` | 查看 `result.outcome` 中的业务返回值和交付文件 |
| `failed`、`cancelled` | `1` | 检查 `result.outcome.error`、可能存在的 `failedStep` 和[历史记录](/zh/docs/cli/commands/history) |
| `not-found` | `1` | 核对任务编号和数据目录 |
| `question` | `3` | 读取 `result.questions`，按问题编号[回答](/zh/docs/cli/commands/answer) |
| `paused`、`interrupted` | `3` | 查看[状态](/zh/docs/cli/commands/state)，符合条件时[续跑](/zh/docs/cli/commands/cancel-resume)。答案已保存时仍可能需要续跑 |
| `timeout` | `3` | 再次等待或检查进度 |

参数错误时退出码为 `2`，按 `Ctrl+C` 时为 `130`。就绪后的执行结论与 `result` 一致，新任务包含 `entryId`、`entryKind` 和 `buildId`。旧记录可能缺少这些字段。

## 判断结果是否就绪 {#ready}

```sh
intloom result RUN_ID --json
```

| `result.status` | 说明 | 退出码 |
| --- | --- | --- |
| `not-found` | 当前数据目录中没有这个任务 | `1` |
| `not-ready` | 尚无最终结论，先用 [state](/zh/docs/cli/commands/state) 查看进度 | `3` |
| `ready` | `result.outcome` 包含执行结论 | 正常完成为 `0`，失败或取消为 `1` |

`ready` 时先看 `outcome.status.reason`，再读内容。`completed` 表示按 Loom 的安排执行完了。例如，Meeting Notes 可能正常返回复核意见，说明为什么这次没有保存纪要。

以 Meeting Notes 为例，`result.outcome.value.summary` 给出说明。实际写入的文件以 `result.outcome.files` 的回执为准，其中也可能包含中断前的写入记录。

如果结果包含 `result.outcome.value.data`，脚本可以读取其中的两个字段：

| `delivered` | `reason` | 说明 |
| --- | --- | --- |
| `true` | `delivered` | 纪要已保存 |
| `false` | `empty_input` | 原文文件为空白 |
| `false` | `not_meeting` | 材料中没有可供整理的会议记录 |
| `false` | `review_failed` | 修订后的纪要仍未通过复核 |

使用较早版本的 Meeting Notes 时，新任务也可能没有 `data`。遇到这种情况，请根据说明和文件回执判断。

## 单独查看成果 {#parts}

```sh
intloom result RUN_ID --value
intloom result RUN_ID --files
intloom result RUN_ID --outputs
```

三个选项每次只能用一个。加上 `--json` 后，所选字段仍在 `result.outcome` 里。

- `value` 是 Loom 返回的内容。它可以缺省，也可以明确为 `null`、`false` 或 `0`。默认文本预览用 `""` 显示空字符串。需要区分数据类型时，请用 `--json`。
- `files` 是已确认写出的文件记录。任务后来失败或取消，这些记录仍然保留。
- `outputs` 是对预先声明的输出位置的检查。没有声明时也可能有通过其他文件名交付的成果。

## 现在还能打开这个文件吗？ {#locate}

用 `files` 中的完整绝对路径替换 `ABS_PATH`，单独查询：

```sh
intloom result RUN_ID --locate ABS_PATH --json
```

`available` 表示这个文件已登记，仍在工作目录内且可读。`not-recorded` 表示没有相应回执，`outside-work-dir` 表示越出了工作目录，`unavailable` 表示现在无法访问，`not-found` 表示没有这个任务。只有 `available` 返回退出码 `0`。

文字里提到的位置只是线索。文件改名或被替换后，原回执也不能证明内容没变。要用电脑上的应用打开，请见[工作台文件操作](/zh/docs/cli/workspace/details#files)。
