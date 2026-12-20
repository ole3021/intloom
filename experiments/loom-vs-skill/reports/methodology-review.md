# Independent methodology review

审阅日期：2026-12-10。审阅者独立读取实验 runner、两例业务定义、独立 evaluator、通用 Executor 与模型适配器，未修改这些实现。框架基线为 `2919f13e0de843e2c036c3068b5b6e7e2bd01e40`；实验文件仍在开发，下面将发现时的阻塞问题与持续适用的解释边界分开。修复状态应以最终原始运行记录为准。

## 可成立的比较范围

这组设计能比较：相同专业方法和业务实现，用定制脚本、Skill 内附脚本、Loom+Kernel、相同 Loom+受限外部解释器四种方式执行时，哪些约束由谁实施，需多少适配代码，何种状态/证据可以保留。它不能单凭结果证明某种封装格式使模型更聪明，或代表完整 Agent Host 的最佳表现。

A/B 两组 runner 在每个案例中相同；业务 domain 由 Loom 的 TypeScript 源剥离类型后复制。这样避免专业知识或验收规则不等价，但也意味着这是**同一逻辑的封装和运行机制比较**，不是四支独立团队开发同一能力的生产率实验。代码行数必须分开计：共享业务知识/验收逻辑、组别专用 orchestration、通用 Runtime/adapter。不可把复制文件的行数直接解释为重复开发工时。

Group B 实际执行的是 Skill 附带的确定性 runner；不是宿主自主发现、读取并决定如何执行 Skill 的行为实验。Skill 提示允许 native subagents/hooks/tools，但本轮模型适配器统一要求 no tools，只做受控生成/评估。这个控制有助于隔离运行机制，但降低了对复杂 Agent Host 真实工作方式的外部效度；不得据此宣称 Skill 天生缺少治理或恢复。

## 已反馈的阻塞问题

| 发现 | 影响 | 建议与结果口径 |
| --- | --- | --- |
| 初版 Case B checkpoint 写 `stage-1/2/3.mjs`，独立 evaluator 查 `stage-parse/summarize/report.mjs` | 所有正常成果也会被判失败，属于实验 Harness 契约不一致 | 统一文件名；保留修前结果并标为 harness defect，不能归因任何组。 |
| 初版 `run.mjs` 用“runtime succeeded 且 delivery.json 存在”计算 `acceptanceResult` | 把文件存在代理为内部验收事实 | 使用明确的业务 acceptance 值/失败阶段；C 的 waitRun 返回 record envelope，需要通过 getRunOutcome 读公共业务值，不能错误地重复/漏解包。 |
| A/B subprocess 默认继承所有环境；D 显式扩展 process.env；Kernel 使用受控环境投影 | 工具权限不一致；Case B 模型生成代码能看到不同环境 | 实验执行环境统一最小 PATH 和显式变量，说明仍没有容器隔离。不要让原始 stderr/环境写进报告。 |

## 已复核的修正与新增证据

在后续代码复核中，独立 evaluator 已统一检查 `stage-1/2/3.mjs`；修前记录保存在 [preflight-evaluator-contract-mismatch.json](../results/preflight-evaluator-contract-mismatch.json)，修后32条 replay 的汇总为 [replay.json](../results/replay.json)。`run.mjs` 已从明确的业务 `accepted` 值判内部验收，并单列 `passed/failed/not_reached`；C/D 已记录完整编译包 hash。A/B 和 D 的 subprocess 环境已改为 PATH/必要临时目录与显式变量，未再默认继承全部环境。上述修正不改变框架基线。

另实际运行了 [Kernel crash recovery](../results/kernel-recovery.json)：第三次 Agent 适配器调用挂起时 SIGKILL 原宿主，核对持久 process_tracking 中的 worker 从 present 变为 ESRCH；新宿主再次检查进程停止证据后，finalizeInterruptedRun 并 resume 同一 Run。initialize/code1/save1 各启动一次，code2 启动两次，其余步骤各一次；已提交阶段未重复，stage1 文件 hash 保持不变，独立22项检查全通过。这里确实验证了进程死亡与持久 Step 恢复，但 Agent 仍为确定性夹具，不能外推模型会话恢复或高质量自主续写。

