## 4. Case A — Parallel Agent Software Engineering

### 4.1 原作者方法

Anthropic 的编译器实验以 bare Git 上游、独立容器克隆、任务认领和持续新会话组织并行开发，原文明确没有调度 Agent；测试、进度、Git 同步和专业分工共同维持协作。公开仓库展示编译器产物，但本轮未取得并原样运行完整原作者 Harness。因此 Original 指 **Reconstructed Original Implementation**。本轮缩为两个固定模块开发者和一个集成者，由父脚本中心分工、主动制造冲突；保留真实并行与整合，不等于复现去中心化持续循环、容器隔离或编译器规模。[原文](https://www.anthropic.com/research/building-c-compiler) · [公开仓库](https://github.com/anthropics/claudes-c-compiler)

### 4.2 工程任务

交付 StreamQL：`parse(query)`、`execute(query, rows)` 和真实进程 CLI。固定 AST，支持 SELECT 投影、COUNT/SUM、WHERE AND、稳定 ORDER BY、LIMIT，规定 null、混合类型、空集合、输入不可变性和错误码。成功 stdout 只输出 JSON 数组；错误输出结构化 stderr 并非零退出。要求英文 README 和解析器、引擎、CLI 回归。外部冻结黑盒每次检查23项，不向正式 Agent 回传失败明细。

三种封装各自携带相同专业实现、任务和rubric，从独立项目生成产品，不共享其他组的生成代码或运行状态。这使包装与运行治理差异较易辨认，也限制结论：比较的是同一专业方法在三种载体中的受控承载，不是各生态经过优化的最佳实现。封装成功不能代替专业成果检查，检查条目也不能当作更多独立样本。

A/B 使用同一批1.0.0归档，各组各3个独立正式项目；统一请求 Codex `gpt-6.2-astra/xhigh`，nested sandbox 保持 workspace-write。后台精确模型版本、底层请求数、费用及人力总投入未知。下文正式数值据18:38:28Z执行快照及18份原始trial核对；最终A/B盲评于19:10:21Z完成，逐项核对18份mapping、assessment与trial对应关系后统计，时间均为UTC。

**主观统计仅使用最终blind-v2的executable-modes-and-task-v2队列。**统一修订保留原执行位和公开TASK.md，披露其他省略项；A/B的257个副本文件模式检查均符合去写权限规则，18份均保留TASK。全实验另保存首轮24份和中间6份评价，只计历史成本，不混入本表。重新评审使用新会话，前后分差不能归因于某一修复；客观功能、执行时间与恢复事实也不由盲评分数推导。

### 4.3 Original 实现与结果

12行入口启动完整 Node Harness。父层建 bare 上游、两个独立clone及分支，parser与runtime会话并行，分别实现解析器和引擎/CLI，同时修改同一 `feature-registry.json` 行。随后父层合并，Git确实返回冲突，新integrator负责内容整合与跨模块回归。三个正式样本均完成并通过23/23外验；三次运行中两个worker会话的重叠时长分别为123.305、167.437、141.803秒，证明会话生命周期真实重叠，不证明后台同时计算token。

三组共9次均有独立clone、真实冲突、Agent修改冲突内容、父Harness成功暂存提交及最终无未合并路径的证据。9个integrator均自报false：`.git/index.lock`受保护，Agent不能完成索引操作；既定父Harness随后完成Git事务。因此不能写成Agent自行提交，也不能将其false直接判为专业失败。内容合并和Git事务是不同责任。

### 4.4 Skill 实现与结果

Skill含完整 `SKILL.md`、引用、说明、资源和12行脚本入口，执行相同专业代码，并非纯提示词对照。3/3正式运行、内部测试和23项外验全部通过；每次仍是2个worker加integrator。正式样本调用脚本，未测Skill自动发现。独立消费者另观察到显式 `$parallel-agent-engineering` 后读取安装的SKILL并成功调用，这只支持显式消费路径。

### 4.5 Loom 实现与结果

Loom A是一个Code，公共输入/输出schema和资源由Compiler准备，Kernel启动受管进程。实际构建产物loom.json关键节选如下：

```json
{
  "schemaVersion": "0.6",
  "package": {"name":"@professional-v2/parallel-agent-engineering-loom","version":"1.0.0"},
  "entry": {"module":"./src/main.js","export":"default","kind":"code"},
  "resources": ["./README.md", "./resources/harness"],
  "inputSchema": {"module":"./src/main.js","export":"inputSchema"},
  "output": {},
  "skills": []
}
```

AgentDefinitions方面，本例没有声明原生Agent定义。parser/runtime/integrator的角色、职责和提示位于资源Harness的worker instructions及integrator调用中；其中自定义agent函数启动Codex CLI，不是SDK的原生Agent定义。manifest的skills为空，没有把外部角色冒充Kernel自动发现的Agent/Skill。实际Code入口及受管调用节选为：

```ts
export default invocation();
const receipt = await context.process.run({
  command: process.execPath,
  args,
  cwd: input.workspace,
  maxOutputBytes: 1024 * 1024,
});
```

适配器将输入写入Run临时目录，定位包内Harness，检查非零退出、截断及JSON结果。3/3正式Run完成、内部测试与23项外验通过。Kernel承载一个外层Code；内部三个Codex角色不是三个原生Agent EXE。并行、Git、提示和测试来自共享Harness，模型实现能力来自Codex/模型。

本包manifest另有`output:{}`；专业代码写入workspace，Code返回摘要及路径。A全部正式/复用Loom的Kernel outcome均为`files:[]`、`outputs.status:none`，产品目录由实验控制器另行复制到artifact；本轮未通过命名输出自动归档整个软件项目，fs.save确定性探针另计。

### 4.6 三组对比

时间为能力入口启动至执行结束，含父层Git与测试；方括号为最小—最大，正式每格n=3。评分为最终blind-v2的0–5分，顺序为API诊断/模块组织/README/回归测试，每维n=3；未另注范围的维度三次相同。Token列为每个专业run的input/output均值及范围，A各组9/9、合计27/27会话有usage；缓存属于input，不再相加。

| 维度 | Original | Skill | Loom |
| --- | --- | --- | --- |
| 专业能力承载完整性 | 完整承载本轮2worker+集成重建 | 同等完整代码与资源 | Code封装同等体系；非原生多Agent |
| 实际模型运行次数 | 3专业run；9启动/9完成session、9turn | 3run；9/9、9turn | 3run；9/9、9turn |
| 独立验收通过率 | 3/3，合计69/69检查 | 3/3，69/69 | 3/3，69/69 |
| 专业成果质量 | 4/5/5/5，三次相同 | 4/5/5/4.67，测试[4–5] | 4/5/4.67/5，README[4–5] |
| 执行可靠性 | runtime3/3、内测3/3、自报0/3 | 同左；父层完成Git | 同左；Run完成不替代外验 |
| 执行时间 | 469.7s [417.6–516.4] | 446.0s [398.1–483.8] | 463.4s [427.6–488.8] |
| Token消耗 | input1,112,812 [953,399–1,320,856]；output23,298 [22,858–23,948] | input1,150,917 [1,042,711–1,225,419]；output22,754 [20,938–23,775] | input1,015,985 [963,468–1,063,230]；output22,847 [21,660–24,267] |
| 模型调用次数 | 底层请求未知；可见工具事件201 | 请求未知；工具206 | 请求未知；工具187 |
| 人工干预次数 | 未测量；runner初值0不作证据 | 未测量 | 未测量 |
| 故障恢复表现 | 3/3真实冲突整合；未注入进程故障 | 同左 | 同左；Code无同Run恢复实测 |
| 开发与封装成本 | wrapper12+配置18行；包15,204B；help+pack自动流程247ms | 12+20行；16,207B；help+pack自动流程142ms | 59+39行；18,363B；check/build/pack自动流程1,278ms |
| 通用治理代码 | 共同227行代码+130行知识；自管日志/Git/进程 | 同左，代码未减少 | 同一227行未删；另有Kernel运行记录/受管进程 |
| 自定义Adapter | 12行Node桥接；共用33行Codex适配 | 12行Skill脚本桥接；相同Codex适配 | 59行schema/Context/进程桥接；相同Codex适配 |
| 安装与消费成本 | prepared安装230ms；外层消费者流程61.262s | 安装218ms+提取6ms；外层流程99.579s | 安装2,526ms；外层流程70.820s；直接依赖2项 |
| 复用成本 | n=1，23+6检查全过；488.1s；input/output1,062,971/24,324 | n=1全过；528.5s；1,337,289/23,652 | n=1全过；497.7s；1,154,941/24,096 |
| 扩展性限制 | 无统一机器契约；可自行加schema | 能携完整代码；自动发现收益未测 | Code接口可外部有限适配；完整Executor/原生并行未证 |

包装计时含入口help（Loom为check/build）、npm pack及归档读取/hash，不含开发、学习、调试、长期维护人力；227行包含未用的其他案例逻辑，是控制变量选择而非推荐最小包。实验Kernel driver另有128行，不在能力包中，也不是消费者必写成本。三组均从复制归档独立安装，无作者symlink；同机缓存、已有登录和并行负载限制时间比较。新消费者在外层workspace-write时三组都受阻；授权完整宿主配对才首次marker成功，失败记录保留。Loom成功命令没有`--env HOME`，不能把它说成本机必需项。此消费是准备好安装后的marker，不是冷安装或完整软件任务。

最终A盲评三组critical/major均0，minor记录3/6/7项，主要为错误偏移、坏数据定位和诊断回归缺口；Loom另有README未充分示例完整AST，Original另有1项数值边界测试observation，不计minor。评审是同模型新会话，隐藏组别但获得外验结果，以源码和证据判断而非再跑一套产品验收，存在锚定；不能据微小分差建立稳定优劣。

### 4.7 Loom实际解决了什么

作者仍要设计AST、角色分工、Git接缝、专业验收和提示。Loom完整装下了这些代码与资源，提供统一身份/schema、构建检查、Run/EXE和进程边界，减少的是另造统一接入与运行记录的需要；本轮未删除共享治理代码，也未测净开发节省。执行收益是可按相同公开入口重复消费，未证明提高专业质量、可靠性或速度。

代价是更长wrapper、SDK/Zod依赖和Kernel宿主。Skill已经完成相同专业任务，也可自加schema与治理；Loom差异在标准统一而非独占代码能力。A新增CSV库存任务三组均用未改1.0.0能力包、全新项目和共同taskText完成，不是零提示迁移或复用旧产品；各一次且无复用盲评。额外无Kernel探针只证明当前A Code有限接口的真实marker可执行，不能推论完整运行时独立。

### 4.8 本例结论

Loom可完整承载本轮有界并行工程体系，额外提供可检验的标准入口和执行记录；三组合计9个正式成果与3个复用成果支持可运行、可分发、可复用，其中Loom自身为3次正式、1次复用。Original与Skill同样完成，质量和效率优势未建立。Git自治、规模化调度、任意故障恢复及长期经济性仍超出证据。

另行1.1.0演进加入最终Reviewer、更换测试工具并增加门槛，三组都实际跑完新增角色，却因合同未明确的SUM精度解释被拒绝交付，尽管原23项外验全过。该独立反证不计本节正式分母：接口形状稳定不等于行为兼容，增加评审角色也不自动保障净质量收益，不能把标准封装的结构价值写成专业判断必然更好。

## 5. Case B — Long-running Agent Execution

### 5.1 原作者方法

原方法由Initializer建立功能清单、启动方式和进度；后续新会话先读现场、运行回归，再做增量并留下可继续记录。公开Python/Claude SDK demo按功能文件存在与否选择初始化/续作，默认循环没有独立专业验收成功即停止门。本轮以Node/Codex重建四个有限阶段、真实CLI用户流程，不运行原demo，也不声称复现数百功能、多小时自主探索或浏览器覆盖。[原文](https://www.anthropic.com/research/effective-harnesses-for-long-running-agents) · [公开demo](https://github.com/anthropics/claude-quickstarts/tree/main/autonomous-coding)

### 5.2 工程任务

交付LedgerIssue：每次`node src/cli.mjs --store FILE --request JSON`是新进程，支持增删改查、状态/优先级/搜索、依赖阻塞和环检测、导入导出及不复用的单调ID。JSON存储原子替换；非法请求/导入、损坏原存储不得破坏已有数据。依赖未完成不能置done，已有done依赖者阻止重开其前置项。功能清单初始failing，进度和Git供后续新上下文恢复。外部每次独立检查24项。

业务数据库的原子写入、Harness阶段checkpoint和Kernel步骤提交分别由产品代码、专业脚本和框架负责，三者不能互相代证。本轮未实施“手动将未完成功能标成passing”的额外故障注入，因此不声称已验证清单被人为污染后的纠错能力。

### 5.3 Original 实现与结果

Initializer建清单与骨架，foundation实现存储和基础CLI，advanced实现依赖/导入导出，hardening跑真实进程回归。每阶段模型成功并由父层提交后写checkpoint。外部控制器在advanced活跃、已有turn.started但未完成、启动超过十秒时SIGKILL，确认进程消失后重启一次。三次均以自定义checkpoint略过前两阶段，重试advanced，完成hardening及24/24外验。

### 5.4 Skill 实现与结果

Skill同样携带完整四阶段协调器、进度资料和测试调用。三个正式样本均真实终止并恢复，runtime、内部测试、自报和外验均3/3成功。自定义跳过的关键条件来自共享源文件：

```js
if (!phase && await exists(cp)) {
  // 完整脚本入口跳过已完成阶段
  continue;
}
```

该节选保留实际判断，省略事件日志；checkpoint是阶段凭据，不是功能正确性的自动证明。Skill宿主提供说明入口，真正恢复逻辑由脚本承担。

### 5.5 Loom 实现与结果

Loom以flat Workflow映射四阶段，每步仍调用相同资源Harness的单阶段入口。实际定义为：

```ts
export default workflow(inputSchema)
  .step('initializer', { exec: invocation('initializer'), input: { transform: (_, step) => step.input } })
  .step('foundation', { exec: invocation('foundation'), input: { transform: (_, step) => step.input } })
  .step('advanced', { exec: invocation('advanced'), input: { transform: (_, step) => step.input } })
  .step('hardening', { exec: invocation('hardening'), input: { transform: (_, step) => step.input } })
  .build();
```

B使用相同manifest与资源机制，包为`@professional-v2/long-running-agent-loom@1.0.0`，schemaVersion仍为0.6、skills仍为空；entry及输入引用实际为：

```json
{
  "entry": {"module":"./src/main.js","export":"default","kind":"workflow"},
  "inputSchema": {"module":"./src/main.js","export":"default","property":"inputSchema"}
}
```

四阶段角色仍在Harness提示中，每个step执行Code而不是原生Agent；专业进度通过项目文件交接。

传入phase时上面的自定义skip被禁用，所以三次恢复保留同一Run、略过前两步确属Kernel commit/resume贡献。Loom仍写checkpoint JSON，并据其目录生成completed_phases摘要；关闭的只是读取checkpoint来决定skip的路径。机制核验确认三个Run ID前后一致、initializer/foundation提交值保留；它们只启动一次，advanced两次启动且仅后一次完成，hardening一次完成。三次最终24/24外验通过。Kernel负责阶段事实，未解释feature-list，也未恢复被杀模型的内存上下文。

B同样声明`output:{}`，返回最后阶段摘要和workspace；全部正式/复用结果的files为空、命名outputs为none。软件文件及阶段进度留在workspace，实验控制器承担副本归档，不能把此复制动作算作Kernel原生目录交付。

### 5.6 三组对比

正式每格n=3；时间包括第一次启动、SIGKILL、等待停止及唯一一次恢复。评分仅用最终blind-v2，顺序为依赖语义/持久进度/README/回归，每维n=3；未另注范围的维度三次相同。**B全部9个run都有一个被杀会话未报告完整usage；表中token是每run已观察下界的均值及范围，完整均值未知。**

| 维度 | Original | Skill | Loom |
| --- | --- | --- | --- |
| 专业能力承载完整性 | 四阶段、新上下文、进度、CLI回归均承载 | 同等完整脚本和资料 | 四Code步骤承载；阶段治理原生 |
| 实际模型运行次数 | 3专业run；15启动/12完成session、12turn | 3run；15/12、12turn | 3run；15/12、12turn |
| 独立验收通过率 | 3/3，合计72/72检查 | 3/3，72/72 | 3/3，72/72 |
| 专业成果质量 | 5/5/4/5，三次相同 | 5/5/4.33/4.33，后两维[4–5] | 5/5/4/5，三次相同 |
| 执行可靠性 | 恢复后runtime/内测/自报/外验均3/3 | 同左；不等于未发生中断 | 同左；3次均保持同一Run |
| 执行时间 | 1,543.5s [1,408.8–1,740.4] | 1,370.7s [1,313.4–1,405.3] | 1,610.7s [1,283.9–1,832.2] |
| Token消耗 | 下界input3,255,244 [3,000,059–3,701,005]；output54,374 [50,119–58,228] | 下界input3,425,967 [3,283,455–3,701,349]；output51,910 [50,666–52,860] | 下界input3,553,366 [3,201,761–4,045,948]；output54,911 [48,039–62,562] |
| 模型调用次数 | 底层未知；已见工具413，下界 | 底层未知；工具433，下界 | 底层未知；工具425，下界 |
| 人工干预次数 | 未测量；3次计划故障注入另计 | 未测量；3次计划注入 | 未测量；3次计划注入 |
| 故障恢复表现 | 3/3真实kill恢复；每次2/2停止证据；自定义skip | 同左 | 3/3；每次4/4停止证据；原生committed-step skip |
| 开发与封装成本 | wrapper12+配置18行；包15,267B；help+pack自动流程143ms | 12+20行；16,292B；help+pack自动流程142ms | 65+39行；18,543B；check/build/pack自动流程1,176ms |
| 通用治理代码 | 共同227行代码；24行B阶段/协调逻辑 | 同左，未省去恢复管理 | 同样保留227行；只移交实际skip决定，未证明LOC下降 |
| 自定义Adapter | 12行桥接+共用33行Codex适配 | 同左 | 65行Workflow/Context桥接+相同Codex适配 |
| 安装与消费成本 | 已归档独立安装，直接依赖0；B新消费者未测 | 同左；完整Skill可执行 | 已归档独立安装，直接依赖2；另需Kernel/CLI，B新消费者未测 |
| 复用成本 | n=1，24+4检查全过；1,180.6s；input/output2,989,464/44,146 | n=1全过；1,147.8s；2,891,792/41,786 | n=1全过；1,352.9s；4,016,332/49,416 |
| 扩展性限制 | 自管checkpoint、幂等与状态迁移 | 同左；可实现相同功能 | 当前flat串行步骤；未提交外部副作用不回滚，完整外部Executor未测 |

9次停止证据均验证跟踪PID/进程组消失；每次只有advanced重试1次。Original/Skill日志各显示前两阶段skip一次；Loom无该自定义skip事件，由持久step状态略过。注入位于advanced早期，未保证命中业务半写入，不能宣称exactly-once、无重复副作用、任意崩溃原子性。9次中断的usage缺口不能用0补齐，更不能以其下界排序宣称节省token。三组共同宿主、并行负载和小样本也不支持稳定速度因果判断。

最终B盲评critical/major均0，minor记录3/6/4项；主要是提交后目录同步失败时如何判断写入是否已生效、是否重试的说明不足，另有restore示例、锁文件命名及边界测试缺口。它们是静态发现，不是实测发生率。首轮曾把复制器抹除init.sh执行位误列为minor；原文件实为0755，该测量缺陷已统一修订，新表仅使用最终重评，不手工补分，也不把不同版本评分池化。原评分和模式证据保留；同模型及外验锚定限制仍在。

### 5.7 Loom实际解决了什么

作者仍须定义阶段、feature/progress语义、业务原子存储、幂等与验收。四阶段及完整专业脚本得到承载，Loom把“哪些步骤已提交、继续哪个步骤、关联同一Run”交给通用Kernel，三次真实恢复直接证明此执行收益。已验证的是skip决策责任转移，未测得重复工程总量减少；共享代码及checkpoint写入仍保留，也没有可靠人力拆分，不能说总代码或维护成本已下降。

Skill/Original也恢复成功，故没有功能独占或可靠性胜出证据；专业质量由共同方法、模型与测试主导。Loom增加Workflow/Context包装、依赖和宿主成本，恢复粒度仍是step，缺少任意编排与外部副作用事务。新发布队列任务只传共同taskText，不改能力包，三组原24项及新增ready4项全部通过；但每组仅一次、没有再次注入中断或复用盲评。三者复用Agent均因工作区缺少归档provenance而自报false，外部控制器另持安装与入口证据，不能倒改成Agent已自行确认，也不能把它误作28项功能失败。

### 5.8 本例结论

B给出Loom最明确的原生机制价值：通过标准Workflow生命周期保留已提交阶段并继续同一Run，专业状态仍由Harness和Agent处理。三组9次真实恢复与3次新任务复用均通过外验，说明Loom能承载并通用化阶段治理，不能说明比完整Skill更可靠、更快、更便宜或产物更优。任意half-write、跨机器恢复、长期迁移和开发净收益仍未验证。

证据索引：[原始聚合与对照](comparison-tables.json)、[机制逐次核验](../audit/mechanism-verification.json)、[最终盲评映射](../evaluation/blind-v2/mapping.json)、[A/B逐项评分与副本核验](../audit/ab-final-blind-verification.json)、[经济分账](engineering-economics.json)、[Kernel摘要与目录归档边界](../audit/loom-delivery-boundary.json)、[冻结任务](../evaluation/task-specifications.md)、[复用合同](../evaluation/reuse-specifications.json)。正文已列关键事实，索引仅供复核。
