# V2 结构分析合并稿：工程承载、消费与价值归因

> 历史合并稿。最终结果以 [final-report.zh.md](final-report.zh.md) 为准；下文保留的阶段性 pending 和初步评级不代表当前最终结论。

状态：供最终 18 节中文报告合并使用，**不是最终结论**。写于 2026-12-11（Asia/Shanghai）。本稿仅使用本轮已完成的源码审计、冻结包、独立安装、第二消费者和受控升级证据；不读取正式组生成产品，不预先使用仍在运行的正式或新任务复用结果。最终报告第 6/8 节的实际成果、样本数、均值、波动、恢复事实和独立评价由主协调者整合后，须同步复核第 13 节评级。

本轮是 **Controlled Packaging Comparison**：相同专业方法及共享 Custom Harness，分别通过 Reconstructed Original CLI、完整 Skill、Loom 分发。这有助于控制知识与编排差异，不代表三个生态各自的最佳实践。Skill 可以携带完整代码、校验、状态与恢复机制；Loom 用 Code/resource 承载复杂体系，也不代表这些机制已成为 Kernel 的原生能力。

证据索引：

- [E0 当前实现审计](../audit/implementation-audit.md)、[机器与测试记录](../audit/environment-and-tests.json)、[真实中断确定性探针](../audit/probes/driver-recovery-results.json)。
- [E1 一手研究与重建边界](../research/research-report.md)。
- [E2 工程经济](engineering-economics.md)、[机器指标](engineering-economics.json)、[九包安装核验](../consumption/verification.json)。
- [E3 第二消费者报告](../consumption/second-consumer/README.md)、[统一指标](../consumption/second-consumer/summary.json)。
- [E4 受控升级与模型切换](../evolution/report.md)、[机器汇总](../evolution/summary.json)。
- [E5 当前 authoring 实现状态](../../../docs/loom-authoring/references/status.md)。
- [E6 有限外部 Executor](../external-executor/report.md)、[机器证据](../external-executor/summary.json)：当前 A Code 的有限 Context 适配，不能当完整 Executor。

## 3. Current Implementation Audit

基线 SHA 为 `2919f13e0de843e2c036c3068b5b6e7e2bd01e40`；声明格式 `0.6`，SDK/Compiler/Kernel/CLI 均为 `0.6.0`。源码版本与本地归档不证明公开发布。本机 Darwin arm64、Node 26.13.0、Bun 1.4.4、Codex CLI 0.174.0-alpha.17。四包重新 build 成功，实际执行 SDK 8、Compiler 37、Kernel 130、CLI 28 项测试，共 203 pass、0 fail、0 skipped；不是缓存结果。审计阶段真实模型调用为 0。未运行 root verify、远程 CI、多平台或多 Node 矩阵。E0 保留探针开发失败和修复，未删去不利记录。

| 当前能力 | 实现状态 | 可核实的边界与证据 |
|---|---|---|
| 单一 public Code / Agent / flat Workflow entry、npm identity、resources、schema references | Implemented and Verified | SDK `src/loom/manifest.ts:21`，Compiler `src/output/manifest.ts:9`；九包实际 dist、归档和安装核验。 |
| Compiler 类型、依赖、公共声明和资源检查 | Implemented and Verified | `prepare.ts:9`、`analyze-source.ts`、`assemble.ts`、`verify.ts`；两次新进程 inspection；实际 check/build。它检查载入和边界，不验证业务成果。 |
| 编译失败保留旧 dist | Partially Implemented | preparation 阶段失败保留旧输出；替换已经开始后写失败不保证旧输出，`authoring.test.ts:21` 有相应测试。不能宣称全流程原子发布。 |
| Code 与受管外部 command | Implemented and Verified | Kernel `executions/call.ts:164/220`；资源脚本经 `context.process.run` 真正运行。新版 A 包及第二消费者真实 Codex smoke 成功。 |
| 原生 Agent / Skill / same-Loom Code tools | Implemented and Verified，限正式测试覆盖 | Kernel `executions/agent/call.ts:40/90/168`；本轮专业模型路径采用 Codex Custom Harness，没有以真实 provider 验证原生 Agent 的专业表现。 |
| Input/output schema、Context、KV、history、Run/EXE | Implemented and Verified | `executions/call.ts:111/188/252`；新 probe 验证非法输入、真实命令、fs.save、host reopen 后 Loom KV 1→2；九包 27 个无模型入口检查通过。 |
| flat Workflow committed-step continuation | Implemented and Verified，粒度受限 | `executions/workflow.ts:29/223`；真实 SIGKILL 后同 Run 恢复，initializer 仅执行一次，3 EXEs 对应已完成、被中断、重试。该探针是确定性执行，不能记为正式 B 模型样本。 |
| Code/Agent 同 Run 继续、任意内部步骤自动恢复 | Partially Implemented / 当前入口不支持 | 只有 eligible Workflow step 可显式 resume；Code 内部 Harness 需自己管理语义进度。未提交 step 的文件和外部副作用不回滚。 |
| 并行/嵌套/回边 Workflow DSL | Missing | SDK `exec/workflow.ts:61/85` 仅平面 Code/Agent step 和向前 route。包内代码可以自行编排，因此缺少原生 DSL 不等于包无法承载。 |
| 任意外部 Agent 适配 | Partially Implemented | 受管进程可以调用外部 Host；公开 `startServer` 没有任意 AgentAdapter 注入选项，内部测试注入点不等于稳定公共扩展点。 |
| 成果验收 | Partially Implemented | 边界 schema、输出交付、技术状态已实现；专业规则、质量门禁、独立验收由包作者实现。`runs/outcome.ts:8` 的 completed 不等于专业目标通过。 |
| 用户提问及答案 schema | Implemented and Verified，限正式测试覆盖 | `tools/interactions.ts:30`、`runtime.ts:735`；本轮专业消费未专项验证交互体验。 |
| 本地安装与查询 | Implemented and Verified | `installations/acquire.ts:77-147`、CLI run/result；归档真实 npm 安装。`run --json` 提交返回 ID，`result` 查询 Outcome。 |
| CLI publish、Desktop run、跨 Loom 原生调用 | Designed but Not Implemented | E5 明确列为未实现；本轮未公开发布，也没有原生 child Run 组合实测。 |
| 远程执行与完整外部 Executor | Missing / Unverified | 当前本地 loopback host；未实现现成远程入口，未验证其他 runtime 完整执行本规范。 |
| Node 22/24/26、跨平台 | Implemented but Unverified，限声明 | 本轮只验证 macOS arm64 / Node 26.13.0，不能以 engines 字段替代兼容性测试。 |

直接导入 `fs`、`fs/promises`、`child_process` 的编译源会被 Compiler `typescript.ts:321-350` 拒绝；打包为工具资源并经 Context command 调用是当前支持的路径。这个检查不是 OS sandbox，不是对所有依赖行为的完全隔离。`process.run` 默认合计输出上限 1 MiB，非零 exit 返回 receipt，由 Code 决定失败语义；受管命令的生命周期、取消和后代清理是 Kernel 的贡献，内部 Agent 的角色、token、任务状态仍由 Harness 记录。

