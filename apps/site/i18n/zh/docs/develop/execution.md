# 选择 Code、Agent 或 Workflow {#execution}

如果能用确定的规则完成整项工作，先用 Code。需要模型理解材料、作出判断时，用 Agent。工作中有必须按顺序完成的步骤，或某个判断会决定后续操作时，再考虑 Workflow。

## 什么需要由程序保证？ {#code}

Meeting Notes 要在文件重名时保留原件，并为新文件尝试另一个名字。这条要求可以直接检查。用 [Code](/zh/docs/develop/code) 调用文件保存接口，根据实际错误决定是否换名，比提前猜测文件是否存在更可靠。

如果工作只包括生成一段固定格式的问候，一个 Code 就够了。格式化日期、清理文件名等辅助函数可以在 Code 内部调用。

## 什么需要模型判断？ {#agent}

判断一句话是提议还是承诺，要结合上下文。可以把原文、判断标准和期望的结果结构交给 [Agent](/zh/docs/develop/agent)。模型需要查一份资料时，可以提供一个用途明确的 Code 工具。

如果让模型自行决定是否调用工具并不影响任务是否合格，可以把选择留给它。每份纪要都必须经过复核，就应该把复核安排成一项必经步骤。

## 哪些顺序不能交给模型决定？ {#workflow}

<figure class="docs-diagram">
  <picture>
    <source media="(max-width: 679px), (min-width: 769px) and (max-width: 979px)" srcset="../diagrams/develop-execution-compact.svg" width="336" height="492" />
    <img src="../diagrams/develop-execution.svg" width="720" height="318" alt="Code 读取会议原文，Agent 分析、起草和复核。初次复核通过就由 Code 保存纪要，否则修订一次再复核。再次复核通过则保存，仍未通过则只返回复核意见。" />
  </picture>
</figure>

[Workflow](/zh/docs/develop/workflow) 让作者明确写出这个顺序和停止条件。同一份 Agent 定义可以用在两次复核中，每次调用有独立的输入和记录。

使用者能独立启动的每项操作都可以有自己的[公开入口](/zh/docs/develop/entry#operations)。一次 Run 内可以组合同包的 Code、Agent、[提问步骤](/zh/docs/develop/interaction)和子 Workflow。同步计算用 Map，逐项处理用 `forEach`，有次数上限的反复修订用 `repeat`。子流程可以提前返回给调用方。暂不支持跨 Loom 调用。
