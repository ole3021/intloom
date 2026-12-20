# A v1.1.0 完整专业演进验证

2026-12-11（Asia/Shanghai）。三组各执行一个完整 A 专业任务，三组都完成 parser、runtime、integrator、final-reviewer 四个真实角色，合计 12 个完成 Codex sessions / 12 个完成 turns。三组 Bun 回归、新增 Node 验收 6/6 和独立外部 A 验收 23/23 均通过；但三个最终 Reviewer 都因相同类型的数值边界拒绝交付，三组运行均 exit 1。**扩展机制实际执行成立，新增门槛的净成果保障收益没有成立。**

这些是单独的 real_model_evolution 样本，不计入正式 27、reuse 9 或盲评样本。没有在失败后重跑、修改产物、放宽门槛或隐藏结果。

## 扩展了什么，保持了什么

三包从独立 1.0.1 源副本升级为 1.1.0，保持 package identity、公开输入字段、成功输出 schema、Node API/CLI 和冻结 StreamQL 任务合同。公共入口编译/脚本字节 hash 与 1.0.1 相同。成功交付条件变得更严格，不能将“schema 稳定”写成所有行为语义完全未变。

| 演进要求 | 实际修改 | 实际执行证据 | 价值边界 |
|---|---|---|---|
| 增加角色 | 独立 final-reviewer，位于 integrator 后 | 三组均有独立真实 session，读取产物并写结构化评审 | 内部角色，不是外部盲评，也不自动成为 Kernel 原生 Agent |
| 更换工具 | generated regression 从 node --test 改为 bun test | 三组 orchestration 记录实际 Bun 命令与 exit 0 | Node 仍为产品与能力入口 runtime；Bun 已预装，未测新机安装成本 |
| 增加验收条件 | 新增 47 行 Node API/CLI/文档检测资源 | 三组 6/6；其中 README 是文本模式检查，非完整文档质量证明 | 资源属于专业自定义代码；外部 A 23 项仍独立执行 |
| 修改内部协作 | integrator → Bun测试 → Node验收 → Reviewer → 才能成功交付 | 三组因 Reviewer false 被共同 gate 阻止成功，exit 1 | 证明拒绝路径可执行，不证明拒绝判断正确 |
| 内部规则与版本演进 | 继续执行1.0.1的最小API示例/null文档规则，新增上述角色/工具/门槛 | README相关检查通过；版本1.1.0从新归档安装 | 不能由一次新任务证明长期维护收益或因果质量提升 |
| 外部契约稳定 | wrapper、schema、公开字段保持 | 安装后入口hash相同、字节验证、外部23项兼容 | 验收要求收紧可增加失败，外部调用形状稳定不代表用户体验成本不变 |

每包源变更4文件，+62/-4物理行：package.json +1/-1、main.mjs +9/-2、README +5/-1、新验收模块+47。独立专业实现只有一份，复制到三包；执行代码净增加54物理行，wrapper修改0。不得将三份副本当三次独立专业开发投入。


逐包源文件变化（相对各自1.0.1源副本；不含生成产物或依赖树）：

| 组 | 文件 | 物理行变化 |
|---|---|---:|
| Original | `package.json` | +1 / -1 |
| Original | `harness/main.mjs` | +9 / -2 |
| Original | `README.md` | +5 / -1 |
| Original | `harness/evolution-acceptance.mjs` | +47 / -0 |
| Skill | `package.json` | +1 / -1 |
| Skill | `harness/main.mjs` | +9 / -2 |
| Skill | `README.md` | +5 / -1 |
| Skill | `harness/evolution-acceptance.mjs` | +47 / -0 |
| Loom | `package.json` | +1 / -1 |
| Loom | `resources/harness/main.mjs` | +9 / -2 |
| Loom | `README.md` | +5 / -1 |
| Loom | `resources/harness/evolution-acceptance.mjs` | +47 / -0 |

## 真实分发与准备成本

新consumer使用三份完整归档及匹配框架归档实际npm安装，156个包条目，143,090ms。全部35个安装文件匹配归档，包根无symlink、文件realpath不逃逸包目录，未发现绝对作者checkout路径。Loom开发源为构建链接的是前一独立consumer的安装依赖，发布包及新的runtime consumer没有作者源码链接。