原生 Agent 的 low/medium/high purpose 与 Codex xhigh 不是同一配置。`executions/agent/model.ts:78/84` 当前 maxRetries=0，有工具 maxSteps=5、无工具 1；生命周期另有限制。专业任务采用相同 Codex Harness 避免宿主差异污染封装比较，也意味着未充分利用或评价原生 Agent 最佳实践。

**环境事实更正：**源码默认不转发 HOME/CODEX_HOME 的事实不变；但是第二消费者在完整宿主下按原 README、不带任何 `--env` 成功运行 Loom，Run `b2feb8eb-81f7-49c0-8114-1e4515f0f915` completed 且 marker 独立验证通过。因此不能将 `--env HOME` 写成本机必需配置，不能将 README 缺少该参数列为已经证实的本机缺陷。本轮没有调查凭据定位或 fallback，不能猜测机制。跨环境行为仍未验证。E3/E4 的 driver 显式 env 是各自配置选择。

## 7. Capability Representation Matrix

分类指机制的**承担位置与当前证据**，不是专业成果评分：Native＝由相关标准/宿主/Kernel 直接执行；Encapsulated＝随能力包分发的自定义实现；Adapted＝通过桥接映射到宿主能力；Restricted＝已有能力受明确限制；Unsupported＝所指原生接口当前没有实现；Unverified＝没有本轮执行证据。一个机制可同时为“Encapsulated + Adapted”，不能为制造单一等级丢失责任边界。

| 机制 | Reconstructed Original | 完整 Skill | Loom | 当前证据与限制 |
|---|---|---|---|---|
| A/B/C 专业知识、角色、任务、rubric | Encapsulated | Encapsulated | Encapsulated | 45 个资源副本与冻结共享资源 hash 相同；知识由本轮研究和专业作者提供。 |
| A 两个真实 Agent 的并行编排 | Encapsulated | Encapsulated | Encapsulated + Adapted | Harness `parallel()` 用 Promise.all 调真实 Codex，Loom 通过 Code→resource process；正式重叠时间和结果待主报告整合，不能从源码推定全部成功。 |
| A 独立 Git 工作区、任务所有权、交换和集成 | Encapsulated | Encapsulated | Encapsulated | Git clone/branch/lock/log 在共享 Harness。不是 Kernel 原生协作。文件/Git 隔离不等于容器或 OS 隔离。 |
| A 冲突制造与 Agent 解冲突 | Encapsulated | Encapsulated | Encapsulated | shared registry 冲突是受控设计；实际 merge 与处理质量需正式日志。不能把注入条件当真实成功证据。 |
| B initializer、feature list、progress、fresh context、Git history | Encapsulated | Encapsulated | Encapsulated | 四阶段专业提示和磁盘语义同源；模型/Host 新建会话，Kernel 不理解功能清单内容。 |
| B 已完成阶段 skip | Encapsulated：checkpoint 文件 | Encapsulated：checkpoint 文件 | Native：Workflow step.commit；Adapted：--phase | Original/Skill 无 phase 的循环检查 checkpoint；Loom 单阶段调用禁用这个 custom skip，由 Kernel 选择继续位置。正式 B 恢复表现待整合。 |
| B 未提交工作语义恢复 | Encapsulated | Encapsulated | Encapsulated + Restricted | 新 Agent 读进度/Git/文件；Kernel 重试未提交 step，不保证外部副作用 exactly-once。 |
| C Planner/Generator/Evaluator 角色与交接校验 | Encapsulated | Encapsulated | Encapsulated | `pge()` 校验 plan/review JSON、保持角色分离；Loom A/C 没有为展示功能额外加入 Workflow。 |
| C 截图、交互观察与浏览器依赖 | Encapsulated + Adapted | Encapsulated + Adapted | Encapsulated + Adapted | shared visual.mjs + playwright-core +已有 browser；不是 Kernel 内置视觉验收。截图存在也不自动证明交互合格。 |
| C 反馈修正与终止规则 | Encapsulated | Encapsulated | Encapsulated | 最多 3 次评价/2 次修正由 Harness for-loop 控制；达到次数上限不是专业验收成功。 |
| 输入/输出机器边界 | Encapsulated，较薄 | Encapsulated，较薄 | Native + Adapted | Loom public schema 和 Kernel enforce 已验证；Skill 能携带同等 schema，本轮 launcher 没有实现同样丰富的外层 schema。 |
| Run/EXE/history/Outcome | 自定义日志 Encapsulated | 自定义日志 Encapsulated；Host 记录 | Native，内部细节 Restricted | Kernel 看见 Code EXE、command 和阶段；不会自动把每个 Codex 会话变成原生 Agent EXE。 |
| command 取消及进程生命周期 | Harness/Host 承担 | Harness/Host 承担 | Native，透过 bridge | 资源 command 受管；嵌入式 controller 的停进程确认有额外协议责任。不是专业流程自动恢复。 |
| 显式 Skill 读取/调用 | 不适用 | Native Host 发现入口 + Encapsulated 脚本 | 原生 Agent 可加载 Skill，当前案例未用该路径 | E3 确认显式 `$parallel-agent-engineering` 后读取 SKILL.md；自动发现收益 Unverified。 |
| 外部 Codex subscription 调用 | Encapsulated + Adapted | Encapsulated + Adapted | Encapsulated + Adapted | 三组真实 smoke 通过；不是 Kernel 原生 Codex provider，也不是独立 Executor 互操作。 |
| 平面阶段定义 | 自定义代码 | 自定义代码 | Native | B 自然对应 4 个 Code steps；A/C 保持 Code entry。 |
| 原生嵌套/并行/循环 Workflow | 无共同 DSL 要求 | 无共同 DSL 要求 | Unsupported；Code 可 Encapsulated | 缺少此 DSL 不阻止本轮资源 Harness；不能推出某一复杂专业方法完全不可表达。 |
| 原生跨 Loom child Run 与恢复 | Unverified | Unverified | Unsupported / Unverified | 当前 native child Run 未实现；通过外部 CLI/client 的组合可能性没有实测。 |
| 无 Kernel 的完整 Loom Executor | 不适用 | 不适用 | Unverified | SDK 不依赖 Kernel不等于规范完整执行可脱离 Kernel；schemas/定义含可执行模块和 Context 语义。 |
| 无 Kernel 执行本次 A Code 的有限接口 | 不适用 | 不适用 | Adapted | E6 独立安装只有能力包/SDK及依赖，69行partial host用公开reader/schema执行1次真实marker；完整Context及治理未实现。 |
| 跨平台、远程执行、多年升级维护 | Unverified | Unverified | Unverified | 本轮不支持通用可移植性或长期成本结论。 |

包结构、入口和已验证的通用过程表明，当前框架有一条无需修改框架即可携带完整 Custom Harness 的路径。**“三个专业体系已经完整执行且无能力损失”必须由第 6/8 节正式机制及成果证据共同完成，不能由归档检查或 marker smoke 单独推出。**

