# 从组件返回值到成果交付 {#delivery}

Kernel 分别记录业务返回值、已确认的文件写入和声明输出检查。任务收尾时，再将它们与技术结论一起保存。这样，客户端既能显示没有文件的复核意见，也能从失败任务中找到已经写出的文件回执。

<figure class="docs-diagram">
  <picture>
    <source media="(max-width: 679px), (min-width: 769px) and (max-width: 979px)" srcset="../diagrams/internals-delivery-compact.svg" width="336" height="478" />
    <img src="../diagrams/internals-delivery.svg" width="720" height="356" alt="Kernel 分别记录通过校验的返回值和确认的写入。收尾时清理资源、检查声明路径，再提交结果和结束状态。客户端可分别查看业务值、文件回执和输出检查。" />
  </picture>
</figure>

## 怎样确定业务返回值？ {#value}

Code 和 Agent 入口可以用 `toEntryOutput` 转换成功返回的值。组件记录保留自身的结果。如果转换失败，内部结果不会代替公开结果交付。Workflow 在每个正常出口按 `outputSchema` 校验，成功后才提交返回值。调用方收到完整的值，包括 `null` 和业务对象中的 `data`、`error` 或 `next` 字段。

以 Meeting Notes 为例，再次复核未通过时，Workflow 返回复核意见并结束。`status.reason` 为 `completed`，使用者可以从 `value` 读到具体问题。因为没有执行 `save`，`files` 为空。

## 怎样登记一次写入？ {#write}

复核通过后，Meeting Notes 生成 Markdown 并调用 `fs.write` (`deliver: true`)。Kernel 先把文字写入目标目录中的临时文件，再尝试创建目标文件，默认保留已经存在的文件。遇到 `EEXIST` 时，Loom 改用下一个带序号的名字。只有保存成功后，才会报告选定的文件名。

Kernel 会在 Workflow 步骤提交之前，及时记录符合条件的写入。历史保留每次写入，`files` 按路径保留最后一次。之后取消或失败都无法撤销已经完成的写入。

## 以后再打开文件时检查什么？ {#locate}

对于有声明路径的 Code 入口，`outputs` 汇总收尾时的检查。已经存在的文件即使本次没有写入，也可能通过检查。反过来，Meeting Notes 动态命名的文件可以有写入回执，同时显示 `outputs.status: "none"`。

使用者打开已登记的文件时，客户端会请 Kernel 重新检查路径。路径现在仍需指向工作目录内、任务临时目录外的可读普通文件。这个检查无法证明内容没有被修改。参阅[交付规则](/zh/docs/reference/files)和 [result --locate](/zh/docs/cli/commands/result#locate)。
