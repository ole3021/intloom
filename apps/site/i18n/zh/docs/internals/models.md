# 模型选择与工具调用 {#models}

Agent 声明用途、指令、可用工具和结果结构。Kernel 根据用户设置确定模型，管理与模型服务之间的通信，记录服务报告的信息。一次 Agent 执行可以包含多轮模型调用。

<figure class="docs-diagram">
  <picture>
    <source media="(max-width: 679px), (min-width: 769px) and (max-width: 979px)" srcset="../diagrams/internals-models-compact.svg" width="336" height="552" />
    <img src="../diagrams/internals-models.svg" width="720" height="426" alt="根据 Agent 位置和用户设置选择模型与推理强度。工具结果在同一次 Agent 执行中发回模型。Agent 默认返回最终回复的文字；声明了结果 Schema 时，执行进程会解析并校验 JSON。" />
  </picture>
</figure>

## 准备一次调用 {#planning}

Meeting Notes 在两个位置使用同一个复核 Agent。`review` 建议中等强度，`recheck` 建议高强度，两者都选择 `reasoning` 用途。使用者可以为该用途选择一个模型，再单独调整某个步骤的强度。具体请求由[优先级规则](/zh/docs/reference/models#effort)决定。

准备期间，执行进程确定本次调用的指令，读取选中的 Skill 正文，并将结果 Schema 的输入结构转换成模型可以参考的格式。模型能看到提示中提供的材料。之前步骤的数据需要由 Loom 明确传入。

## 模型请求工具时 {#tools}

开发示例 [Trip Planner](/zh/examples/trip-planner/README) 允许模型按行程节奏查阅相应建议。负责连接模型服务的进程将工具请求发回 Kernel。Kernel 核对声明的名称和当前执行，再请 Loom 执行进程校验参数并调用 Code。返回的结果可以用于下一轮模型调用。

工具与 Agent 共用执行编号，使用当前任务的资源。工具记录保留调用名称、时间和状态。如何查看用量和停止运行，见[工具调用和模型轮次](/zh/docs/reference/tools#limits)。

## 从回复得到业务结果 {#reply}

对结构化复核，适配器会选出最终答复的文字。执行进程解码 JSON，应用原始的[结果 Schema](/zh/docs/reference/structured-output)。一份格式正确的否决意见可以让流程进入修订。回复格式无效则会导致调用失败。

Agent 回执可以分别记录请求的强度和服务报告的强度。即使后续结果校验失败，也可能已经有用量记录。服务没有报告的用量仍为未知。可以通过[历史](/zh/docs/cli/commands/history#usage)对照执行前的计划与实际记录。
