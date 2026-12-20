# 查询提交回执：receipt {#receipt}

提交后连接断了，先用请求编号查回执。如果已经受理，就能找回原来的 Run ID，继续查看进度。

## 提交前保留请求编号 {#request}

`run` 通常会自动生成编号。脚本要在断线后找回任务，可以先生成一个新的 UUID，保存到自己的任务记录中，再把同一个值传给 `--request-id`：

```sh
request_id=$(node -p 'crypto.randomUUID()')
printf '%s\n' "$request_id"
intloom run --package @intloom/hello-loom --field nickname=Ada --request-id "$request_id" --json
```

这里的变量只在当前终端会话里保留。通过其他终端查询时，用保存下来的值替换 `REQUEST_ID`。如果当时指定了 `--data-dir`，查询时也要带上相同目录。

```sh
intloom receipt REQUEST_ID --json
```

## 根据回执决定下一步 {#status}

| `result.status` | 说明 | 下一步 |
| --- | --- | --- |
| `found` | 已有受理记录 | 取 `result.runId`，用 [state](/zh/docs/cli/commands/state) 查看任务 |
| `not-found` | 当前目录里暂时没有这条回执，退出码为 `1` | 核对请求编号和目录，稍后再查 |

查不到回执时，原请求仍可能正在处理中。连接在提交时断开，`run --json` 的 `error.info` 也可能给出编号和查询命令。CLI 不会自行重发。

一个已经受理的请求编号只能对应一个任务。重复使用会引起冲突，原任务信息见 `error.details`。确定要另做一次时，请使用新的编号。