## 9. Packaging & Development Economics

共享执行代码 main/agent/visual 合计 227 物理行、224 非空行、23,684 bytes；任务知识与 rubric 130 行、13,802 bytes；五资源共 37,486 bytes。只有一份独立编写的共享实现，九份分发副本不能记成九次开发。main 的 A/B/C 分段分别 34/24/25 行，公共段 73 行；这只是源码物理分段，Git、测试、checkpoint 与专业决策混合，不能假称为天然纯业务/纯治理隔离。

| Case/组 | Original | Skill | Loom |
|---|---:|---:|---:|
| A 归档 bytes / 文件 | 15,204 / 8 | 16,207 / 10 | 18,363 / 14 |
| B 归档 bytes / 文件 | 15,267 / 8 | 16,292 / 10 | 18,543 / 14 |
| C 归档 bytes / 文件 | 15,229 / 8 | 16,224 / 10 | 18,589 / 14 |
| 三包 wrapper 物理行合计 | 36 | 36 | 183 |
| 三包配置物理行合计 | 57 | 63 | 118 |
| A/B/C 直接 npm runtime 依赖 | 0 / 0 / 1 | 0 / 0 / 1 | 2 / 2 / 3 |
| 三包成功自动 check/build/pack 合计 ms | 540 | 430 | 3,661 |

最后成功冻结脚本总计 4,723 ms；这些不是人工开发、学习、调试或维护时间。后四项均未分离测量，不得填 0 或据此估计经济收益。wrapper 统计不重复计算 Compiler 生成的 JS/d.ts/maps；LOC 不能充当认知负担或质量分数。

Loom 的 56 行 process/schema adapter 加 A/C 3 行 entry 或 B 9 行 Workflow，带来了更丰富机器契约和阶段治理，也增加源码、依赖及构建动作。共享 Harness 未删除，所以本轮没有“通用治理代码总量显著减少”的证据。B 只是将已完成阶段的 skip 决策移交 Kernel，专业进度和恢复逻辑仍在包内。

合并安装图中 Kernel/CLI 可达依赖为 147/152 个；这是该实际安装树的依赖节点数，不是独立最小安装、加载库数、内存或运行成本。A/B Original/Skill 虽无 npm 运行依赖，仍要求 Node、Git、Codex、认证及可写文件系统。C 所有组另需 playwright-core 和已有浏览器。第二消费者的 Loom 独立准备安装计 173 个条目，口径与合并树可达依赖不同，不应相互替代。

A/B 也打包 C 的未用浏览器脚本及全部任务文本，是保持共享逻辑等价的实验选择，不是最佳发布实践。它可能扩大包体和暴露未用概念；不能用这组受控包体声称任何一类生态的最优成本。

学习与调试方面，可证事实是 Loom 多了 schema、Compiler、build output、dataDir、Run/Outcome、B resume 等概念；曾遇依赖解析以及宽泛 z.json() 穿过 Workflow 的 TS2589，后者改具体 summary schema 通过。这些说明有真实摩擦，但没有独立计时或新手样本，不能宣布学习成本更高多少。C 的交接和视觉标准收紧属于共享专业工程成本。

研究控制器 kernel-driver.mjs 的 128 行单独列账：它用于嵌入 Kernel、快照、恢复观测，不在能力包内；正常用户已能用 CLI 消费，不应将其全算作每包必付成本，也不能隐去它对本轮实验适配的贡献。

## 10. Distribution & Consumer Experience

第一层是九包的 prepared-install：复制九能力与四框架归档至独立 `/tmp/intloom-v2-consumer-2919f13e`，npm 报告 163 packages / 7s；9/9 根无作者 symlink、96/96 文件匹配归档、45/45 共享资源相同，27/27 无模型入口检查通过。它证明安装准备和边界可用，不是 27 个专业任务，也不是每组的冷启动时间。

第二层是 A 代表包的陌生上下文模型消费者：每组使用独立目录、全新 Codex 会话，只提供已安装包、公开 README/分发说明/help 和输入。安装预先由脚本完成，因此是 **prepared-install 新消费者调用**，不是完整冷安装学习实验；也不是人类新用户研究。Skill 真实放在项目 `.agents/skills` 并被显式调用，消费者读取 SKILL.md 并运行脚本，不能写成无提示自动选择。

| 观察 | Original | Skill | Loom |
|---|---:|---:|---:|
| workspace-write 外层：marker | 失败 | 失败 | 失败 |
| workspace-write 外层：内部完成模型会话 | 0 | 0 | 0 |
| 完整宿主配对：安装 ms | 230 | 218，另解压 6 | 2,526 |
| 完整宿主配对：消费者模型用时 s | 61.262 | 99.579 | 70.820 |
| 完整宿主配对：工具事件数 | 14 | 18 | 10 |
| 完整宿主配对：包内真实 smoke / marker | 1 / 通过 | 1 / 通过 | 1 / 通过 |
| 完整宿主配对：修复次数 / 读取实现排障 | 0 / 无 | 0 / 无 | 0 / 无 |

workspace-write 下 Original/Skill 的嵌套 Codex app-server 初始化报 Operation not permitted，合计 4 次包内启动尝试无 completed turn；Loom 两次提交均因 loopback listen EPERM 失败，没有 Run ID，也未启动包内 Codex。三组保持失败记录。经授权，第二轮仅改变外层 sandbox 为 danger-full-access，在全新目录重测；包、包内权限与专业 Harness 不变，三组首次调用成功。这里不能推荐所有用户默认放开权限；可支持的判断只是：这个嵌套执行拓扑依赖宿主允许相应进程/监听。

Original/Skill 同步执行脚本；Loom 提交后查询 result，具有统一 Run ID 与后续查询契约。此次 Loom 成功命令**没有任何 --env**，无 HOME 修复。三者都无需理解内部 Harness，但 Loom 需要掌握提交/查询与 dataDir；Skill 有显式能力发现入口。单样本时间和工具次数不能得出普遍体验赢家。

Loom 初轮安装 75.180s、配对轮 2.526s，差距提示缓存/网络混杂，不能作为固定部署惩罚；也不能忽略相对较多依赖。两轮共 6 个完成的外层消费者会话、3 个完成的内部 smoke，会话数不等于底层模型 request。smoke 只写 marker，新增正式专业任务样本为 0。第二消费者 Kernel data 已核验停止，未影响正式 suite。

对“完全不了解内部实现的消费者要付出多少成本”的目前答案：已准备好依赖的全新模型消费者，三种形式均能在公开文档引导下首次调用成功，观测模型用时约 61–100 秒；未知者从收到归档到完成冷安装、环境准备、完整专业验收的总成本仍未验证。

## 11. Reusability & Extensibility

九个新任务复用样本均已完成，且各自原功能与新增功能的外部检查全部通过。以下取自 `2026-12-10T18:34:26.204Z` 聚合快照，只报告已完成的 reuse，不预测剩余正式样本。每个 Case/组只有一次复用，运行均请求 `gpt-6.2-astra/xhigh`，runtime exit 为 0；这不是三次重复测量的可靠性估计。[完整数据表](comparison-tables.zh.md) · [冻结复用合同](../evaluation/reuse-specifications.json)

