# 中断、收尾与 Workflow 续跑 {#recovery}

服务崩溃后，Kernel 先确认之前的进程是否已经停止，再判断已有记录能够说明什么。这个过程可以在不执行 Loom 代码的情况下确定任务结果。主动请求暂停有单独的处理流程。

<figure class="docs-diagram">
  <picture>
    <source media="(max-width: 679px), (min-width: 769px) and (max-width: 979px)" srcset="../diagrams/internals-recovery-compact.svg" width="336" height="562" />
    <img src="../diagrams/internals-recovery.svg" width="720" height="412" alt="服务崩溃后，如果无法确认旧进程已停止，结果仍为 not-ready。确认后，Kernel 核对取消请求、已记录的交付和未完成的工作。明确请求续跑可重试符合条件的失败步骤。" />
  </picture>
</figure>

## 确认之前的工作已停止 {#stop}

关闭工作台后，负责调度的服务通常仍在运行。如果宿主本身意外退出，新启动的本地服务会检查记录中的执行进程和受管理的命令进程组。即使一条命令的主进程已经退出，同组的其他进程也可能还在运行。

服务会探测相关进程是否仍然存在，不会在探测时终止它们。启动记录不完整或无法确认进程已停止时，任务可能保持 `open`，结果仍为 `not-ready`。查询结果或重新打开页面不会触发重试。

## 根据已有记录收尾 {#settle}

已经受理的取消请求优先。否则，已记录的入口交付结果或已提交的终止步骤可以用来确定结果。入口带有输出适配器时，只有 EXE 成功的记录还不能证明已经交付。未完成的调用可以按失败收尾。如果缺少收尾所需的信息，结果可能仍需等待。

已经提交的复核结论无需再次调用模型就能恢复。清理和声明输出检查仍会影响最后显示的信息。详见[成果交付](/zh/docs/internals/delivery)。

## 暂停与升级 {#pause}

在 `pausing` 阶段，Kernel 停止当前尝试及受管命令。确认停止后，Workflow 可以保持 `paused`，暂不做最终清理。两个阶段都属于 `open`。取消优先。用户主动暂停的任务在服务重启或升级后仍保持暂停。

确认升级后，旧服务停止受理新任务，暂停符合条件的 Workflow，取消正在执行的独立 Code 和 Agent 任务。新服务只会尝试继续本次 `upgradeId` 暂停的 Workflow。缺少输入或环境变量时，任务可能保持暂停。`0.6.x` 服务不支持暂停，请等待活动任务结束或明确确认终止。

## 重试尚未提交的步骤 {#resume}

假设 Meeting Notes 收到一份格式无效的复核回复。此时 `prepare`、`analyze` 和 `draft` 都已提交，`review` 留下了一条失败的 EXE，没有提交步骤结果。明确发起[续跑](/zh/docs/cli/commands/cancel-resume#resume)后，原 Run 重新打开，从 `review` 开始新的尝试。它沿用已提交的初稿，获得新的 EXE 编号。之前的失败仍保留在历史中。

受理续跑前，Kernel 会核对保留的安装、步骤、原工作目录和当前的模型要求。仅供本次尝试使用的环境变量需要重新提供。已取消或已正常结束的任务、独立 Code 或 Agent 入口，以及没有可重试位置的 Workflow 都不能这样续跑。

## 已经发生的操作会保留 {#effects}

保存文件或更新存储可能已经成功，但步骤还没来得及提交就发生了中断。再次尝试时，这个操作可能重复执行。Meeting Notes 会换一个名字保存，保留已有文件。对于只能执行一次的外部写入，请使用稳定的业务标识，在重试前核对外部系统的记录。参阅[怎样设计可安全重试的步骤](/zh/docs/develop/errors#retry)。