Original/Skill/Loom npm pack分别252/128/143ms；Loom check639ms、build549ms。这是本机一次准备结果，网络/缓存并未控制；不能把143秒解释成新增角色本身的固有安装成本。Bun已在本机，不存在本轮可报告的Bun安装计时。人工/Agent开发用时没有分离测量，长期维护收益未知。准备本身模型调用0；Node/Bun兼容小fixture也只是确定性工具探针。

- Original：17,135 bytes，9 文件，SHA-256 `af0481af473f252e2979a8562e64148c605c8c34334fb3b3fe409846a83e3ffc`；[归档](archives/professional-v2-parallel-agent-engineering-original-1.1.0.tgz)。
- Skill：18,150 bytes，11 文件，SHA-256 `bdb07f47b428e0f975db352f6fe10adc2337079450ddb3c5b056abdc4de736f1`；[归档](archives/professional-v2-parallel-agent-engineering-skill-1.1.0.tgz)。
- Loom：20,318 bytes，15 文件，SHA-256 `b854069ea9660f3def1b6b019d1cbb5fa7b2130baff5b082d3077de98d9c8269`；[归档](archives/professional-v2-parallel-agent-engineering-loom-1.1.0.tgz)。

准备完整记录：[prepared.json](prepared.json)，工具预检：[preflight/results.json](preflight/results.json)。未改框架、正式冻结包、原始正式结果或C修订cohort。

## 实际执行结果与成本

三组串行，每组保留两个并行Workers。模型请求为gpt-6.2-astra/xhigh，并对12个准确匹配session的turn_context独立确认；provider具体snapshot不可见。使用既有Codex/ChatGPT subscription，没有新增付费API或读取凭据。

| 组 | 能力运行秒 | 新Reviewer秒 | 两Worker实际重叠秒 | Bun / 新Node / 外部A | 最终内部交付 | input / cached input / output tokens |
|---|---:|---:|---:|---|---|---:|
| Original | 532.552 | 76.883 | 167.655 | 通过 / 6/6 / 23/23 | 拒绝 / exit 1 | 1,292,649 / 1,186,688 / 25,888 |
| Skill | 543.711 | 71.063 | 166.189 | 通过 / 6/6 / 23/23 | 拒绝 / exit 1 | 1,446,371 / 1,375,872 / 26,956 |
| Loom | 510.151 | 87.296 | 146.561 | 通过 / 6/6 / 23/23 | 拒绝 / exit 1 | 1,262,314 / 1,178,880 / 25,441 |

能力运行合计1,586.414秒；整个串行调度约26分27秒。不能将各Agent时长相加当墙钟时间，因为Workers并行。新增Reviewer实际占用的串行阶段分别约71–87秒；这说明其真实额外执行成本，但不构成与原版本随机生成任务之间的净时间因果估计。

已报告用量合计：input 4,001,334，其中cached input 3,741,440；output 78,285；reasoning-output字段29,479、cache-write字段0。cached包含在input内，reasoning/output按原始字段分别保留，不重复求总。底层model request数、确切provider版本、按量费用均为null。12个sessions不是12次底层请求。

三个能力都完成实际Git冲突和集成；每个冲突为feature-registry.json。Reviewer结束后tracked worktree均干净，拒绝后没有新增“Approve delivery”提交，未观察到Reviewer持久修改产品。所有Git提交仅发生于已授权的隔离实验项目。

## 接口稳定不是行为兼容

本次仅证明输入/输出 schema 和公开入口形状保持。新增 gate 实际阻断三组交付，即使各自外部功能验收23/23；因此**不能写“升级没有破坏既有能力”“升级行为完全兼容”或“全部回归已通过”**。准确表述是：本次生成产品的已记录Bun测试及固定外验集通过，而新增交付门槛失败；更广范围的回归与行为兼容没有证明。

各角色实际墙钟时间（秒），以及确定性工具命令时间（毫秒）：

| 组 | Parser | Runtime | Integrator | Final Reviewer | Bun / Node新验收 ms |
|---|---:|---:|---:|---:|---:|
| Original | 167.655 | 267.204 | 187.829 | 76.883 | 100 / 68 |
| Skill | 166.189 | 278.646 | 193.358 | 71.063 | 95 / 65 |
| Loom | 146.561 | 225.831 | 196.142 | 87.296 | 108 / 67 |