三项任务分别为：A 在库存分析项目新增 CSV 输入模式，同时保留 JSON 输入与查询合同；B 在发布准备项目新增按依赖和优先级排序的 `ready` 队列；C 把容量规划用于 Field Notes 编辑计划，新增整周复制、跨 ISO 年、保留目标已有任务和刷新持久化。每次从新空项目开始，调用与该组正式任务相同的已构建能力包；没有为 reuse 修改内部 Harness、固定角色提示、adapter 或重新打包。**确实编写并传入了共同的 case-specific `taskText`**，实际模型提示因此包含新要求；这不是零提示、零人力迁移。它验证邻近领域和新增需求的能力包复用，不是直接复用原正式产品，也不证明跨领域迁移或既有用户数据迁移。

| Case / 组 | 包版本 | 原检查 | 新增检查 | 执行秒 | started/completed sessions | 可见工具调用 |
|---|---|---:|---:|---:|---:|---:|
| A / Original | 1.0.0 | 23/23 | 6/6 | 488.1 | 3/3 | 61 |
| A / Skill | 1.0.0 | 23/23 | 6/6 | 528.5 | 3/3 | 65 |
| A / Loom | 1.0.0 | 23/23 | 6/6 | 497.7 | 3/3 | 68 |
| B / Original | 1.0.0 | 24/24 | 4/4 | 1,180.6 | 4/4 | 122 |
| B / Skill | 1.0.0 | 24/24 | 4/4 | 1,147.8 | 4/4 | 131 |
| B / Loom | 1.0.0 | 24/24 | 4/4 | 1,352.9 | 4/4 | 135 |
| C / Original | 1.0.2 | 19/19 | 4/4 | 1,549.7 | 7/7 | 141 |
| C / Skill | 1.0.2 | 19/19 | 4/4 | 2,154.7 | 7/7 | 154 |
| C / Loom | 1.0.2 | 19/19 | 4/4 | 1,526.5 | 7/7 | 154 |

以上共 42 个完成 sessions，工具数为完整可见事件，不等于底层 API 请求数。每格检查数量不是独立实验样本数。B reuse 没有再次注入中断，不能用其成功补充真实恢复次数。C 正式与 reuse 均为同一 1.0.2 包、Opera、browser-opera-v2 cohort；冻结复用文案仍含修订前“1.0.0 archive”旧句，三组收到相同文本。实际版本由安装记录、started 的 distribution 和归档/资源 hash 证明，不能声称复用了初始 C 1.0.0，也没有为 reuse 再修改 1.0.2。

| Case / 组 | input tokens | 其中 cached input | output tokens |
|---|---:|---:|---:|
| A / Original | 1,062,971 | 979,712 | 24,324 |
| A / Skill | 1,337,289 | 1,284,480 | 23,652 |
| A / Loom | 1,154,941 | 1,104,384 | 24,096 |
| B / Original | 2,989,464 | 2,859,008 | 44,146 |
| B / Skill | 2,891,792 | 2,778,752 | 41,786 |
| B / Loom | 4,016,332 | 3,882,880 | 49,416 |
| C / Original | 2,933,118 | 2,706,688 | 61,764 |
| C / Skill | 3,495,136 | 3,264,000 | 75,685 |
| C / Loom | 3,681,037 | 3,453,184 | 59,946 |

这些字段在九次 reuse 中均有完整会话覆盖；cached 已包含在 input 中，不能相加。时间与 token 是本次新产品生成的实测成本，不是重新封装成本，也不含未独立测量的需求编写、人力、学习和长期维护。精确后台模型版本、底层请求数和金额费用仍未知；一次样本不能支持稳定速度或经济优势。

B 三组 `agentReportedSuccess=false` 的原因是**内部 Agent 的归档来源核验范围不足**，并非 28 项功能验收失败。Original 与 Skill 的 hardening Agent 明确说当前工作区没有原能力归档及 consumer 入口，因此不能自行验证包调用和归档完整性；Loom Agent 已看到名称/版本及四阶段记录，但没有原归档 provenance，故保留 capability-compatibility 未确认。归档安装、实际入口调用和完整性证据由外部 orchestrator 持有并验证；三组内部测试 exit 0、外部原 24 项加新增 4 项全部通过。原自报 false 保留，不倒改为 Agent 已核验，也不把外部证据存在说成它当时已经可见。[Original](../results/reuse-B-original-01/trial.json) · [Skill](../results/reuse-B-skill-01/trial.json) · [Loom](../results/reuse-B-loom-01/trial.json)

C reuse 没有独立主观盲评，不能把正式任务的 blind 分数移植过来。内部最终状态为：Original accepted=true，professional=4.67、visual=4.75、usability=null；Skill 与 Loom 均 accepted=false、professional=null、visual=4.75、usability=null。后两组明确缺少父浏览器的编辑、筛选、下载等完整交互证据，并报告少量 UI 问题；null 表示未给评分，不是 0 分。外部后来完成的 19+4 项验收与内部当时的证据范围不同，外验通过不能静默替换内部记录，内部拒绝也不能自动当成功能失败或虚假完成。内部评分来自被测 Harness，不是独立成果质量对照。

复用之外，其他扩展和消费证据应单列：

| 项目 | 已完成事实 | 仍有限制 |
|---|---|---|
| 第二消费者 | A 三组各一个全新模型消费者，在 prepared-install、完整宿主条件下按公开说明首次 marker 成功，外层耗时 Original 61.262s / Skill 99.579s / Loom 70.820s；无包修改、无内部实现阅读要求。受限宿主三组失败保留。 | 不等于自主冷安装或新专业任务；宿主配对不是删除首次失败。Skill 为显式 `$` 调用，自动发现未测。 |
| A 1.0.1 内部规则与升级 | integrator 增加 API 示例/null 文档规则；同身份从 1.0.0 升级，32 个安装文件匹配归档，无作者 symlink。entry/help 保持，Loom schema 的 5 输入/3 输出样例及默认值检查通过。 | 该版本只跑 marker，没有调用 integrator，规则效果未由它验证。Original/Skill 的入口保持不是同等 typed schema 测试。 |
| 模型配置替换 | 1 次可用性 probe 加 3 组包内 smoke，实际观测 `gpt-6.2-sol/xhigh`，4 个 sessions/turns 完成。 | 是输入配置替换，不是专业质量、provider 移植或长期维护测试；与正式和 reuse 分账。 |
| A 1.1.0 角色、工具与验收扩展 | 三组各实际执行 2 Workers、Integrator、新 Reviewer；改用 Bun 自测并增加 6 项 Node 检查，12 个 astra/xhigh sessions 完成。 | 三组 Bun/新增检查/外验 23 项通过，但新增 Reviewer gate 均拒绝交付、exit 1。入口/schema 形状稳定不等于行为兼容。 |
| 有限外部 Executor | 未改 A Code 在无 Kernel 的独立 Node 宿主完成公开定义/schema 读取、9 项确定性检查及 1 个真实 marker；69 行 host 适配当前实际访问的 Context 子集。 | 不是完整 CodeContext；Workflow、Agent、恢复、授权/环境策略等价性、任意包及专业任务未验证，没有三组性能对照。 |
| 跨能力组合 | 没有完成本轮真实组合实验。 | native child Run 未实现；外部脚本/client 的潜在组合不能冒充已测。 |

