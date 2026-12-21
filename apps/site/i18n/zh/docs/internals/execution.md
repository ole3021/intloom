# Run 的受理与组件执行 {#execution}

Kernel 受理一次 Loom 执行请求后，就有了一次 Run。入口或 Workflow 步骤实际执行一次 Code 或 Agent，就会产生一条执行记录，简称 EXE。任务也可能在准备输入时就失败，此时还没有第一条 EXE。

<figure class="docs-diagram">
  <picture>
    <source media="(max-width: 679px), (min-width: 769px) and (max-width: 979px)" srcset="../diagrams/internals-execution-compact.svg" width="336" height="556" />
    <img src="../diagrams/internals-execution.svg" width="720" height="440" alt="Kernel 核对安装、模型和工作目录，受理后生成回执和 Run ID。输入错误时，任务可能在第一条 EXE 产生前就结束。Workflow 每次调用步骤组件产生一条 EXE，完成输出转换和路由选择后才能提交步骤。" />
  </picture>
</figure>

## 受理前后分别检查什么？ {#admission}

受理前，Kernel 检查选中的安装和所有可能需要的模型。即使 Meeting Notes 的第一步就会发现文件内容为空，提交时仍需配置 `default` 和 `reasoning`。缺少模型配置可能导致任务无法创建。

Kernel 将请求回执和初始任务状态一起写入。如果客户端没有收到响应，可以用[请求编号](/zh/docs/cli/commands/receipt)找回任务。业务输入在提交记录之后才解析。例如，提交空昵称的请求可能已经有 Run ID，但随后会出现校验错误，EXE 数量为零。

## Workflow 怎样向前执行？ {#workflow}

公开输入解析并完成必要的适配后，Kernel 记录准备好的输入和第一个步骤的位置。每次调用组件或[提问](/zh/docs/internals/interaction)前，先记录这次步骤尝试。调用组件时，Kernel 会保留实际输入并记录组件的执行结论。组件成功返回或接受回答后，还要处理输出并确定路由。只有 `step.commit` 才会推进 Workflow。

Meeting Notes 初稿通过复核时，执行顺序是 `prepare → analyze → draft → review → save`，共五次 EXE。需要修订时会多出 `revise` 和 `recheck`。虽然复用了已有定义，两次调用仍然各有新的 EXE。

Workflow 调度和转换函数本身不产生 EXE。一次 Agent 执行中，模型可能多次请求[调用 Code 工具](/zh/docs/internals/models#tools)。这些调用都记在同一条 Agent EXE 下。

## 为什么 EXE 成功后任务仍可能失败？ {#commit}

复核 Agent 可以返回一份有效的判断，但接下来选择路由的转换函数可能抛出异常。这时 EXE 仍是成功的，步骤却没有提交。需要查看失败前后的[历史记录](/zh/docs/cli/commands/history#detail)，尤其是转换和路由。这一区别决定了[哪些工作可以重试](/zh/docs/internals/recovery)。
