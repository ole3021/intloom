# 脚本、JSON 输出和退出码 {#scripts}

`run --json` 等到任务结束或需要处理时返回一个对象。请同时检查退出码和标准输出。即使任务正常结束，Loom 也可能决定不写文件。

```sh
intloom run @intloom/hello-loom --field nickname=Ada --json
```

从 `result.outcome.value` 读取问候语。保留顶层的 `runId` 和 `requestId`。任务结束时从 `result.outcome.entryId` 读取入口 ID，等待回答时从 `result.entryId` 读取。退出码为 `3` 时查看 `result.reason`。如果为 `question`，从 `result.questions` 取出问题编号并[回答](/zh/docs/cli/commands/answer)。

## 在后台运行 {#read}

以下 shell 脚本需要已经安装 Hello Loom 和 `jq`。它提交一次任务，显示两个编号，再[等待](/zh/docs/cli/commands/result#wait)最多一分钟。包里有多个入口时，传入 `--entry ID` 可以固定操作，即使以后默认操作改变也不受影响。希望跟随默认操作时可以省略这个选项。没有默认操作时，脚本必须指定 ID。

```sh
request_id=$(node -p 'crypto.randomUUID()') || exit $?
printf 'requestId: %s\n' "$request_id" >&2
receipt=$(intloom run --detach --package @intloom/hello-loom --field nickname=Ada \
  --request-id "$request_id" --json) || {
  code=$?
  printf '%s\n' "$receipt"
  exit "$code"
}
run_id=$(printf '%s\n' "$receipt" | jq -er '.runId') || exit $?
printf 'runId: %s\n' "$run_id" >&2
intloom wait "$run_id" --timeout 60 --json
```

`run --detach --json` 在受理回执的顶层返回 `runId`、`requestId` 和 `entryId`。用 `entry` 声明单个入口时，回执包含 `entryId: "main"`。从 0.8 迁移时，需要立即拿到回执的脚本请改用这种写法。原来的 `run --wait --json` 改为 `run --json`。

查询结果时，先读 `result.status`。只在 `ready` 时查看 `result.outcome.status.reason`、`value` 和 `files`。返回值可能是 `false` 或 `0`，请按字段是否存在来判断。

## 处理退出码 {#codes}

| 退出码 | 怎么处理 |
| --- | --- |
| `0` | 当前命令成功。收到结果后，还应核对业务要求 |
| `1` | 检查 `error` 或 `result`。可能找不到记录、需要确认停止，或任务失败、被取消 |
| `2` | 检查命令、参数、输入编码、JSON、环境变量或待更正的回答 |
| `3` | `result` 尚未就绪、`run` 或 `wait` 需要处理，或 `wait` 超时。保留编号，查看 `result.reason`（如有） |
| `130`、`143` | CLI 收到 `SIGINT` 或 `SIGTERM`。用 `runId` 查看任务，尚未收到回执时用 `requestId` 查询受理情况。任务可能继续计费 |

## 让失败也能被程序识别 {#errors}

JSON 模式不会提示补填参数。命令出错时也应读取标准输出中的对象。常见的 `error.code` 有 `USAGE_ERROR`、`INPUT_ERROR` 和 `CLI_ERROR`。检查与构建的诊断通常在 `result.issues`；已结束任务的失败信息在 `result.outcome.error`。

构建失败时，`loom build` 和 `run --source` 都会返回 `sourceDir` 与 `result.issues`。`previousBuild` 为 `true` 表示 `dist/` 中仍保留上次的构建产物。此时 `run --source` 会停止，不会提交 Run。

如果提交时丢失响应，先用 [receipt](/zh/docs/cli/commands/receipt) 查请求编号。脚本应为每次新任务单独保存编号，限制日志中出现的材料和回答。帮助和版本始终输出文字。