1.1.0 的关键反证是：新增 Reviewer 按合同未明示的 SUM 中间溢出/数值精度解释阻断了三组交付，属于新增门槛解释分歧或可能假阴性，不能称为已确认的明示合同缺陷。它证明三组均能承载角色和工具演进，也说明不能由增加评审、保持 schema 或既有外验通过推出“升级行为兼容”“全面回归成功”或质量提升。该 gate 来自共同 Custom Harness/模型评审，不是 Kernel 在做数值专业判断。[1.1.0 完整记录](../evolution/v1.1.0/report.md) · [有限 Executor](../external-executor/report.md)

成本边界同样保留：1.0.1 每包 3 个源文件 +7/-3 行，共同升级安装 224ms；1.1.0 每包 4 个源文件 +62/-4 行，wrapper 修改 0，新 Reviewer 各耗约 71–87 秒，三包共同安装 143,090ms。共同专业代码只编写一份，不能把复制数算开发投入；安装受缓存/网络影响，也不能当固有升级成本。上述扩展均在独立 evolution/consumer 中完成，没有改变正式或 reuse 冻结包。所有消费者仍在同一机器和订阅环境；跨平台、数据迁移、回滚、多版本长期维护及净人力收益未获验证。

## 12. Value Attribution

| 贡献方 | 本轮实际提供 | 不应归给它的价值 |
|---|---|---|
| 专业知识与方法 | 并行任务划分、接口、测试策略、进度交接、评估 rubric、质量标准 | npm 包格式、Kernel recovery、模型本身智力 |
| Model | 编码、理解、合并修复、计划和评价中的推理；具体成果须由正式验收确认 | 包身份、持久记录、确定性 schema、脚本强制门禁 |
| Agent Host / Codex | 真实模型执行、工具调用、session、新上下文、权限与用量事件 | Loom 原生子 Agent 管理；宿主 EPERM 不能归为专业方法失败 |
| Custom Harness | 角色调度、并发、Git 协调、checkpoint、反馈回路、浏览器集成、业务校验、内部日志 | 它随 Loom 分发后仍然不是 Kernel 原生多 Agent/视觉/专业验收 |
| Skill | 可被宿主显式发现的能力说明与资源组织，携带完整 executable Harness | 不能说只能提示；也未证明自动发现或宿主最佳实践带来增益 |
| Loom Specification / SDK | 单 public entry、身份/version、resources/dependencies、schema 引用和共享 author contracts | 不自动生成专业知识；规范可执行部分使完整外部 Executor 仍有实现负担 |
| Compiler | 类型/依赖/公共声明/定义/资源检查，分发结构和消费元数据 | inspection 不是专业任务验收；编译成功不证明可在所有环境安装运行 |
| Kernel | Run/EXE/history/Outcome、schema 边界、受管过程、提问、存储、确认交付、平面阶段提交与继续 | 不读懂任意 feature list/Agent session/视觉质量；未提交副作用不是 exactly-once |
| 自定义业务代码 | 具体输入和交接验证、验收判定、任务策略、输出语义 | 其效果不能因包格式不同自动归给 Specification 或 Runtime |

B 的原生阶段 skip 是有明确交接点的 Kernel 贡献：`--phase` 关闭共享循环 skip，已提交步骤由 Kernel 决定略过；专业状态恢复仍靠 Harness 与新 Agent 读文件。A/C 则主要是完整 Custom Harness 的工程包装，Kernel 增加外层生命周期与边界，未替代内部编排。

最终归因须遵循：若成果差异发生于模型产物、专业 prompt 或内部测试，应先检验这些机制与随机性；若差异对应 schema 拒绝、process 管理、原生 step 记录，可给出运行时直接证据；若只是技术状态命名或安装操作数量变化，应作为接口/工程结果，不当作专业质量变化。若无足够执行差异证据，应明确写“没有证明增量优势”，而不是借工程可封装性补足执行价值。

## 13. Core Product Value Assessment（初步，待执行结果整合）

以下严格使用用户指定的五级判断。`Not Differentiated` 不等于无用，而是未证明增量优势；`Unvalidated` 不等于能力不存在。没有足够事实时不使用 Contradicted。置信度仅针对这一受限判断，不是全产品评分。

| 核心价值 | 初步判断 | 支持证据 | 反面/不足证据 | 相对 Skill / Original 的差异 | 置信度 |
|---|---|---|---|---|---|
| 1 Capability Representation | Partially Validated | 九包完整资源分发，Code 可携复杂 Harness，B 原生阶段接口，真实包调用成功 | 正式三案例机制与成果尚待本稿整合；没有原生并行/nested DSL | Skill/Original 同样携带完整专业代码；Loom 强在通用外层边界，不是专业机制独占 | 中 |
| 2 Capability Independence | Partially Validated | 消费树不依赖作者 symlink/绝对源码；归档可独立安装；E6当前A Code在无Kernel宿主通过真实smoke | 仍依赖SDK/Node/外部Harness及宿主适配；完整Context、治理、Workflow/Agent/recovery未覆盖 | 三组都有包级源码独立性；Loom增加有限外部Code执行证据，不能宣称完整runtime independence | 高（包级），中（限定Code接口），低（完整运行时） |
| 3 Capability Ownership | Not Differentiated | 作者控制代码、规则、版本；三组均完成内部更新 | 未测法律权属、授权、审计链或治理控制权转移；代码可编辑并非独占能力 | Original/Skill 同样可自主修改和交付，没有被测增量 | 高（未证差异） |
| 4 Delivery Contract | Validated（限定机器契约） | package identity、schema、resources、依赖检查、Run Outcome 均有测试/消费证据；E6外部host复用公开reader/schema | summary schema接受专业失败值；1.1.0 schema未变但新增gate阻断交付；完整跨Executor互操作仍未验证 | Loom提供统一强制边界；Original/Skill本例边界较薄，但可自加schema | 高 |
| 5 Outcome Assurance | Partially Validated | 边界校验、确认交付、可读技术结果；可携专业验收代码 | completed 不代表专业达标；1.1.0三组外验23/23但Reviewer以合同未明示精度要求拒绝，可能假阴性；正式差异待整合 | 专业测试/评价来自同 Harness；尚未证明 Loom 额外保障专业质量 | 中（机制），低（效果） |
| 6 Execution Governance | Validated（限定通用治理） | 原生 Run/EXE/history/process/step.commit，真实 SIGKILL probe 同 Run 继续 | Code 内部 sessions 不自动可见；业务恢复不自动；未提交副作用重试 | Original/Skill 可用脚本/Host实现，本例 Loom 原生统一记录和阶段继续有直接证据 | 高（已测范围） |
| 7 Execution Flexibility | Partially Validated | Code/resources保留专业实现方式，A/C 无需 Workflow，模型输入可切换 | native Workflow 结构受限，public adapter 注入受限，Code import 需 Context | 不比自由脚本更任意；有治理约束，尚未证明灵活性净优势 | 中 |
| 8 Capability Distribution | Validated（本地归档） | 九包真实 pack/install、第二消费者完整读取、新版本升级 | 无公开 registry 发布、签名/供应链或跨机器检验 | 三组都可分发；Loom多标准元数据/产物检查，也多依赖/构建 | 高（本地），低（扩展） |
| 9 Capability Consumption | Partially Validated | 新消费者按公开说明首次成功，Loom无需HOME补丁 | prepared-install、marker、每组1样本；受限宿主三组均失败 | Loom有统一 run/result，Skill有显式发现入口，Original入口最薄；未证明综合UX优势 | 中 |
| 10 Capability Reusability | Unvalidated（新任务） | 已完成第二消费者与固定schema的版本更新 | 真正新任务复用仍待整合；不能用同一marker代替 | 暂无三组专业复用成本或质量的可比结论 | 高（证据缺口） |
| 11 Capability Composability | Unvalidated | 包有可调用入口，可作为未来组合基础 | 无跨能力真实实验，native cross-Loom未实现 | Original/Skill脚本也可潜在组合；没有本轮增量证据 | 高（证据缺口） |
| 12 Capability Extensibility | Partially Validated | 三组内部prompt更新、同身份升级、模型切换；1.1.0三组实际跑4角色+Bun+新增验收 | 新gate三组阻断交付，行为兼容未证；无复杂provider/Executor扩展对照 | 三组都能承载该扩展但本次最终门槛均失败；Loom稳定publicschema有直接检查，开发收益未知 | 中 |
| 13 Capability Assetization | Partially Validated | 版本化独立产物、代码/知识/契约统一交付，可重复安装并更新 | 无多年维护、生态交易、跨组织治理、真实复用收益证据 | Skill/Original也能成为版本化资产；Loom标准边界有价值，商业差异未证 | 中低 |

