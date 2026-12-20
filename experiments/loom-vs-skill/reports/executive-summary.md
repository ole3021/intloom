# IntLoom 与 Skill 对照实验：执行摘要

**本轮支持继续投入“开放能力契约＋可靠执行基础设施”，不支持“Loom天然提高专业成果质量”或“Skill只能提供软提示”。** 在修订后的真实模型任务中，Custom Harness、Skill、Loom＋Kernel、Loom＋External Executor四组全部通过相同的独立验收，未观察到Loom独有的质量或费用优势。Kernel最清楚的增量价值是统一的运行事实、交付记录与已提交Step的恢复；这些机制可以由Skill另写脚本实现，但有额外维护成本。

## 1. 背景与目标

目标不是比较功能数量，而是检验专业知识能否以更低综合成本转成独立、可验证、可复用的能力资产，并区分Specification、Kernel、Compiler、专业知识、模型及定制Harness各自的贡献。

审计基线：`2919f13e0de843e2c036c3068b5b6e7e2bd01e40`，Loom格式0.6，Bun1.4.4、Node26.13.0、macOS。本次只增加独立实验材料，**未修改框架源码、未提交或推送本仓库、未发布**。Case A只在隔离临时仓库中创建提交并向本地bare remote推送。原工作区干净，实验产物位于 `experiments/loom-vs-skill/`。

## 2. 当前实现状态

当前已经实现Code、Agent、扁平串行Workflow、输入/结果Schema、Code工具、Skills打包、Compiler、受管执行、Run/EXE状态、持久存储、History、用户问答、文件回执、Workflow续跑和CLI入口。现有SDK/Compiler/Kernel/CLI测试共 **203/203通过**，三框架包类型检查通过。

关键缺口是：没有独立的通用Acceptance声明；没有原生并行Agent协调、嵌套Workflow或跨Loom调用；thinking标签主要用于模型用途选择；预算默认值不等于包可声明的统一预算；Compiler的import检查不是安全沙箱。`execution:succeeded`可以伴随`outputs:incomplete`，因此运行成功不能作为专业成果验收成功。[完整审计及源码位置](implementation-audit.md)。

## 3. 实验设计与执行范围

四组共享任务、知识、Schema和外部验收，每组每次使用独立目录。C/D运行逐字节相同的编译包，保留包哈希和归档。C使用内部adapter注入点接入统一Codex transport，Kernel本身实际运行；未验证默认Mastra供应商路径。D不调用Kernel，依赖SDK、JavaScript/Zod和通用确定性解释器。

| 执行层 | 范围与结果 |
| --- | --- |
| 正常确定性回放 | Case B/C四组，各smoke＋3次机制重复，**32/32独立验收通过** |
| 故障注入 | 两案例四组共80条，**80条均未标为成功**；部分是模拟adapter故障 |
| Case A Git协作机制 | A/B共8次通过，60次push冲突恢复；0模型调用，C/D未执行 |
| 真实模型v1 | 7个已启动任务全部失败；Case B的D因token准入上限未启动 |
| 真实模型v2 | 修订Case C能力契约，四组各1次smoke，**4/4独立验收通过** |
| 真实进程恢复 | Case B四组均在SIGKILL后的新进程完成并通过22项独立检查；恢复方式不同 |
| 自然语言创作扩展 | 6输入×两执行环境，共12项检查符合预期：10交付、2预期输入拒绝 |
| 外部基础设施检查 | Executor 12/12，独立Evaluator对抗测试8/8；两个Loom离线npm归档消费通过 |

**回放次数不是模型实验次数。** 真实模型每组没有完成3次正式重复，所有质量与成本判断都是探索性的。[方法与原始数据解释](comparative-analysis.md)。

## 4. 三个案例的主要发现

**Case A：并行软件工程。** 原文的关键是可拆任务、独立工作区、Git协调与可反馈的测试。本次用三个确定性worker实现了真实Git并发、冲突与重启恢复；Skill携带同样脚本也通过。当前Kernel没有原生并行协作能力，因此没有借修改Kernel掩盖差距，也没有把脚本worker称为真实Agent团队。[研究与机制证据](research-report.md)、[Case A](../cases/parallel-agents/findings.md)。

