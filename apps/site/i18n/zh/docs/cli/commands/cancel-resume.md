# 取消与续跑：cancel 和 resume {#actions}

`cancel` 请求停止一次任务。`resume` 让符合条件的 Workflow 从未完成的步骤继续。两条命令都使用原来的 Run ID。

## 确认取消是否生效 {#cancel}

```sh
intloom cancel RUN_ID --json
intloom result RUN_ID --json
```

`requested` 和 `already-requested` 表示已经提出取消请求。`finalizing` 表示任务在收尾，`ended` 表示已经结束。`not-found` 时请核对编号和数据目录。

以 `result.outcome.status.reason` 为准。结果暂时为 `not-ready` 时，先看 [state](/zh/docs/cli/commands/state)。取消无法撤销已发送的请求、已产生的费用或已写出的文件。

## 判断能否续跑 {#resume}

先用 [history](/zh/docs/cli/commands/history) 查看失败或中断的位置。只有原来是 Workflow，且有尚未提交完成的步骤，才有可能继续。单独的 Code 或 Agent 入口、已取消和正常完成的任务都不适用。

例如，保存纪要的步骤已经写出文件，来不及记下步骤完成就中断了。续跑可能再写一份。请先核对现有文件和外部操作，再决定是否执行：

```sh
intloom resume RUN_ID --json
```

本地服务会确认原进程已停止，并检查保留的构建及其依赖、工作目录、步骤和当前模型设置。受理后读取 `result.runId`，用它查询新进度。如果已有记录足以确定任务结果，服务会自行完成收尾，无需重新执行步骤。

## 改变这次尝试的设置 {#options}

- 上一次通过 `--env NAME` 传入的值需要再次提供。
- 不写强度参数时保留原来的临时选择。`--clear-effort` 清除全部临时选择。
- 提供 `--effort` 或 `--step-effort` 会**整体替换**原来的临时选择，不能与 `--clear-effort` 一起使用。

要更换原文、改用另一份构建或从头执行，请用 [run](/zh/docs/cli/commands/run) 创建新任务。
