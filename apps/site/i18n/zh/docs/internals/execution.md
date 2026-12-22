# Run 的受理与组件执行 {#execution}

Kernel 受理一次 Loom 执行请求后，就有了一次 Run。入口或 Workflow 步骤实际执行一次 Code 或 Agent，就会产生一条执行记录，简称 EXE。任务也可能在准备输入时就失败，此时还没有第一条 EXE。

<figure class="docs-diagram">
  <picture>
    <source media="(max-width: 679px), (min-width: 769px) and (max-width: 979px)" srcset="../diagrams/internals-execution-compact.svg" width="336" height="556" />
    <img src="../diagrams/internals-execution.svg" width="720" height="440" alt="Kernel 核对安装、模型和工作目录，受理后生成回执和 Run ID。输入错误时，任务可能在第一条 EXE 产生前就结束。Workflow 每次调用 Code 或 Agent 步骤产生一条 EXE，完成输出处理和路由选择后才能提交步骤。" />
  </picture>
</figure>

## 受理前后分别检查什么？ {#admission}

受理前，Kernel 检查选中的安装和所有可能需要的模型。即使 Meeting Notes 的第一步就会发现文件内容为空，提交时仍需配置 `default` 和 `reasoning`。缺少模型配置可能导致任务无法创建。

Kernel 将请求回执和初始任务状态一起写入。如果客户端没有收到响应，可以用[请求编号](/zh/docs/cli/commands/receipt)找回任务。业务输入在提交记录之后才解析。例如，提交空昵称的请求可能已经有 Run ID，但随后会出现校验错误，EXE 数量为零。

## Workflow 怎样向前执行？ {#workflow}

Kernel 校验 Workflow 输入，将它与第一个位置一起记录。每次调用 Code 或 Agent、进入子 Workflow 或[提问](/zh/docs/internals/interaction)前，先记录这次步骤尝试。成功返回或接受回答后，还要处理输出并确定路由。每次 `step.commit` 一起记录本次变更和下一个位置。

Meeting Notes 初稿通过复核时，执行顺序是 `prepare → analyze → draft → review → save`，共五次 EXE。需要修订时会多出 `revise` 和 `recheck`。虽然复用了已有定义，两次调用仍然各有新的 EXE。

如果文件为空白，`prepare` 会转到 `explain`。这个 Map 会提交自己的结果，所以这条路径有两个已提交节点和一条 EXE。一次 Agent 执行中，模型可能多次请求[调用 Code 工具](/zh/docs/internals/models#tools)。这些调用都记在同一条 Agent EXE 下。

## 进入和退出作用域 {#scope}

执行栈为每个活跃的子流程调用和循环保留一帧。调用时记录子流程输入，子流程从空的结果集开始。循环记录当前轮次，循环体可读取外层之前的结果。子流程结束时向调用方返回一个通过校验的值，调用方继续转换和选路。只有根流程的返回值可以结束整个 Run。

例如，`documents[16].review.check` 标识第十七份文档的复核步骤。[结构化路径](/zh/docs/reference/context#info)区分循环、调用和步骤。Kernel 用静态路径 `documents.review.check` 选择模型设置和工具，用带索引的运行路径把问题、尝试和提交关联到具体的复核。

## 为什么 EXE 成功后任务仍可能失败？ {#commit}

复核 Agent 可以返回一份有效的判断，但接下来选择路由的转换函数可能抛出异常。这时 EXE 仍是成功的，步骤却没有提交。需要查看失败前后的[历史记录](/zh/docs/cli/commands/history#detail)，尤其是转换和路由。这一区别决定了[哪些工作可以重试](/zh/docs/internals/recovery)。