真实 pilot 暴露了另一个**共同能力封装缺陷**：Case C `planSchema.criteria` 允许任意 string，但 deliver 要求字面值 `cost/security/budget`。专业知识只描述标准含义，未完整说明机器字段必须精确取这些枚举。类似地，sources 要求原始ID，而 synthetic/tax 用字面字符串判断。这些规则应在 schema/明确字段说明中表达。模型语义正确的自由词仍可能过 schema、被业务门禁拒绝；此类失败不能归因 Loom 或 Skill 架构。必须保留首轮所有组的基线结果；若修正，应对所有组等量修正并另开实验版本。

## 必须保留的解释边界

1. **fixture 与 live 分开。** `replay.mjs` 是预先编写的确定性答案，modelCalls=0。三次 formal replay 验证机制重复性，不是三个独立 AI 试验。Case A 同样是 deterministic Git workers，不是并行模型工程团队。live 的试次单独统计；不足3次时明确 exploratory，不做显著性或稳定成功率推断。
2. **故障名称不等于真实故障机制。** `interrupted` 初版是在第三次 adapter 调用抛异常，没有杀宿主、重开 Runtime 或调用 resume；不能算 crash recovery。`tool_failure` 在报告例是 adapter 抛错，在编码例是生成源码导入缺失模块，二者都不能证明所有 Runtime tool failure 的行为。`workflow_constraint` 检查业务 criterion/feature 列表，不是错误 Workflow route。每条结果要标注 injection site 和 enforcement layer。
3. **技术成功、内部验收、外部验收分别保留。** 业务 acceptance 来自作者函数/脚本，Kernel 只负责按流程调用和记录；Skill 同样可调用强制校验脚本。独立 evaluator 重算业务结果，不能因为 Runtime 或 evaluator Agent 自称通过而通过。
4. **评分不是事实。** Case C 内部 reviewer 的 `score` 是生成链中的模型意见，不是盲评。当前 external evaluator 的 `subjective:null` 是准确口径。若补盲评，要隐藏group、使用同一细分rubric、保存评估模型和版本；不能把单一内部 score 当 professional quality score。
5. **指标命名要忠实。** 初版 evaluator 的 `criticalDefects` 是失败检查数量，未分级或按根因去重；应称 failed checks。`requirementCoverage` 实际是检查通过比例，且前置 import 失败会减少可执行检查数，不能直接跨失败样本当业务需求覆盖率。报告最好列固定需求清单、每条 pass/fail/not-executed 和独立总判定。
6. **C/D 的相同包要有证据。** runner 确实给两组相同 `loom/dist` 路径。记录 manifest、入口、资源与依赖元数据的整体 hash；不同工作目录、数据库和输出不进入包 hash。只有路径相同还不足以证明跨运行期间包字节没变。
7. **D 的成功是受限解释器执行成功。** D 没有调用 Kernel，但使用 SDK/Zod 和约三百行的确定性解释器；并不是外部 Agent 仅凭自然语言阅读规范就提供全部保障。它没有 Kernel 的 durable History、跨进程持久恢复、worker管理或完整 user/storage接口。能读懂、能完成、遵守所用子集、保障等价四层必须分开。
8. **真实模型仍有控制限制。** 所有 live 调用请求同一 Codex 模型/low配置，但服务未报告实际模型版本。C 使用内部 `openRuntime` seam桥接相同CLI，绕过Kernel默认Mastra adapter；测的是Kernel execution contract，不是其生产模型适配器。每次空tmp上下文隔离，但Codex内置背景指令仍存在。
9. **费用只能估算。** usage 来自 CLI turn.completed；真实计费不可见。USD20/M input、USD120/M output是敏感性假设，包含cached input按全价计算，并非已核实官方费率。预算模块执行准入余量检查和调用后累计，无已核实的provider硬token上限。失败/缺失usage不能记零；总成本应保留null或已知下界，不能称实付成本。
10. **实际任务规模有限。** Case B 是三功能 ledger，Case C 是固定三份虚构报价的采购短报告，难度与原文长期软件开发有明显差距。Case C 文件模板固定，主观质量只涉及模型生成的风险/理由等内容。结果支持有限控制流和门禁结论，不自动推广到复杂专业服务。
11. **恢复要真正读持久状态。** 初版 A/B runner 在一个进程里沿用 draft变量；写了progress但无读取恢复入口。Case B 分次模型调用只证明模型上下文重置，不证明宿主崩溃恢复。恢复实验应另记实际杀进程、重开、读取checkpoint、续跑的证据，并验证已提交步骤不重复。
12. **统计工具调用需统一层次。** 初版 C 的toolCalls为null，A/B包含fs/process，D包含agent/code/process计数，而CLI模型工具均为0。不要把这些异质对象比较为“模型工具调用次数”。可分别报告 model tools、runtime I/O、process invocation，无法观测者为null。