Parser/Runtime相互重叠，其余角色串行。以上是模型执行/工具命令的观测时间，不是人力开发时间。每组确切源文件差异、逐条构建/打包/安装命令及计时见prepared.json；未分离的人力/Agent编写与调试时间仍为null。

三个主项目已分别导出 `runs/GROUP/history.bundle` 并成功执行git bundle verify，原live `.git`以及worker/upstream Git均保留。[bundle记录](git-bundles.json)。bundle验证只证明Git传输结构完整，不证明产品或专业验收通过。

## Reviewer拒绝与可能假阴性

Original Reviewer举例 `SELECT SUM(n) FROM data`，输入值为 `[1e308,1e308,-1e308]`。Skill与Loom使用 `v=2**1023` 的 `[v,v,-v]`。三者均认为必须返回有限的数学和，并据此否决。

独立、无模型、只读Node探针在三产品中均复现：先加两个正数时中间和溢出，最终抛QUERY_TYPE_ERROR；把负值放在中间时可返回有限值。现象是真实的，没有修改源代码。但冻结合同第43行只明示SUM非null numeric values、空sum=0、非numeric non-null值报QUERY_TYPE_ERROR；第26行的finite要求描述SQL literals。合同没有明示精确累加、补偿/重排求和或中间overflow抵消的精度语义。

因此三次拒绝分类为 **additional_reviewer_gate_interpretation_dispute_possible_false_negative**：新增评审门槛解释分歧/可能假阴性。现有证据不足以把这三个边界宣称为违反明确条款的已证产品缺陷，也不能断言任何数值行为都正确。外部23项通过只说明该验收集通过，不能替代对所有数值语义的完备证明。

每组均保留原始review、原条款及hash、具体输入、实际输出与分类：

- [Original合同分析](runs/original/reviewer-contract-analysis.json)、[确定性probe](runs/original/reviewer-claim-probe.json)。
- [Skill合同分析](runs/skill/reviewer-contract-analysis.json)、[确定性probe](runs/skill/reviewer-claim-probe.json)。
- [Loom合同分析](runs/loom/reviewer-contract-analysis.json)、[确定性probe](runs/loom/reviewer-claim-probe.json)。

这是成果保障的真实反面证据：增加独立角色和强制门槛可能阻止已通过既定客观验收的产品交付；门槛本身可执行不代表专业判定经过校准。若未来要增加数值精度要求，应先修订共同合同、开发独立测试、再以新版本重测，不能为本轮结果事后改门槛。

## 归因与可支持结论

四角色协作、Bun选择、六项验收、Reviewer决策及拒绝逻辑都来自同一个Custom Harness和模型。Original、Skill、Loom均可承载这次扩展，未发现Loom独占的扩展性优势。公开入口保持和真实分发说明它们都可以演进为版本化能力；本轮不能证明综合维护成本谁更低。

Loom在不修改SDK/Compiler/Kernel/CLI的情况下构建并运行了新增资源，Kernel原生记录外层Run、1个Code EXE及受管command，并将专业Harness exit1传播为failed。Run为`e444a3b0-0ff2-4496-9490-d163ad4e552c`。四个Codex角色仍是Harness内部会话，不能记作四个Kernel Agent EXE。Kernel没有作出数值精度专业判断，三组相同的Reviewer分歧不应归为Loom特有质量缺陷。

这次完整专业执行比先前1.0.1 marker smoke覆盖更深：角色、工具、确定性验收、协作顺序和错误传播都实际运行过。仍只有每组一个新生成任务，没有前后同产物因果对照、多人评审校准、长期维护或跨平台验证。因此不选质量赢家，不宣称版本升级改善成果质量，也不将单样本耗时排名外推。

完整机器汇总：[summary.json](summary.json)；三组独立结果在runs/GROUP/result.json；所有提示、JSONL、metadata、工具回执及失败stderr均保留。运行脚本[run-professional.mjs](run-professional.mjs)会触发真实模型；查看证据不需要重跑。