**Case B：长周期增量执行。** ledger任务包含parse、summarize、report三个功能阶段、持久进度和实际Node验收。确定性流程和真实进程恢复成立；真实模型先导暴露了阶段标识的隐含约定，未形成成功模型成果。该任务没有复现长期Web开发、Git历史管理或浏览器E2E。不能宣称已验证长周期自主编码生产率。

**Case C：Planner / Generator / Evaluator。** 首版四组都失败：计算通常正确，但字段值、角色责任、评分结构与review交接不完整。只修实验包契约、同步应用于四组后，全部通过。这说明**知识封装与验收必须一致且对Agent显式可读；包格式本身不会修复含糊的专业契约**。原文也没有证明所有任务都应该固定拆成三角色。

## 5. 四组横向比较

修订Case C真实模型均使用请求模型`gpt-6-astra`、reasoning `low`，每组3次调用，模型工具禁用一致，确定性工具负责执行与验收。

| 组 | 独立验收 | 用时 | 输入/输出tokens | 敏感性估算 |
| --- | --- | ---: | ---: | ---: |
| A Custom Harness | 通过 | 44.20秒 | 62,247 / 616 | US$1.319 |
| B Skill | 通过 | 37.80秒 | 62,368 / 654 | US$1.326 |
| C Loom＋Kernel | 通过 | 41.68秒 | 62,501 / 570 | US$1.318 |
| D Loom＋External | 通过 | 40.33秒 | 62,365 / 663 | US$1.327 |

每组仅一次，不能把用时差异认定为框架优势。四组都正确推荐cedar，列明年度成本、安全与预算约束、风险和假设。内部模型review分数不作为独立主观质量分数；没有进行盲评，因此审美、专业表达质量波动仍未知。

实验执行阶段记录了39次Codex CLI调用（含探针），811,052输入、13,935输出tokens。按声明的敏感性费率估算US$17.893，实际账单不可得；研究、编写实验与协作子Agent的模型用量也不可得，不包含在此CLI台账。费率假设为输入US$20/M、输出US$120/M，包含缓存输入，**不是官方价格**。调用已停止。已验证成功成果的v2估算平均为US$1.322；若含失败先导与探针，则为US$4.473。不能忽略失败成本。[用量台账](../logs/live-budget.json)。

## 6. 已获支持的核心价值

| 价值 | 判定 | 本轮依据 |
| --- | --- | --- |
| Capability Independence | Partially Validated | 同一包在Kernel与外部解释器执行，跨三个包复用解释器 |
| Capability Ownership | Not Differentiated | Skill、代码、Git/npm也可提供相同所有权与控制 |
| Delivery Contract | Partially Validated | Schema、稳定包接口、业务值和文件回执存在；业务门禁仍由作者定义 |
| Outcome Assurance | Not Differentiated | 四组相同确定性门禁均能工作，未见Loom独有质量收益 |
| Execution Governance | Partially Validated | Kernel记录并恢复Run/EXE/Step；Skill需附加恢复实现 |
| Execution Flexibility | Partially Validated | Code/Agent/flat Workflow及外部执行子集成立；并行/跨Loom缺失 |
| Capability Composability | Unvalidated | 单包内部组合可用，跨独立Loom组合未实现或实测 |
| Capability Assetization | Not Differentiated | 文件、版本、测试可资产化；Skill也能，商业复用收益未测 |

“Not Differentiated”不表示没有价值，而是没有证明Loom独占该价值。[逐项归因与依据](strategic-recommendations.md)。

## 7. 尚未验证的关键主张

没有证据证明Loom总体开发更快、专业成果更好、真实模型多次执行更稳定，或长期维护更便宜。未测试不同组织的第二消费者、跨宿主完整conformance、真正长期多Agent并行、商业分发收益、跨Loom组合和任意外部副作用exactly-once。

A/B共享业务脚本是控制变量，不是独立开发成本对照。LOC只能描述代码规模。Kernel复用已有治理代码很有价值，但本轮没有测量它相对于成熟Host的总拥有成本。

## 8. Skill更合适的场景

当已有成熟Agent Host、任务偏开放式调研/写作/编码，且主要需要知识、参考材料、脚本与测试时，Skill直接、可分发，也能借宿主工具和附带程序强制校验。Case A及Case B恢复脚本反驳了“Skill只能提醒、不能强制”的假设。额外manifest、构建及Runtime学习成本未必产生收益。

本轮真实对照禁用了各组模型的原生工具，属于受控生成实验；没有测量强Skill Host的完整能力。因此这些结果尤其不能用于贬低原生Skill生态。

