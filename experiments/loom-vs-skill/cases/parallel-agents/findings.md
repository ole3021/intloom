# Case A 实际执行证据

2026-12-10 在本机执行 A、B 各一次 smoke 和三次独立正式机制测试，顺序为 A smoke、B smoke、B1、A1、A2、B2、B3、A3。每次新建 bare Git 上游和三个独立 clone，初始任务相同，组间不读取成果或历史。原始数据见 [parallel-agents.json](../../results/parallel-agents.json)。

8/8 次完成，外部集成测试均为 6/6；共观察到 60 次 push rejection，均通过 pull/rebase/retry 恢复。8/8 次在 `summarize` worker 持久化 claim 后发送 SIGTERM，新进程读取 Git 和 task file 并完成工作。每次保留各 worker 的 JSONL 事件、最终 Git log、TAP 输出及交付源码副本。

这些结果验证 **确定性脚本的 Git 协调、进程恢复与外置集成验收**。三个 worker 的业务实现是预先编码的，不是实时 LLM 生成，因此模型调用、输入/输出 token 和模型费用均为 0。机器运行、实现、调试与本次研究对话的费用没有货币化；它们不等于零成本。工具调用总数未埋点，记为 null。

A 和 B 的脚本 SHA256 相同，B 是可以单独复制的 Skill 文件夹。这表明该协调机制可以由 Skill 附带脚本交付；它没有证明 Skill 比 Loom 更省开发成本，也没有对模型成果质量给出排序。

C/D 未运行本案例：本实验没有将自定义 Code 内并发或外部宿主编排冒称 Kernel 原生并行 Workflow。并行调度能力的源码判断以实施审计为准。

本案例没有验证：两个 worker 抢同一任务的互斥；Agent 自主发现和分配任务；真实模型的上下文恢复；容器隔离；长周期模型运行；主观代码质量；统计意义的模型成功率。不同模块认领是预先安排的。外部测试不读取 worker 自报结果，但测试与实现来自同一开发会话，独立性仅限执行和判定边界。

Skill 官方 `quick_validate.py` 因环境缺少 PyYAML 失败，未修改全局环境；使用仓库已有 YAML 库另行解析 frontmatter 并检查名称、description 和脚本路径，检查通过。这不是声称官方验证器成功。

首个 A smoke 运行时尚未增加最终源码复制逻辑；之后从该次实际临时仓库补存了产物，原执行结果与日志未改写。后续七次在执行结束时直接保存产物。`run-series.mjs` 会复用已有命名结果，重新执行需要使用新的 run ID。
