# 自然语言创作扩展实验

需求保存在 [requirements.md](requirements.md)，源包保存在 [loom/](loom/)。本次 Agent 只读取当前 authoring 契约和通用 executor，没有读取已有 Case B/C 的实现。生成包使用普通 Code、输入/输出 Schema 和两次文件交付；没有为了展示功能增加 Workflow 或执行时模型调用。

首次 Compiler build 成功。随后独立验证脚本重新执行 Compiler check/build，并把同一编译包交给公开 Kernel `startServer` API 与已有外部 executor。12 次执行对应 6 个固定输入 × 2 个运行环境：10 次有效输入完成交付；2 次不完整输入在交付前拒绝。外部检查 12/12 通过，5 对有效输入的 JSON 和 Markdown 文件逐字节相同。结果和包哈希见 [natural-language-authoring.json](../../results/natural-language-authoring.json)；每次运行的原始回执和文件保存在 `logs/nl-*`。

外部 executor 未增加供应商业务适配，也未调用 Kernel；同一个包仅依赖 SDK 的 Code 定义、Zod 与 `context.fs.save`。这支持当前格式适合作为**小型确定性专业规则的 AI 辅助创作目标**。它不证明完整规范已经与 Kernel 等价，也不证明通用 Agent 可以自行实现所有 Runtime 保证。

本次补足了自然语言中的计价单位、年度预算、同价规则及拒绝语义，并把假设写回需求。Compiler 检查结构、类型和加载条件，无法判断这些解释是否符合专业提供者的真实意图。独立业务测试仍然必要。

没有人工开发对照；主实验也是 Agent 参与制作，所以不能声称 AI 比人类成本更低或质量更高。`authoring-start.json` 到验证完成的时间只近似反映本次源码创作和工具运行的墙钟时间，不含此前阅读文档的时间。源码行数和文件数保存在结果中，验证脚本成本单独存在，不能被包装成“零成本”。执行阶段没有模型调用；创作阶段的模型版本、token 和费用在本子任务中无法精确计量。

结论应限于：**可以把一份明确化的 Markdown 需求生成、持久化并版本化为当前 Loom Code 包，经过确定性 Compiler 和外部测试，再用 Kernel 与兼容的外部执行子集运行。** 是否优于直接生成 Skill 脚本、是否适合复杂知识型任务、以及维护成本，都仍未由本扩展实验回答。