## 9. Loom/Kernel更有价值的场景

多个Agent或软件需要稳定调用同一能力，且要保留交付证据、持久问题、执行历史与可恢复阶段时，统一契约与Runtime有明确工程价值。

真实SIGKILL补测中，Kernel确认旧worker停止后恢复同一Run，只重试未完成的code2；先前提交的阶段未重做。Skill加resume脚本也继续coding2/3；D从入口重跑，额外重做initializer和coding1。**Kernel的增量是共用治理基础与事实，不是别人无法实现这些功能。** [恢复对照](comparative-analysis.md#5-真进程恢复的增量价值)。

## 10. Specification与Kernel的独立价值

Specification/SDK提供包身份、入口、定义读取、Schema和Context契约；Compiler提供类型、依赖、定义与产物检查；Kernel提供持久状态、受管调用、History、回执和恢复。专业规则与成果判据主要来自作者，模型负责生成与判断，Custom Harness负责本轮外部预算和评估。

D证明了受限运行时独立性，不是纯自然语言执行能力。需要明确区分：读懂包、完成任务、遵守完整契约、提供Kernel等价保证。当前只对前两个层次及部分确定性契约有支持；最后两个没有完整证据。[独立性审计](specification-independence.md)。

## 11. 当前产品与架构问题

重要语义分布在作者文档、SDK与Kernel中，尚无版本化的第二Runtime符合性集合。Context接口可移植，但问题持久化、进程组管理、工具预算和恢复不能由manifest单独还原。Schema可校验形状，却不能自动补全业务字段含义。静态输出声明、实际文件回执、技术结束和业务验收必须持续分开。

这轮还暴露了实验设计自身的问题：错误的stage文件名导致首次外部评估假失败，已经保留并排除；首版能力包隐含枚举导致真实模型全部失败，已保留为有效失败。不能把两种错误混为一谈。

## 12. 建议方向与投入顺序

**P0：** 公开当前已实现的执行语义与conformance正反例；明确技术成功、未验收、业务拒绝和验收通过；让专业规则的机器字段、Schema、角色交接和验收保持一致。优先复用本轮证据，暂不扩展通用Workflow DSL。

**P1：** 用真实第二消费者验证稳定宿主adapter、交付证据、持久交互和Step恢复；测量少写了多少治理代码、迁移与调试成本。Agent Native Execution保持通用轻量子集，不重建完整Kernel或Agent Host。

**P2：** 小规模投入Markdown自然语言创作。独立扩展已把专业规则生成成Code包，通过Compiler并在两个执行环境完成预期检查；五对有效JSON/Markdown逐字节相同。生成应持久化和版本化，Compiler负责确定性校验，业务歧义与专业质量仍需外部验收。没有人工开发基线，不能宣称AI创作更省成本。

模型调用、subagents、上下文压缩、浏览器、工具协议和Git协作优先复用成熟生态，只有真实消费者需要时才补最小Kernel能力。[完整P0/P1/P2建议](strategic-recommendations.md)。

## 13. 限制与未解决问题

真实模型样本小，精确模型版本和实际价格未知；一部分故障只是模拟；Case A不是LLM团队；Case B真实模型没有成功交付；没有独立主观盲评；外部Executor没有完整交互、持久状态或续跑；npm消费验证仅到安装/定义加载；未跑本次整仓`verify`、所有支持Node版本或生产发布验证。预算准入不是供应商硬费用上限。没有将任何这些缺口填成成功。

原执行包、最终产物、模型提示与最终回答、用量、故障记录和测试日志均已保存；凭据与原始provider stderr未保存。[复现入口](../README.md)、[原始数据](../results/summary.json)。

## 14. 最终战略结论

**值得继续投入Loom Specification与Kernel，但应收窄到“可验证、可互操作的能力契约，以及可审计、可恢复的原生执行”。** 当前证据不支持用“更聪明、更高质量、更便宜”作为主要差异化，也不支持把Skill视为弱对照。

对更强模型的判断属于战略推演：模型越能自行规划、协调和纠错，额外固定编排的收益越可能下降；版本化接口、可验证交付、执行事实与恢复责任仍然有用。但是否值得另建Runtime，仍取决于消费者已有Host能提供什么，以及真实复用成本能否下降。下一阶段应证明这一点，而不是继续增加组件或DSL复杂度。
