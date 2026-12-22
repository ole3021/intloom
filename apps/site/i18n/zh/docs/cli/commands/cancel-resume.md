# 暂停、取消与续跑 {#actions}

`pause` 暂停 Workflow。`cancel` 请求永久停止任务。`resume` 让符合条件的 Workflow 沿用原来的 Run ID 继续执行。

## 暂停 Workflow {#pause}

```sh
intloom pause RUN_ID --json
intloom runs --status open --phase paused
```

当前尝试会停止。执行进程和受管命令都停止后，阶段从 `pausing` 变为 `paused`。两个阶段都属于 `open`，尚无最终结果。重启后仍会保留暂停的 Workflow 及其工作材料。先恢复再回答暂停中的问题。取消优先于暂停。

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

服务确认原进程停止后，会检查保留的构建、依赖、工作目录、输入、共享数据和模型访问权限。暂停的 Workflow 保留原模型引用。调用失败时会发起新尝试。转换或路由失败时可复用成功的 EXE 或子流程返回值。已提交的 Map 和之前的循环轮次会保留。独立提问步骤保留原问题和已经确认的答案。用 `result.runId` 查询进度。

## 改变这次尝试的设置 {#options}

- 上一次通过 `--env NAME` 传入的值需要再次提供。
- 不写强度参数时保留原来的临时选择。`--clear-effort` 清除全部临时选择。
- 提供 `--effort` 或 `--step-effort` 会**整体替换**原来的临时选择，不能与 `--clear-effort` 一起使用。

要更换原文、改用另一份构建或从头执行，请用 [run](/zh/docs/cli/commands/run) 创建新任务。

## 放弃续跑 {#abandon}

`intloom abandon RUN_ID --confirm` 会永久放弃失败 Workflow 的续跑机会。只在核对过失败原因、决定保留当前结果时使用。历史会记录这项决定，之后可以重新尝试之前受阻的共享数据迁移。要结束已暂停的 Workflow，请使用 `cancel`。
