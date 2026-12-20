# 提问、回答与执行等待 {#interaction}

Code 调用 `context.user.ask` 时，执行进程创建问题并等待。Kernel 会记录问题，客户端可以稍后作答，也可以在连接同一服务的另一个终端里回答。

<figure class="docs-diagram">
  <picture>
    <source media="(max-width: 679px), (min-width: 769px) and (max-width: 979px)" srcset="../diagrams/internals-interaction-compact.svg" width="336" height="561" />
    <img src="../diagrams/internals-interaction.svg" width="720" height="512" alt="Code 提问并等待。客户端提交回答后，执行进程负责校验。Kernel 记录有效回答或获准的跳过请求后，Code 继续执行。回答无效或暂缓时，问题仍待处理。" />
  </picture>
</figure>

## 客户端收到了什么？ {#question}

以[开发指南](/zh/docs/develop/interaction)中设想的人工确认为例：是否在纪要里保留「建议周五交稿」？问题包含题干、补充信息、题型和允许的操作。选择题还包括选项。可执行的回答校验规则保留在执行进程中。

Kernel 将 `questionId` 与 Run 和 EXE 关联。工作台可以从状态快照中显示待处理的问题，命令行客户端也可以用同一个编号[提交回答](/zh/docs/cli/commands/answer)。等待期间，任务仍然可以处于 `running` 阶段。

## 什么时候算回答完成？ {#answer}

执行进程先检查回答是否符合题型，再应用作者提供的 Schema，最后重新检查题型。Kernel 记录这次提交和处理结果后，等待中的函数才继续执行。确认题回答 `false` 也算有效回答。

回答无效时，问题会保持 `pending`，附带草稿和校验问题。允许暂缓时，暂缓后的状态为 `deferred`。两种情况下都可以沿用原编号再次提交。回答通过或按约定跳过后，问题关闭。当前视图会移除旧的校验问题，历史保留此前的尝试。

## 关闭客户端或停止任务会怎样？ {#stop}

关闭工作台后，本地服务和等待中的函数仍在运行。取消任务会中止等待。收尾时，未解决的问题会记为已取消。以后重试 Workflow 步骤时，可能再次执行 `ask`，产生新的问题编号。

已发布的 Meeting Notes 采用自动复核。它最后列出的问题属于[业务结果](/zh/docs/internals/delivery)，此时没有等待回答的函数或问题编号。支持的题型见 [user.ask](/zh/docs/reference/ask)。
