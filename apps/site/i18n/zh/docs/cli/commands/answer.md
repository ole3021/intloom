# 回答问题：answer {#answer}

`answer` 使用问题编号 `QUESTION_ID`。同一次任务可能提几个问题，每道题都有自己的编号。

## 先看题目 {#question}

```sh
intloom state RUN_ID --questions --json
intloom answer QUESTION_ID
```

第一行列出等待回答和已暂缓的问题。从 `result.snapshot.state.questions` 中选择一项，将它的 `questionId` 填入第二行。在终端中省略答案，可以根据提示作答。使用 `--json` 时需要直接提供答案。

## 按题型提交 {#forms}

以下命令分别适用于不同的题目。比如，假设审稿 Loom 允许你选择需要核查的项目，选项「数字」和「引用」的值分别是 `figures` 和 `sources`，就可以使用最后一行。

```sh
intloom answer QUESTION_ID --yes
intloom answer QUESTION_ID --text "Confirm the sample size."
intloom answer QUESTION_ID --text-file ./reply.txt
intloom answer QUESTION_ID --choice figures
intloom answer QUESTION_ID --choice figures --choice sources
```

| 题型 | 可用形式 |
| --- | --- |
| 确认 | `--yes` 或 `--no`；直接写答案时用 `/true` 或 `/false` |
| 文字 | `--text TEXT`、`--text-file FILE` 或直接写文字。文件为 UTF-8，`-` 表示标准输入 |
| 单选 | `--choice VALUE` 或直接写选项的 `value`。允许自填时可用 `--custom TEXT` |
| 多选 | 重复 `--choice`，允许时可以加 `--custom`；也可以直接写 `'["figures","sources"]'` |

直接写答案和使用选项二选一。直接写的文字或单选值以 `/` 开头时，写成 `//`。自填单选也可以写成 `/custom 'Other text'`。

## 读回执再继续 {#receipt}

使用 `--json` 时，先看 `result.status`。题目允许时，`--defer` 或 `/defer` 可以暂缓回答，`--skip` 或 `/skip` 可以跳过。

| 回执 | 退出码 | 接下来做什么 |
| --- | --- | --- |
| `accepted` | `0` | 回答或跳过已被接受，问题关闭 |
| `pending`，且 `result.question.status` 为 `deferred` | `0` | 暂缓成功。稍后用同一个题号作答 |
| `pending`，且 `result.question.status` 为 `pending` | `2` | 阅读 `result.question.issues`，用同一个题号更正回答 |

收到 `accepted` 表示校验后的答案已经保存。若 `result.resumeRequired` 为 `true`，请用任务编号[续跑 Workflow](/zh/docs/cli/commands/cancel-resume#resume)，无需重新提交答案。任务处于暂停状态时，需要先恢复才能回答待答问题。

如果退出码为 `1`，`not-found` 表示找不到问题，请核对题号和数据目录。`answered`、`skipped` 和 `cancelled` 表示问题已关闭。已经接受的答案不能替换，要查之前提交的内容可以查看[历史记录](/zh/docs/cli/commands/history)。

Loom 在最终结果中提出的建议没有题号，无法通过这条命令回复。