## Live pilot 暴露的共同契约缺陷

原始证据包括 [Group A模型记录](../logs/live-planner-generator-evaluator-A-smoke-none-2026-12-10T14-02-48-481Z-model.json) 和 [Group C模型记录](../logs/live-planner-generator-evaluator-C-smoke-none-2026-12-10T14-02-48-481Z-model.json)。这些是实际 Codex 调用最终响应与usage，不是fixture；下面分析的是共同实验包的专业契约缺陷，不是生产框架缺陷。

- **角色边界不完整。** 四组中的 Planner、Generator、Evaluator 和修订调用复用同一套instructions与专业知识，role只在任务JSON中变化。全局“缺少acceptance就拒绝”没有限定为最终发布门禁。实际Generator因此把尚未收到评审视为不能给出最终推荐，返回待验收/拒绝陈述，而任务期望 `recommendation` 是vendor ID。应区分“生成待审草稿”和“批准最终交付”，不能让生成阶段依赖尚未执行的审核。
- **质量rubric与输出schema不一致。** 知识要求 clarity、traceability、useful tradeoffs、actionable recommendation 四项分别1–5；reviewSchema只有一个score、passed、issues，没有四项评分字段。实际模型把分项意见塞入issues，甚至把要求不存在的评价记录作为拒绝理由。单一score也无法用于用户要求的可比较质量统计。
- **机器字段要求藏在验收Code里。** criteria/criteriaCovered是array<string>，但业务gate要求精确cost/security/budget枚举；recommendation是string，但gate实际要求精确vendor ID。模型可输出语义正确、schema合法的长句，仍不能通过业务门禁。规范已经能表达enum/refinement，因此不能据此称Loom Specification缺少该能力；这是本次作者未完整表达它。
- **修订评审缺少前一评审证据。** `main.ts`的recheck及A/B runner只向第二次Evaluator传plan和draft。Generator收到前次review后，在修订文本中引用其结论和评分；第二次Evaluator未收到那份review，实际以“历史评审断言缺少证据”拒绝。此处是作者选择的context投影遗漏，Kernel执行了定义的投影，没有证据显示它丢失应传的数据。
- **issues语义未约束。** gate要求issues为空才能交付，但schema/提示未清楚区分阻塞缺陷、正面核验记录与主观评分。实际Evaluator把正确算术、总体意见和评分写进issues。应提供明确的issue语义与独立评分字段；不应把“有说明文字”一律当严重缺陷。

这些失败提供了可复用的经验：专业能力封装需要阶段目标、字段语义、数据交接和验收门禁彼此一致。Compiler通过、每步schema通过，都不证明这四者一致。首轮仍应完整保留；任何共同修正之后的结果应另列版本，不能用修后成功覆盖基线失败，也不能用首轮失败给四种架构排名。

## 推荐报告表

每个case/group至少分别列：fixture smoke、fixture重复、live smoke、live重复、真实故障/恢复，各自给n；再列 runtime success、internal acceptance、independent success。业务success只由独立验收决定。正常任务失败、受控故障被正确拒绝、预算拒绝、Harness开发错误四类不要合成一个成功率分母。

治理结论应标注来源：指令、模型自觉、业务脚本、宿主Runtime、Loom规范。例如“所有组拒绝算术错误”支持同等业务脚本门禁有效；“Kernel保留已提交Step并跨进程恢复”才支持Kernel自身的增量治理价值。相同脚本达到相同验收时，正确结论是该场景没有观察到业务质量差异，而非框架价值被全面否定。