最终质量、功能完成率、可靠性、速度、token 与人工干预结论需在实际模型样本和独立评价齐备后更新，不由上表工程评级替代。此表不选总体赢家。

## 14. What Interloom Does Well

1. **允许专业实现自由。** Code entry 加资源命令可以保留完整 Custom Harness；没有为了配合框架而把多 Agent、Git 或视觉评价简化成几步虚假流程。A/C 用 Code，B 在天然阶段处用 Workflow，符合简单入口与可选编排。
2. **明确公共能力边界。** manifest、身份、schema、资源、依赖和公开声明有共同契约，Compiler 在交付前发现一类接线/类型错误，Kernel 在执行时守住 JSON/schema 边界。它们与专业质量是不同责任。
3. **通用运行事实确实存在。** Run/EXE/history/Outcome、受管 command 和持久阶段记录有源码、测试和真实进程探针；不是仅在图上画出来的未来能力。
4. **局部原生恢复可以与专业状态共存。** B 无需把 feature list 等业务内容塞进 Kernel；原生阶段继续负责位置，Harness/Agent 负责项目语义。这是合理的责任划分。
5. **交付能离开作者源码树。** 归档、安装及完整宿主下陌生上下文消费者已有真实证据。可编辑、可版本化并保持入口的升级路径也已实测。

这些是当前存在的工程价值，不自动构成相对成熟 Skill/Host 或自由脚本的总成本、执行质量优势。

## 15. What Interloom Does Poorly / Current Gaps

- **外部 Harness 的细粒度治理不自动进入 Kernel。** 内部 Agent、token、专业检查和反馈仍需自定义日志，用户需同时理解 Kernel 记录与业务日志。包能容纳机制与 runtime 能直接观测机制存在距离。
- **成果语义仍容易被消费方误读。** 本例 public output schema 允许 accepted/passed=false；技术 completed 与专业通过必须清楚分层。这个边界本身合理，但不能把 schema/运行成功宣传为质量保障已解决。
- **本轮增加了包装负担，尚未体现删减收益。** 183 行 Loom wrappers 对比两组各36行，额外配置、check/build和依赖真实存在；共享专业实现并未减少。需要更多真实复用抵偿，不能先宣称维护更省。
- **外部 Host 的兼容条件没有被统一表达。** workspace-write 下出现实际嵌套进程与监听失败；同机完整宿主可以成功，说明应定位执行拓扑能力，而不是盲目要求 HOME 或扩大权限。C 的浏览器路径和已有浏览器前提也影响迁移。
- **原生执行表达和扩展面有限。** flat Workflow缺乏nested/parallel/backward，Code/Agent不能同Run继续，公开AgentAdapter扩展不足。通过资源Harness可绕开表达限制，但丢失原生细粒度语义；这应被看作权衡，不宣称体系完全不可表达。
- **规范独立性只有限定互操作证据。** E6证明当前A Code可经69行partial host、公开SDK reader/schema在无Kernel宿主完成一次marker；schema/functions/transforms仍是可执行模块，完整Context及无Kernel完整Executor未测。Cross-Loom/remote/Desktop/publish属于未实现或未验证，不应当作已有产品优势。
- **已观察到开发工具摩擦。** 依赖设置、TS2589和build替换失败后不保留旧dist都有明确范围；没有证据将其放大为普遍无法开发，也没有测得修复耗时。
- **差异化仍需要执行与复用数据。** 分享、代码控制权、内部更新、模型切换三组都能完成；Skill 并未因是 Skill 而丧失确定性执行或复杂代码能力。本稿没有证据支持“只有 Loom 才能资产化专业能力”。

## 16. Strategic Recommendations

建议只讨论可由本轮证据支撑的投入顺序，不把未来实现写成现在的事实。没有建议要求立即修改冻结框架或重跑掩盖基线。

### P0-1：给出诚实的 Host 兼容诊断与最小消费路径

- **对应事实：**E3 三组在 workspace-write 受阻、完整宿主首次成功；Loom 的错误发生于 listen，Original/Skill 发生于嵌套 Codex 初始化；无 HOME 参数也成功。C 另需已有浏览器。
- **解决问题/投入价值：**在文档和可选轻量 preflight 中说明所需 Node/Codex/browser、可写目录和本地进程/监听能力，返回具体阻碍，缩短无效重试；区分调用方权限限制和包失败。
- **不投入影响：**用户可能把宿主 EPERM 当成专业能力无效，或靠试错设置无关环境变量。不能因此假定每个用户都需 danger-full-access。
- **更简单替代：**先补一页已实测的环境矩阵及两个公开命令示例，保留原始错误；不必先造通用安装器。
- **类别：**产品价值强化；已观察的兼容性诊断/说明缺口，不是将 HOME 省略错误定性。

