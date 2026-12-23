# 脚本、JSON 输出和退出码 {#scripts}

在脚本中使用 `--json`，同时检查退出码和标准输出。`run` 成功表示任务已受理。要确认它完成了什么，还要读取 `result`。

## 保存编号，再读取结果 {#read}

以下 shell 脚本需要已经安装 Hello Loom 和 `jq`。它提交一次任务，显示两个编号，再[等待](/zh/docs/cli/commands/result#wait)最多一分钟。包里有多个入口时，提交命令要加上 `--entry ID`。

```sh
request_id=$(node -p 'crypto.randomUUID()') || exit $?
printf 'requestId: %s\n' "$request_id" >&2
receipt=$(intloom run --package @intloom/hello-loom --field nickname=Ada \
  --request-id "$request_id" --json) || {
  code=$?
  printf '%s\n' "$receipt"
  exit "$code"
}
run_id=$(printf '%s\n' "$receipt" | jq -er '.runId') || exit $?
printf 'runId: %s\n' "$run_id" >&2
intloom wait "$run_id" --timeout 60 --json
```

`run --json` 的受理回执在顶层返回 `runId`、`requestId` 和 `entryId`。用 `entry` 声明单个入口时，回执包含 `entryId: "main"`。使用 `run --wait --json` 时，`runId` 和 `requestId` 仍在顶层。任务结束时从 `result.outcome.entryId` 读取入口 ID；任务等待回答等需要处理的情况则从 `result.entryId` 读取。

查询结果时，先读 `result.status`。只在 `ready` 时查看 `result.outcome.status.reason`、`value` 和 `files`。返回值可能是 `false` 或 `0`，请按字段是否存在来判断。

## 处理退出码 {#codes}

| 退出码 | 怎么处理 |
| --- | --- |
| `0` | 当前命令成功。收到结果后，还应核对业务要求 |
| `1` | 检查 `error` 或 `result`。可能找不到记录、需要确认停止，或任务失败、被取消 |
| `2` | 检查命令、参数、输入编码、JSON、环境变量或待更正的回答 |
| `3` | `result` 尚未就绪或 `wait` 提前返回。保留编号，查看 `result.reason`（如有） |
| `130`、`143` | CLI 收到 `SIGINT` 或 `SIGTERM`。检查任务是否已经受理 |

## 让失败也能被程序识别 {#errors}

JSON 模式不会提示补填参数。命令出错时也应读取标准输出中的对象。常见的 `error.code` 有 `USAGE_ERROR`、`INPUT_ERROR` 和 `CLI_ERROR`。检查与构建的诊断通常在 `result.issues`；已结束任务的失败信息在 `result.outcome.error`。

构建失败时，`loom build` 和 `run --source` 都会返回 `sourceDir` 与 `result.issues`。`previousBuild` 为 `true` 表示 `dist/` 中仍保留上次的构建产物。此时 `run --source` 会停止，不会提交 Run。

如果提交时丢失响应，先用 [receipt](/zh/docs/cli/commands/receipt) 查请求编号。脚本应为每次新任务单独保存编号，限制日志中出现的材料和回答。帮助和版本始终输出文字。