### P0-2：在用户界面和能力合同中持续区分执行结束、交付与专业验收

- **对应事实：**schema 可接受专业失败值；Kernel completed只表示技术成功；C内部评价循环和外部专业验收不同。追加A v1.1.0中三组均通过外部23项，却被新增Reviewer以合同未明示的SUM数值要求拒绝，构成可能假阴性反证。
- **解决问题/投入价值：**先以最小示例及结果展示规范明确三层状态，鼓励包返回可读验收证据与未通过原因；保留业务标准由作者负责。对新增Reviewer门槛先明确合同条款与判定依据，保留分歧状态，避免将未约定标准强制升级为交付失败。防止用户和评估误将技术状态或更多评审角色当质量承诺。
- **不投入影响：**统一状态的可用性收益可能被虚假完成感抵消，营销与用户预期失配。
- **更简单替代：**完善当前 outcome/summary 的说明与示例，不必新增统一专业评分系统或改变公共schema。
- **类别：**产品价值强化；若具体CLI展示证实误标再按缺陷修复，本轮没有证明该具体UI缺陷。

### P0-3：固定“完整 Harness 可移植 + 原生阶段治理”的最小作者范式

- **对应事实：**E2 的资源进程路径可携完整代码，B单phase禁用custom skip才真正体现Kernel commit；A/C无需额外Workflow；Skill也能携完整代码。
- **解决问题/投入价值：**整理一个短小可消费示例，写清非零exit、输出上限、前台子进程、checkpoint与step.commit责任，减少重复试错，同时保持作者实现自由。
- **不投入影响：**作者可能重写已经成熟的Harness，或错误宣称嵌入的协调/验收已由Kernel接管。
- **更简单替代：**先以文档/模板抽取当前过程，不先增加多Agent DSL、原生视觉系统或业务状态框架。
- **类别：**产品价值强化。

### P1-1：以真实外部 Harness 为输入验证最小观测扩展点

- **对应事实：**Kernel只看外层Code/command，内部role/session/token来自Harness；driver只是实验控制器，不应变成每包必写负担。
- **解决问题/投入价值：**先验证可选的结构化业务事件/子活动关联能否减少双日志排查，同时保留原始Host usage与未知值，避免把所有业务步骤强行升级成EXE。
- **不投入影响：**复杂能力仍能执行，但治理深度、故障定位和跨包观测一致性有限。
- **更简单替代：**约定一份带runId关联的JSONL附件或receipt，测得有效后再决定公共API；不先增加广泛插件系统。
- **类别：**产品价值强化；API具体形态尚未设计或实现。

### P1-2：扩大恢复边界的验证，围绕真实故障决定是否改API

- **对应事实：**已提交step可略过，未提交外部副作用不回滚；Code/Agent无同Runresume；B共享专业进度仍不可省。
- **解决问题/投入价值：**在独立后续实验验证step完成前/后、command leader结束和副作用部分写入等实际场景，明确作者幂等责任，衡量现有flat Workflow是否足够。
- **不投入影响：**用户可能把durable step误认成任意副作用exactly-once；复杂业务恢复成本会被低估。
- **更简单替代：**先给出边界说明和一两个故障注入示例，保留应用checkpoint，不为极低概率场景提前造通用事务引擎。
- **类别：**产品价值强化；不是已发现数据损坏漏洞的声明。

### P1-3：按实测负担改进作者诊断与构建替换行为

- **对应事实：**依赖/Node types配置、宽泛schema导致TS2589有开发失败记录；build替换开始后失败不保证旧dist。E2 未测得开发时间。
- **解决问题/投入价值：**先提高上述常见接线/类型错误的指向性；单独评估构建写失败时保留最后可用产物的成本与收益，不能把现在的构建描述成原子发布。
- **不投入影响：**作者继续花时间区分包类型、工具链和专业代码问题；罕见写失败可能需要重build。
- **更简单替代：**具体业务schema模板、诊断文档；对产物保护可先在调用层使用独立output路径，不必立即重构Compiler。
- **类别：**诊断为产品价值强化；构建保护为已知行为改进/缺陷候选，需先明确期望合同后实施，不能将未承诺原子性直接记违约。

### P2-1：以两个真实消费者需求验证跨能力组合和外部 Executor

- **对应事实：**native cross-Loom未实现；E6单Code有限适配通过，但完整Context/Workflow/Agent/recovery及治理等价性未测。单entry/schema/resource与公开reader确有局部互操作基础，仍不足以证明任意Executor兼容。
- **解决问题/投入价值：**选择两项自然关联的能力，先测试外部client组合和失败传递；若实际需求证明必要，再定义childRun、取消/恢复、输出边界和最小执行语义。
- **不投入影响：**产品可以声称单能力分发/运行及本次有限Code适配，组合和完整runtime independence继续未证；这并不否定现有单能力价值。
- **更简单替代：**外部脚本/CLI组合；只读manifest和schema消费，先不承诺任意executor兼容。
- **类别：**未来探索。

### P2-2：用长期与跨环境样本检验“能力资产”经济假设

- **对应事实：**一次1.0.1升级及模型配置smoke成功，三组均可做；人工开发成本、长期迁移、跨平台、真实冷安装和新用户学习均未测。
- **解决问题/投入价值：**在真实维护周期记录新增任务、专业规则变化、依赖升级、安装失败和迁移用时；引入多次执行及另一平台，才判断共享治理是否抵偿包装负担。
- **不投入影响：**资产化仍停留在版本化交付的局部事实，无法支持净维护收益或规模效应的产品主张。
- **更简单替代：**先在一个实际能力上记录两次需求变化和另一机器安装，不先建设市场、权限商业平台或复杂版本治理系统。
- **类别：**未来探索。

## 17. Limitations & Unresolved Questions

1. **正式结果尚未合并。**本稿没有读取正式产品、评分或当前reuse结果；完成率、质量、token均值、波动、真实B中断效果和最终赢家不得由本稿推导。主报告整合时须把pending改为真实结果或具体未完成原因。
2. **受控封装不是最佳实践比较。**共享Harness降低知识/执行策略差异，也可能低估成熟Codex Host和原生Kernel的能力；把未用资源一并打包是控制选择，非最佳优化。
3. **原始方法为重建与缩放。**A没有复刻16Agent编译器，改为有协调integrator的局部工程；B是受控阶段的软件任务；C是有界反馈产品。原作者结果不可当作本轮结果。E1完整区分文章、公开代码、重建与调整。
4. **小样本。**第二消费者每模式每组仅1次；升级每组仅1次marker调用。不能统计推断普遍UX、可靠性、速度、费用或专业质量。
5. **消费只验证transport。**安装是准备脚本完成的，新模型消费者没有从零安装完整环境；marker不等于query engine完成。Skill显式加载不等于自动推荐；同机新会话不是跨组织人类新手。
6. **环境混杂。**macOS arm64、Node26、已有Codex登录、包缓存、网络、浏览器路径都会影响消费；workspace-write与完整宿主配对要保留两轮，不能删失败，也不能把成功推广为任意权限环境可用。
7. **模型观察有限。**upgrade确实观测sol/xhigh，专业基线另由主报告验证；确切后台snapshot不可得，底层model request、费用不可得。completedturn/session/toolitem分别计数，缓存input不可重复相加，missingusage不是0。
8. **确定性与真实模型要分开。**203测试、27边界检查、真实SIGKILL确定性探针都是工程证据，不能充当正式模型样本；consumer/evolution真实marker也不能进入专业成果通过率分母。
9. **包独立不等于沙箱独立。**无作者symlink与字节核验支持分发独立性，但不证明OS访问隔离、完美dependency供应链、任何Host可执行或完全摆脱Kernel。
10. **版本演进范围很窄。**prompt精化已打包，但integrator未在升级probe运行；无法知道专业效果。外部接口保持只验证本次变更，未测数据迁移、回滚、长期兼容。
11. **未测试项目。**跨能力组合、外部完整Executor、remote服务、多Node/跨平台、registry公开发布、多年维护、无提示Skill发现、普通用户冷安装、强制业务验收API均未获本轮证据。
12. **经济指标不可替代。**LOC、归档bytes、依赖条目、成功自动构建时长可复核；未分离的人力/Agent开发、学习、调试、长期维护不能虚构；安装图依赖数不能推导实际加载/内存。

下一轮优先问题应由最终正式结果决定：先找出专业失败与通用运行失败的真实分界，再验证稳定公共入口是否降低第二/第三次任务消费与维护成本；其次检验可选观测关联能否减少排障；只有实际组合需求出现后，再投入跨能力与外部Executor设计。本稿不预设其中任何探索会使Loom胜出。

## 统计复核与 C 共同测量问题增补

本稿写成后，协调者确认 C 的共同内部浏览器检查存在 MIME/异步保存测量缺口，外部验收正在进行对所有组统一的证据化修正。冻结 Harness 和原始失败须保留；内部浏览器可用性标志/截图不能自动视为完整功能证据。具体失败影响、修订前后判定和盲评是否受旧测量锚定，要由最终评价记录统一说明，不能将共同测试缺陷归为某个包装组或 Kernel 的业务能力失败，也不能仅修改有利样本。

统计复核发现并已在聚合层修正：缺失 token 字段不能补 0；失败 metadata 不等于 completed session；中断使用量以已观察下界与完整样本均值分列；缺失外部验收不等于专业失败；未记录干预账本时不将初始化的 0 宣称为独立测量的人力成本。原始 trial 指标保留在衍生输出 source_record_metrics，原 trial.json 不修改。详见 [reporting-caveats.md](../audit/reporting-caveats.md)。

后续修订记录补充：协调者已依据用户要求中止初始 C Original/Skill 的两个环境崩溃尝试，保留 aborted_environment_revision 事件；准备单独 C v1.0.1 / browser-host-v1 cohort。原 A/B 与初始冻结包事实不变，但最终比较须明确“初始 A/B 18 + 新 C 9”的计划构成及各自版本/hash，并单列旧 C 中止的时间/用量/失败。此处不预判新版 C 结果。证据见 [宿主修订记录](../execution/amendments/browser-host-2026-12-11/intervention.json) 与 [统计 caveats](../audit/reporting-caveats.md)。

## 已完成补充：A v1.1.0 完整角色、工具与验收演进

[完整演进报告](../evolution/v1.1.0/report.md)新增三组各一个完整专业样本，独立于formal/reuse；12个真实完成sessions/turns均核验astra/xhigh。三组实际执行2并行Workers、integrator和新增final Reviewer，改用Bun跑生成回归并增加6项Node API/CLI/文档检查。所有Bun测试、Node6/6、外部A23/23通过，但三组最终Reviewer均因SUM中间overflow的数值精度解释拒绝交付，全部exit1。确定性probe复现顺序相关溢出，冻结合同未明示精确/补偿求和或中间overflow抵消，故归为“新增门槛解释分歧/可能假阴性”，不是确认的明示合同bug。

该事实补足了新增角色、更换工具、新验收和内部协作变化的真实执行证据，同时提供成果保障反证：**输入/输出schema及入口形状不变不等于行为兼容；新增gate实际阻断交付，不能声称升级未破坏既有能力或全面回归通过。**专业扩展机制三组均可承载，新增门槛净收益未证。该问题来自共同Custom Harness/模型评审，不能归为Kernel的数值专业判断或Loom独有缺陷。

每组修改4个源文件，+62/-4物理行；共享专业执行代码净增54行，wrapper修改0。构建/打包/安装均有真实计时；156包共同安装143,090ms，人工/Agent编写与调试时间未知。三组运行532.552/543.711/510.151秒，新增Reviewer76.883/71.063/87.296秒，完整节点时间表及12会话usage见演进报告。稳定契约与消费路径的结构价值成立，质量提升、长期维护收益和行为兼容仍不可推导。三个真实项目Git均保留并导出/verify各history.bundle。

正式27、reuse9、盲评及C修订cohort仍由主报告整合，本段不替换其pending状态。

## 已完成补充：有限外部 Code Executor

E6仅使用冻结A Loom 1.0.0与公开SDK归档、公开文档，在新独立consumer中安装4个包（无Kernel）。能力和SDK共92个安装文件与归档相同，无作者symlink/绝对源码引用。69行partial host通过公开readDefinition/readSchema读取定义，校验输入/输出，并适配当前Code实际访问的mode/signal/tempDir/fs.write/process.run。9项确定性检查通过后，唯一一次真实astra/xhigh smoke以17.042秒exit0，独立marker检查通过；精确匹配session确认nested Codex仍为workspace-write/never。计1完成session、1turn、2toolitems，底层模型请求和费用未知，不进入formal/reuse分母。

这是有限外部执行正面证据。它不是完整CodeContext：Kernel身份、运行记录、完整工具、Store/History、交付、Workflow/Agent及恢复均未实现，未支持成员显式报错；host继承环境策略也不等同Kernel默认策略。公开reader/schema减少重复定义解析，但Node/SDK依赖与宿主治理责任仍在。不能从一次marker推导专业成果、完整Runtime Independence或三组经济优势。当前价值2仍为Partially Validated，仅提高限定Code接口的证据强度；P2探索应从这条实测边界继续，而非从“完全无外部执行证据”出发。

## 合并前核对清单（不进入最终 18 节正文）

- 将正式样本、独立验收与真实恢复事实回填第3/7/12/13/17节；不得将源码机制、probe或marker改写为完整专业成功。
- 回填新任务reuse结果及失败记录，再重评Capability Reusability；尚未跑完则保留具体缺口。
- 第9节人力/维护时间继续为null；第10节prepared-install与冷安装分开；第11节专业规则效果继续未验证，除非有新完整任务证据。
- HOME不是已证明的本机必要项；workspace-write宿主限制不是专业方法质量失败；不要建议所有用户无条件放大权限。
- Not Differentiated与Unvalidated含义不同；统一外层契约的实际价值可以成立，同时专业质量优势、净经济收益和生态独特性仍然未证。
