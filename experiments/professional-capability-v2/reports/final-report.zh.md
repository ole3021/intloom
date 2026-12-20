# Interloom 专业 AI 工程能力对照实验 V2 — 最终报告

## 1. Executive Summary

本轮从零重建三个专业工程案例，分别封装为 Reconstructed Original CLI、完整可执行 Skill、Loom，完成 **27 次正式运行、9 次新任务复用、27 次最终独立盲评**，以及安装、第二消费者、升级和有限外部 Executor 验证。正式功能检查 594/594、复用检查 240/240 通过。研究、代码、归档、日志、产品、失败和历史评价均保留在独立 V2 目录。没有修改框架来补实验缺口，没有复用上一轮实验。

五项主要发现：

1. **Loom 能承载本轮三个缩规模专业体系。** 两个真实 Agent 并行开发与 Git 集成、跨会话开发和中断恢复、规划—生成—评价—纠正均可随包分发，无需修改框架。原作者大规模、长期、去中心化体系没有被完整复现。
2. **完整 Skill 和自定义 CLI 同样能承载这些机制。** Skill 的脚本、角色、状态、测试、恢复均未被削弱。复杂能力可封装这一事实成立，但不是 Loom 独占价值。
3. **Loom 最明确的增量是统一机器契约和运行治理。** Manifest、Compiler 检查、Run/EXE/history/Outcome，以及 B 的原生 committed-step 恢复有直接证据。并行 Agent、Git、专业进度和视觉评审主要仍由 Custom Harness 承担。
4. **没有证明 Loom 提高了专业成果质量、完成率或效率。** 三种包装的同源方法都能交付通过本轮独立功能检查的产品；小样本、共享宿主、模型随机性和测量修订不足以建立速度、token 或主观评分的因果优势。运行结束、Agent 自报、内部接受、独立验收必须分开。
5. **工程价值有真实成本和反证。** Loom 的 adapter、配置、依赖和构建更多；本轮没有删除共享 Harness，净人力与长期维护收益未知。新增 Reviewer 的升级实验反而在三组都阻断了原验收通过的成果，说明增加门禁和保持 schema 不保证质量或行为兼容。

Skill 最明确的优势是以较薄包装保留完整能力，并能被现有 Agent Host 显式读取；Original 最明确的优势是直接、自由、接线最少。Loom 适合需要统一能力接口、持久运行记录和阶段治理的交付场景。继续投入 Interloom 有依据，但应优先验证这些工程价值能否抵偿包装成本；目前不能以“提高 AI 智力或保证更好成果”为投入理由。最大的未解决问题是跨环境、跨消费者、持续需求变化之后的**净工程收益**。

## 2. Environment & Experiment Scope

| 项目 | 本轮事实 |
|---|---|
| 源码基线 | `2919f13e0de843e2c036c3068b5b6e7e2bd01e40`；声明格式 0.6；SDK/Compiler/Kernel/CLI 均 0.6.0 |
| 本机 | macOS/Darwin 25.6.0 arm64，Apple M5，10 逻辑 CPU，32 GiB；Node 26.13.0，Bun 1.4.4 |
| Agent Host | Codex CLI 0.174.0-alpha.17，现有 ChatGPT 订阅；未配置按量外部模型 API、未购买服务 |
| 实验开发聊天 | 实际上下文记录为 `gpt-6-astra / ultra` |
| 正式、复用、内部和外部评价 | `gpt-6.2-astra / xhigh`，独立会话；不是不同模型家族互证 |
| 模型切换探针 | `gpt-6.2-sol / xhigh`；只验证配置与真实 transport smoke，未比较专业质量 |
| 精确模型版本与调用 | 请求名和会话配置可核实；精确后台 snapshot、底层 API request 数未知，session 不冒充 request |
| 比较方式 | Controlled Packaging Comparison；共享新写的专业 Harness/知识，独立产品、目录、Git、状态、会话；非生态最佳实践比赛 |
| 正式包 | A/B 1.0.0；C 全部最终比较使用 1.0.2 + Opera；初始中止另列 |
| 浏览器 | Opera app 136.0、Chromium 152.0.7977.120；明确指定 executable，父层 Node 托管截图与交互 |
| 框架修改与 Git | 框架源码不改；仅用户授权的新隔离软件项目有测试 commit 和本地 bare Git 交换；无主仓 commit、远程 push、公开发布 |

实际完成 **27 次正式专业运行（3 案例×3 组×3 次）、9 次新任务复用、15 次包 transport smoke、27 次最终独立盲评**。正式外验 27/27，检查 594/594；复用外验 9/9，检查 240/240。另保留两个真实模型初始 C 中止：正式方向总共 29 次尝试，27 次完成、2 次中止，不能把中止质量当成功或失败补分。一个零模型行政切换不计专业尝试。

| 工作类别 | 可证启动尝试下界 | 不同 thread/session | 有 completed turn 的 session | completed turns |
| --- | --- | --- | --- | --- |
| 正式专业任务 | 135 | 135 | 126 | 126 |
| 新任务复用 | 42 | 42 | 42 | 42 |
| 包 transport smoke | 15 | 15 | 15 | 15 |
| 最终独立盲评 | 27 | 27 | 27 | 27 |
| 首轮盲评留档 | 24 | 24 | 24 | 24 |
| 过渡盲评留档 | 6 | 6 | 6 | 6 |
| 两个初始 C 中止 | 12 | 12 | 10 | 10 |
| 第二消费者外层 | 6 | 6 | 6 | 6 |
| 第二消费者包内 | 7 | 3 | 3 | 3 |
| 1.0.1 模型切换/可用性 | 4 | 4 | 4 | 4 |
| 1.1.0 专业演进 | 12 | 12 | 12 | 12 |
| 有限外部 Executor | 1 | 1 | 1 | 1 |
| 早期开发 probe/smoke | 2 | 2 | 2 | 2 |
| 合计（持久化 CLI 证据） | 293 | 289 | 278 | 278 |

这不是底层 API 请求总数。9 个 B 会话被计划 SIGKILL；另有 2 个 C 中止会话未完成，以及 4 次无 thread 的初始化失败。1 个早期 probe 有 completed turn 但缺终止回执及可匹配配置，仍标未知，不能当活跃。总账按 thread 和 turn 去重，不重复计算复制日志。**范围仅限 V2 保存的 CLI 记录，不含根聊天/协作子 Agent 的全部研发对话；后者的调用总数未测。**全账本已观察 input 至少 132,833,556、output 至少 2,089,293；中止/缺字段使其成为下界，cached 包含在 input、reasoning 包含在 output，不能相加或换算金额。

全账本 287 个会话能匹配 turn_context 配置，未发现配置冲突；135 个正式启动会话全部有匹配上下文。精确 provider snapshot 仍未知。最终数据快照为 2026-12-10 19:29:13 UTC，会话总账为 19:29:42 UTC，即北京时间 12 月 11 日凌晨。

确定性验证与真实模型运行分账：四包 fresh build 及现有测试 **203/203**（SDK 8、Compiler 37、Kernel 130、CLI 28）；初始安装 96 个文件和 45 份共享资源匹配、27 个入口/schema 检查；C 修订安装 32 个文件匹配。正式每个 A/B/C 产品分别执行 23/24/19 项独立功能检查；复用分别 29/28/23 项。检查条目不是独立样本。另有验收负对照、模型指标和机制探针，保留其各自口径，不把脚本重跑计作模型实验。

未完成：每组没有扩大到 5 次；没有完整 best-practice 对比、跨机器/平台、原生跨 Loom 组合、完整外部 Executor、人类冷安装研究或长期维护周期。原因是本轮选择三次真实复杂任务的受控范围及当前接口边界，而非用模拟补齐。没有运行 root verify、远程 CI 或发布验证。

## 3. Current Implementation Audit

以下状态来自当前源码、现有测试和本轮实际执行；路径相对仓库根。Implemented and Verified 只覆盖所列范围。

| 能力 | 状态 | 源码与执行证据、边界 |
|---|---|---|
| 单 public Code/Agent/flat Workflow，身份、资源、schema | Implemented and Verified | SDK `src/loom/manifest.ts`，Compiler `src/output/manifest.ts`；九包实际构建、安装 |
| 类型/依赖/公开声明/资源检查 | Implemented and Verified | Compiler `prepare.ts`、`analyze-source.ts`、`assemble.ts`、`verify.ts`；fresh build/test；不验证业务质量 |
| Code 调受管外部 command | Implemented and Verified | Kernel `executions/call.ts`；实际 `context.process.run` 执行资源 Harness 和 Codex |
| Input/output、KV、history、Run/EXE | Implemented and Verified | `executions/call.ts`、`runs/outcome.ts`；非法输入、命令、文件保存、重开 host 后 KV 1→2 探针 |
| flat Workflow 提交阶段后恢复 | Implemented and Verified | `executions/workflow.ts`；B 三次 Loom 实际 SIGKILL 后同 Run 继续，已提交两阶段不重做 |
| 原生 Agent、Skill、同 Loom Code tools、用户提问 | Implemented and Verified，限现有框架测试 | `executions/agent/call.ts`、`tools/interactions.ts`、`runtime.ts`；本轮专业路径未实测原生 Agent provider 或交互体验 |
| 构建失败保护旧 dist | Partially Implemented | preparation 失败保留；开始替换后的写失败不保证旧输出，`authoring.test.ts`；非原子发布承诺 |
| Code/Agent 同 Run 继续、任意内部恢复 | Partially Implemented / 对该入口不支持 | 只有 eligible Workflow 步骤可显式 resume；内部语义和未提交副作用由作者处理 |
| 外部 Agent 适配、专业验收 | Partially Implemented | 资源进程路径可用；公开 `startServer` 无任意 AgentAdapter 注入；schema/技术状态不等于业务通过 |
| 原生并行、嵌套、回边 Workflow | Missing | SDK `exec/workflow.ts` 的平面步骤/向前路由限制；包内 Code 仍可自行编排 |
| CLI publish、Desktop run、原生跨 Loom child Run | Designed but Not Implemented | 当前 authoring status 与源码；本轮无相应成功声明 |
| 完整外部 Executor、远程运行 | Unverified / 当前无现成完整实现 | 本轮仅有限 A Code 无 Kernel smoke；不覆盖完整 Context/Workflow/Agent/恢复 |
| 其他声明支持的 Node/平台 | Implemented but Unverified | engines 声明不是兼容测试；仅实测当前 macOS/Node 26 |

Compiler `typescript.ts` 拒绝编译源直接导入 `fs`/`child_process`；资源脚本经 Context process 是支持路径，不是 OS sandbox。`process.run` 默认合计输出上限 1 MiB，非零 exit 产生 receipt，由 Code 决定专业失败语义。Kernel 能管理命令生命周期，但不会自动理解其内部 Agent、feature list 和评审。

原生 Agent 的 thinking 只有 low/medium/high，不是 Codex xhigh；当前 `executions/agent/model.ts` 为 maxRetries=0、有工具 maxSteps=5/无工具 1。因此本轮使用相同外部 Codex Harness 控制变量，也没有评价原生 Agent 的最佳专业效果。

SDK 不依赖 Kernel 是源码事实；仅凭这一点不能证明规范可由任意 runtime 完整执行。独立外部 host 的有限实际验证见第 11 节。

本轮专业包的 manifest `output` 为 `{}`，产品文件写入显式 workspace；正式及复用的 12 个 Loom Outcome 均保存结构化 value 和路径，`files` 为空、outputs.status 为 none。独立控制器另复制产品供验收和留档。因此本轮验证了结构化结果查询，没有验证通过原生命名输出交付整棵软件产品目录；框架文件交付能力的探针与这些专业样本必须分开。

## 4. Case A — Parallel Agent Software Engineering

### 4.1 原作者方法

Anthropic 的编译器实验以 bare Git 上游、独立容器克隆、任务认领和持续新会话组织并行开发，原文明确没有调度 Agent；测试、进度、Git 同步和专业分工共同维持协作。公开仓库展示编译器产物，但本轮未取得并原样运行完整原作者 Harness。因此 Original 指 **Reconstructed Original Implementation**。本轮缩为两个固定模块开发者和一个集成者，由父脚本中心分工、主动制造冲突；保留真实并行与整合，不等于复现去中心化持续循环、容器隔离或编译器规模。[原文](https://www.anthropic.com/research/building-c-compiler) · [公开仓库](https://github.com/anthropics/claudes-c-compiler)

### 4.2 工程任务

交付 StreamQL：`parse(query)`、`execute(query, rows)` 和真实进程 CLI。固定 AST，支持 SELECT 投影、COUNT/SUM、WHERE AND、稳定 ORDER BY、LIMIT，规定 null、混合类型、空集合、输入不可变性和错误码。成功 stdout 只输出 JSON 数组；错误输出结构化 stderr 并非零退出。要求英文 README 和解析器、引擎、CLI 回归。外部冻结黑盒每次检查23项，不向正式 Agent 回传失败明细。

三种封装各自携带相同专业实现、任务和rubric，从独立项目生成产品，不共享其他组的生成代码或运行状态。这使包装与运行治理差异较易辨认，也限制结论：比较的是同一专业方法在三种载体中的受控承载，不是各生态经过优化的最佳实现。封装成功不能代替专业成果检查，检查条目也不能当作更多独立样本。

A/B 使用同一批1.0.0归档，各组各3个独立正式项目；统一请求 Codex `gpt-6.2-astra/xhigh`，nested sandbox 保持 workspace-write。后台精确模型版本、底层请求数、费用及人力总投入未知。下文正式数值由最终19:29:13Z聚合及18份原始trial核对；最终A/B盲评于19:10:21Z完成，逐项核对18份mapping、assessment与trial对应关系后统计，时间均为UTC。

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

## 6. Case C — Planner / Generator / Evaluator

### 6.1 原作者的专业工程方法

我依据 Anthropic 的 [Harness design for long-running application development](https://www.anthropic.com/research/harness-design-long-running-apps) 重建此例。原作者把规划、实现和怀疑式评价分开，通过设计标准、示例、真实 Playwright 交互及可执行反馈迭代应用。早期方案有 sprint 合同；后续较强模型实验移除了部分脚手架、改用自动上下文压缩。因此我提取的是角色分工、结构化交接、实际观察和反馈修正，不把某个固定三角色循环解释为作者始终采用的唯一架构。

原文没有提供本轮能直接原样运行的完整三角色 Harness。本例的 Original 是重建实现；三个实验组共享本轮编写的完整专业 Harness，以控制专业知识和编排差异。这是缩规模的封装对照，不是原论文全部系统的复现，也不是三种生态各自最佳实践的比较。

### 6.2 实验任务

交付 Weekcraft：一个无远程资产、无生产依赖的本地容量规划网页。Alex、Mei、Sam 每周容量分别为 24、20、16 小时，默认 2026-W50、初始无任务。任务包含稳定 ID、标题、成员、ISO 周、估时和状态；支持增删改查、校验、取消编辑以及 localStorage 刷新保持。容量按当前周全部非 done 任务计算，不能受显示筛选影响；CSV 导出同样覆盖整周并正确转义。还要求清楚的表单标签、键盘焦点、状态反馈和 390px 布局。固定 data-testid 只规定自动化接缝，不规定视觉风格。

这个任务同时检验功能合同、状态一致性、交互与视觉设计，允许规划、生成和评价产生真实分歧。它不能代表原作长时复杂应用的规模或全部自主浏览器探索。独立确定性验收共有 19 项，主观盲评另行给分；19/19 不是“所有质量问题都不存在”。

### 6.3 Original Implementation

Original 的 `bin/run.mjs` 接收 JSON input，调用包内 Node Harness 并等待真实模型任务结束。包包含 `main.mjs`、`agent.mjs`、`visual.mjs`、任务合同和 rubric；C 另依赖 playwright-core 1.65.2、已安装浏览器、Node/Git/Codex 及既有 ChatGPT 订阅认证。它是可安装的完整 CLI 归档，不依赖作者源码树。

执行顺序是 Planner → Generator → Evaluator；若未接受，最多进行两次 correction 和后续独立评价，即最多三次评价、七个新 session。所有角色请求 `gpt-6.2-astra/xhigh`。Planner 写 plan.json；父层验证产品意图、需求、设计、交互和验收清单的结构。Evaluator 读取生成代码、有限浏览器证据及测试情况，输出 accepted、professional/visual/usability 三项 0–5 或 null 分数、分级缺陷和 requestedChanges。父层检查字段、范围及“accepted=true 却存在 major/critical”的矛盾，再把反馈交给新的 correction session。没有可用浏览器证据时，不允许接受或提供非空视觉分数。

文件、Git、角色提示、浏览器和循环停止都由自定义 Harness 管理。每次角色是新上下文，不等于不同模型交叉验证；达到修正上限只是结束运行，不代表专业验收通过。角色的元数据、JSONL、提示、输出、测试及截图均保留。Original 的最终成果、内部判定和外验在 6.6 分别记录。

### 6.4 Skill Implementation

Skill 随归档交付完整 `SKILL.md`、README、references 和 `scripts/run.mjs`，以及与 Original 等价的五份专业资源。正式样本直接执行完整脚本入口，因此状态、角色、校验、反馈和浏览器机制与 Original 相同；不能将 Skill 简化成一段 prompt，也不能声称这些正式样本验证了宿主自动发现 Skill。

显式 `$parallel-agent-engineering` 的真实宿主加载在另一个 A 消费者研究中验证，不能直接算作 C 的发现收益。C Skill 的运行仍需要兼容的外层宿主启动订阅 Codex、Node 和浏览器。它可以携带相同专业代码及恢复逻辑；本例没有为 A/C 增加跨内部轮次的独立持久恢复入口。最终成果与修正次数列于 6.6。

### 6.5 Loom Implementation

现行三组 C 能力版本均为 **1.0.2**，使用 Opera，cohort 为 `browser-opera-v2`。Loom C 是一个 Code 入口，不是原生 Agent Definitions 或 Workflow。实际 manifest 字段节选如下：

```json
{
  "schemaVersion": "0.6",
  "package": {"name":"@professional-v2/planner-generator-evaluator-loom","version":"1.0.2"},
  "entry": {"module":"./src/main.js","export":"default","kind":"code"},
  "resources": ["./README.md","./resources/harness"],
  "inputSchema": {"module":"./src/main.js","export":"inputSchema"}
}
```

入口通过包自身位置找到资源，并让 Kernel 运行该进程：

```ts
const script = fileURLToPath(new URL('../resources/harness/main.mjs', import.meta.url));
const receipt = await context.process.run({
  command: process.execPath,
  args: [script, '--input', inputFile],
  cwd: input.workspace,
  maxOutputBytes: 1024 * 1024,
});
```

input schema 约束 caseId、绝对 workspace/logs、模型、effort、Git 授权以及可选 browserPath/taskText 等字段。适配器检查进程终止状态、非零退出码、输出截断及最终 JSON；output schema 约束摘要形状。Compiler 检查构建、声明、资源和依赖；Kernel 提供 Run、EXE、受管进程、回执及摘要结果。规划、专业评分、角色并发/顺序、Git 和修正循环仍属于资源中的 Custom Harness，内部每次评价不会自动成为原生 EXE/Workflow Step。summary 可以合法表达专业未接受，技术 completed 不等于 accepted=true。

本例 manifest 的命名输出声明为 `output: {}`。Loom-203 的实际 Outcome 为 `files: []`、`outputs.status: "none"`，value 包含 summary/workspace/evaluations 等信息。产品直接写入 workspace，再由独立实验控制器复制留档；没有通过 Kernel 命名输出交付整棵软件目录。因此本例验证了摘要与运行结果边界，不能据此声称原生软件产物治理已经实测。

本例还有两次必须保留的初始中止尝试：C Original-01 和 Skill-01。父层 capture 先暴露了异步保存尚未完成便读取/刷新，以及静态资源 MIME 的测量缺口；最小 fixture 与独立产品副本证明该竞态。内部 Agent 另有 Python ctypes/JXA/WebKit 的真实 abort，一个内部 Node→Brave 子进程也 SIGABRT。不能用前一种定因解释所有原生工具崩溃，也不能仅凭部分 sandbox 拒绝就断定所有根因。

统一修订让内部角色用 Node 做本地测试、由父 Harness 管理浏览器，并明确有限证据的限制；没有降低 nested workspace-write 或审批设置。capture 修正 MIME，在一次保存后最多等待 5 秒，要求 localStorage 已变化且原任务卡、容量、超载状态满足原合同，再刷新验证；不增加固定 sleep，不要求可能销毁的保存按钮继续存在。随后按用户要求切换已安装 Opera，实测引擎 152.0.7977.120。父 input.browserPath 与外验 V2_BROWSER_PATH 均显式为 `/Applications/Opera.app/Contents/MacOS/Opera`，未改系统浏览器设置。

1.0.1 候选及其 smoke、被替换的预正式候选都保留；1.0.2 仅把统一环境说明中的 Brave 改为 parent-selected browser，并更新包版本。两次初始中止的时间、用量、崩溃和产物快照单列成本，不能删去，也不与新 cohort 混算成功率。上述共同修订不是 Loom 的独有收益。

### 6.6 三组横向对比

九个 C 正式样本及九份 blind-v2 均已完成。下表使用 `2026-12-10T19:29:13.332Z` 最终聚合，每组 n=3；执行时间取 `execution_duration_ms`，不含随后独立外验的耗时，不用含外验的 `duration_ms` 替代。方括号为最小—最大；质量分顺序为 professional / visual / usability，0–5 分，每维 n=3。这里只使用新版盲评。

| 指标 | Original | Skill | Loom |
|---|---|---|---|
| 专业能力承载完整性 | 完整携带本轮三角色及修正 Harness；缩规模边界见 6.1 | 同一完整 Harness、脚本及 Skill 文档 | 同一 Harness 经 Code/resources 承载；专业角色非 Kernel 原生 |
| 实际模型运行次数 | 3 个专业 run；21 启动/21 完成 sessions、21 turns | 3 run；21/21 sessions、21 turns | 3 run；21/21 sessions、21 turns |
| 独立验收通过率 | 3/3，合计 57/57 检查 | 3/3，57/57 | 3/3，57/57 |
| 专业成果质量 | 4 / 4.33 / 4；视觉 [4–5] | 4 / 4.33 / 4；视觉 [4–5] | 4 / 4 / 4，三次相同 |
| 执行可靠性 | runtime 3/3、自报 3/3、内部 accepted 0/3、外验 3/3 | 同左 | 同左；技术 Run 完成不替代专业验收 |
| 执行时间 | 1,721.2s [1,536.0–1,907.9] | 1,783.2s [1,662.5–2,021.5] | 1,743.0s [1,595.9–1,920.4] |
| Token 消耗 | input 均值 3,457,083 [3,139,787–3,636,238]；output 69,404 [62,430–78,174] | input 3,557,147 [3,511,509–3,602,241]；output 67,742 [64,568–69,838] | input 3,350,494 [3,297,092–3,390,974]；output 65,918 [63,196–70,591] |
| 模型调用次数 | 底层 API 请求未知；可见工具事件 445 | 请求未知；工具事件 474 | 请求未知；工具事件 477 |
| 人工干预次数 | 总次数未独立测量；已知共同环境修订单列 | 同左 | 同左 |
| 故障恢复表现 | 两初始弃跑之一保留；新版本为新 run，不是自动恢复 | 两初始弃跑之一保留；新版本为新 run，不是自动恢复 | 未注入同类 C 故障；单 Code 不提供内部轮次原生 resume |
| 开发与封装成本 | 初始 wrapper/config 12/21 行；现 1.0.2 包 15,837 bytes；人力未知 | 初始 12/23 行；现包 16,829 bytes；人力未知 | 初始 59/40 行；现包 19,205 bytes；另需 SDK/Zod 与构建，人力未知 |
| 通用治理代码 | 自定义日志、进程等待、角色/状态/循环 | 同 Original，宿主另提供 Skill 入口 | 增加原生 Run/EXE/process/schema；共享 Harness 没有删除 |
| 自定义 Adapter | 12 行 CLI launcher；共享 Codex 适配另计 | 12 行脚本 launcher；共享 Codex 适配另计 | 59 行：56 行 process/schema adapter + 3 行 Code 导出；仍需资源桥接 |
| 安装与消费成本 | 新 consumer 真归档安装；C 独立冷安装/用户学习时间未测 | 同左；C 自动发现未测 | 新 consumer 真归档安装；依赖更多，C 独立冷安装/学习时间未测 |
| 复用成本 | Field Notes 1 次、原 19+新 4 全通过，执行 1,549.7s | 同任务 1 次全通过，执行 2,154.7s | 同任务 1 次全通过，执行 1,526.5s |
| 扩展性限制 | 角色/验收修改仍需作者实现；跨域收益未测 | 可携完整代码；宿主支持仍有条件 | 可保留任意资源 Harness，但内部观测/恢复非原生；组合和完整外部 Executor 未验证 |

| 正式样本 | 执行秒 | 评价 / correction | Agent 自报成功 | runtime 成功 | 内部 accepted | 外部功能 |
|---|---:|---:|---|---|---|---|
| Original-201 | 1,719.709 | 3 / 2（7 sessions） | true | true | false | 19/19 |
| Original-202 | 1,535.965 | 3 / 2（7 sessions） | true | true | false | 19/19 |
| Original-203 | 1,907.850 | 3 / 2（7 sessions） | true | true | false | 19/19 |
| Skill-201 | 1,665.430 | 3 / 2（7 sessions） | true | true | false | 19/19 |
| Skill-202 | 2,021.495 | 3 / 2（7 sessions） | true | true | false | 19/19 |
| Skill-203 | 1,662.528 | 3 / 2（7 sessions） | true | true | false | 19/19 |
| Loom-201 | 1,712.679 | 3 / 2（7 sessions） | true | true | false | 19/19 |
| Loom-202 | 1,920.448 | 3 / 2（7 sessions） | true | true | false | 19/19 |
| Loom-203 | 1,595.926 | 3 / 2（7 sessions） | true | true | false | 19/19 |

上表 wrapper/config 为初始 1.0.0 的物理行统计，与第 9 节同口径，不是开发工时；包体为现行 1.0.2，不能混为同一次构建测量。初始三组成功包装自动流程分别 150/146/1,207ms，未含学习、编写、调试和候选修订。九例 phases.jsonl 已逐项确认各 3 次评价、2 次 correction，总计 63 个完成 sessions；不能只从会话数推断迭代。每组 21/21 会话的 usage 完整可见；cached input 均值分别为 3,220,651 / 3,319,381 / 3,116,587，已包含在 input 中，不再相加。底层请求数、费用和完整人力投入未知。

九例最终内部 professional/usability 都是 null，accepted=false；生成 Agent 自报均为 true、runtime 均成功、外验均 19/19。这四种状态不能合并。内部请求补充的主要共同内容是浏览器编辑、组合筛选和真实 CSV 下载证据。父 capture 只提供创建、超载、刷新及桌面/移动截图，内部还报告了少量草稿丢失、提示或布局问题。外部验收实际执行更多固定交互，因而可以出现内部证据不够、外验通过的组合。null 不算零分；内部未接受不自动等于功能失败，外验通过也不抹去内部发现或代表所有 UI 问题解决。内部 visual 分数 Original 为 5/4.75/4.75、Skill 为 4.75/5/4.75、Loom 为 5/5/4.5，与独立盲评分开保留。

外部主观评审采用 `blind-v2`，保留原 executable bits、公开 TASK.md 依赖并说明中性省略内容。旧 blind 的副本曾丢失执行位，早期修订又遗漏 TASK；原评分和成本只留档，不与新版混合。九份新版 C 评审均可评价，critical/major 为 0；Original/Skill/Loom 分别记录 9/8/9 项 minor，条目数不是独立缺陷发生率。

视觉分差有具体依据：Original-203 和 Skill-201 获 5 分，评审强调桌面容量层级、成员超载与空闲同时可读、移动行对齐和反馈清楚；Loom-203 的规划次级信息仅 11–12px、Original-201 的移动任务行过高、Skill-203 的剩余工时标签较小，则得到 4 分。功能与可用性仍有共同问题，例如切换编辑丢失未保存草稿、导出整周的范围提示不清；Original 部分样本在存储读取失败时仍显示全部工时可用。这些是评审基于截图和源码的具体发现，部分不在固定 19 项合同内，不自动成为新的外验失败。

评审仍使用同模型的新 session，获得匿名产物及外部功能结果，后者可能锚定评分；它不向生成 Agent 反馈，也不自行执行产品测试。单评审、每组三个产物、两个截图状态不足以建立稳定视觉优势。相同 Harness、任务和环境仍会产生模型生成差异，不能将这些细小分差归因于封装格式。

### 6.7 Loom 实际解决了什么问题

我观察到的承载能力是：无需修改框架，也无需把三角色强行改成 Workflow，完整专业 Harness、知识、schema 和资源可以作为一个 Loom 包运行。Compiler 给出统一构建边界，Kernel 给出统一任务身份、受管进程、技术状态和摘要结果；这是外层工程能力。作者仍须定义专业标准、实现角色与反馈、处理浏览器环境、判断证据是否足够并设计适当门槛；产品目录留档由实验控制器承担。

本例没有删除共享 Harness 的治理代码，没有把内部七个 session 原生化，也没有验证任意角色中断恢复。因此不能宣称 Loom 自动减少了全部重复工程或自动保证专业成功。Original 和完整 Skill 能运行同样的专业机制；Loom 为统一外层契约增加了 schema、adapter、依赖和构建成本。完整结果中三组固定功能通过率相同，Loom 未显示主观专业质量优势；执行时间范围重叠，Loom 均值处于另两组之间。Loom 的本次平均 input/output 较低是观测事实，但模型生成、缓存及共享主机负载限制归因，不能据三次样本称为稳定封装效率优势。

复用三组都只给同一已构建包传入新的共同 taskText，没有为复用修改角色提示或内部源码；新产品可以实现新增需求。但实际提示包含新任务，需求编写和人力成本未知，不能称零提示、零成本迁移。C reuse 同样使用 1.0.2；冻结文案残留“1.0.0 archive”已公开解释，实际版本由归档和调用证据确认。复用没有独立主观盲评。

### 6.8 Case C Conclusion

我确认三种完整封装都承载了本轮有界规划、生成、评价与修正过程，九个新 cohort 产物均通过外部 19 项检查，九份新版盲评完成。Loom 的直接价值是统一构建和外层执行契约；本例没有证明它提升最终专业质量、稳定可靠性或效率，也没有验证原生软件目录交付。内部九次未接受与外部全部通过揭示的是证据覆盖和验收责任的差别，不能被一项笼统成功率掩盖。完整 Skill 和 Original 能承载同一专业机制；三者的差异应限于已经观察的契约、治理、依赖和消费成本。

## 7. Capability Representation Matrix

Native 指由标准机制/宿主/Kernel 直接承担；Encapsulated 指包内自定义实现；Adapted 指桥接；Restricted 指已知受限；Unsupported 指所述原生接口不存在；Unverified 指本轮未验证。这里评价机制承担位置，不把它当质量等级。

| 专业机制 | Original | Skill | Loom |
|---|---|---|---|
| 知识、角色、业务规则、rubric | Encapsulated | Encapsulated | Encapsulated |
| A 真实并行、Git clone、所有权、冲突修复 | Encapsulated | Encapsulated | Encapsulated + process Adapted |
| A 容器隔离、去中心无限持续循环 | Unverified | Unverified | Unverified；不是本轮规模 |
| B initializer/feature/progress/Git/fresh context | Encapsulated | Encapsulated | Encapsulated |
| B 已完成阶段略过 | Encapsulated checkpoint | Encapsulated checkpoint | Native step.commit + phase Adapted |
| B 未提交工作的语义恢复 | Encapsulated | Encapsulated | Encapsulated + Restricted；无 exactly-once |
| C 三角色、JSON 交接、反馈/终止 | Encapsulated | Encapsulated | Encapsulated |
| C 浏览器、视觉与专业评价 | Encapsulated + Adapted | Encapsulated + Adapted | Encapsulated + Adapted |
| 机器输入/输出合同 | Encapsulated，较薄 | Encapsulated，较薄 | Native schema + adapter |
| Run/EXE/history/Outcome | 自定义日志 | 自定义日志 + Host | Native；内部会话可见性 Restricted |
| 显式 Skill 加载 | 不适用 | Native Host；实测显式调用 | 本轮专业路径未用原生 Agent Skill |
| 原生嵌套/并行/循环 Workflow | 无共同 DSL 要求 | 无共同 DSL 要求 | Unsupported；Code 可 Encapsulated |
| 原生跨 Loom child Run | Unverified | Unverified | Unsupported；外部组合 Unverified |
| 无 Kernel 执行当前 A Code | 不适用 | 不适用 | Adapted：有限 Context 实测 |
| 完整跨 runtime、跨平台、长期维护 | Unverified | Unverified | Unverified |

结论是：三个**本轮重建范围内**的专业体系都能在不修改框架下承载并执行。没有因 Loom 强制改成单 Agent 或丢掉 Git/反馈机制；同时，不能把缩规模、父层浏览器和自定义桥接说成完整复现原作者体系或原生 Kernel 支持。

## 8. Outcome Quality & Execution Performance

以下正式每格 n=3；时间为秒，均值 [最小–最大]。Token 为每次专业运行均值，B 的 ≥ 表示不完整会话日志的已观察下界；其完整均值未知。工具事件数按组累加，不是模型 API 请求数。

| Case/组 | n | 外验通过 | 执行秒 | input / output tokens 均值 | session 启动/完成 | 工具事件 |
| --- | --- | --- | --- | --- | --- | --- |
| A/Original | 3 | 3/3 | 469.7 [417.6–516.4] | 1,112,812 / 23,298 | 9/9 | 201 |
| A/Skill | 3 | 3/3 | 446 [398.1–483.8] | 1,150,917 / 22,754 | 9/9 | 206 |
| A/Loom | 3 | 3/3 | 463.4 [427.6–488.8] | 1,015,985 / 22,847 | 9/9 | 187 |
| B/Original | 3 | 3/3 | 1,543.5 [1,408.8–1,740.4] | ≥3,255,244 / ≥54,374 | 15/12 | ≥413 |
| B/Skill | 3 | 3/3 | 1,370.7 [1,313.4–1,405.3] | ≥3,425,967 / ≥51,910 | 15/12 | ≥433 |
| B/Loom | 3 | 3/3 | 1,610.7 [1,283.9–1,832.2] | ≥3,553,366 / ≥54,911 | 15/12 | ≥425 |
| C/Original | 3 | 3/3 | 1,721.2 [1,536–1,907.9] | 3,457,083 / 69,404 | 21/21 | 445 |
| C/Skill | 3 | 3/3 | 1,783.2 [1,662.5–2,021.5] | 3,557,147 / 67,742 | 21/21 | 474 |
| C/Loom | 3 | 3/3 | 1,743 [1,595.9–1,920.4] | 3,350,494 / 65,918 | 21/21 | 477 |

| Case | 正式 n | Agent 自报 true | Runtime 成功 | 内部接受 | 独立功能通过 |
| --- | --- | --- | --- | --- | --- |
| A | 9 | 0/9 | 9/9 | 9/9 | 9/9 |
| B | 9 | 9/9 | 9/9 | 9/9 | 9/9 |
| C | 9 | 9/9 | 9/9 | 0/9 | 9/9 |

A 的自报 false 来自受限 Git 索引操作，父 Harness 完成事务；B 的运行成功包括真实中断后的恢复；C 的内部拒绝主要是交互证据不足，外部固定交互覆盖更多。A/B 的“内部接受”指生成产品自测 exit 0，C 指内部 Reviewer accepted=true，三者不能当作同一种主观评分。没有观察到自报/内部肯定成功而明确外验失败的样本，但这一有限事实不是零错误保证。

独立主观质量使用各案例表列出的完整维度和有效 n，不混成一个跨领域总分，也不拿内部评分代替外部评价。评分者列出的 minor 是审评发现，不能当成实测故障发生率或已穷尽的缺陷清单。各 run 的时间、token 范围和原始结果均保留。

27 份最终评审共列 55 条 minor、1 条 observation，findings 的 critical/major 均为 0，独立 critical_defects 列表也为 0；两种列表不相加。不同产品可能出现同类问题，55 不是独立缺陷种类数，也不是完整无缺陷保证。

时间从能力入口实际执行至退出；端到端另含外部验收。共享机器并发、模型输出长度、缓存、生成测试量和纠正轮次都可能影响耗时。session 外时间还含 Git、浏览器、测试，不能称纯 Kernel 开销。每组 n=3 的描述性均值和范围不能支持显著性或稳定赢家。

保留的失败与修订：初始 C Original/Skill 因内部 Python/JXA/WebKit/浏览器反复异常而中止，分别耗时 3,152.253/1,742.921 秒，完成/启动会话 6/7、4/5；已观察 input 至少 9,242,471/5,221,393，output 至少 101,277/63,512。不能把中止会话缺失用量填零。另有一个换队列时 55ms 左右就停止的 reuse dispatch，没有模型启动，属于行政转换而非第三个专业失败。

外部浏览器测量先后修复 SVG MIME 和异步保存等待：HTTP 200 不能证明 SVG 已渲染，点击返回也不能证明 localStorage 提交完成。新测试保留原业务断言、只等待相同后置条件，错误预期负对照仍失败。两个中止产品的后续诊断均 19/19，但它们没有完整正式运行/独立盲评，不能补入成功样本。最终 C 三组统一换 Opera 和父层 Node 浏览器执行，未降低包内 Agent sandbox。

独立盲评也保留测量修订：首轮只读副本统一 chmod 0444，抹去原 init.sh 的执行位；24 份已完成评审中四份提到受影响权限，一份将其列为 minor。不能推定具体扣分量。随后又确认一个产品测试引用了被排除的公开 TASK.md；权限修正版已启动的 6 份评价自然结束并单独留档。最终统一保留公开任务合同、去写但保留执行位、说明其余快照移除项，对同一批最终产品全量重评。旧 24 份和中间 6 份不删除、不池化、不反馈生成器，最终表只用统一修正版。这增加评价成本，不是产品或包装格式的缺陷。

## 9. Packaging & Development Economics

初始同源 main/agent/visual 为 227 物理行、23,684 bytes，知识/rubric 为 130 行、13,802 bytes，共同代码只写一份，九份副本不算九次开发。C 1.0.2 的共同环境/截图修订另存，不能声称最终九包仍逐字相同。

| 已测项目 | Original | Skill | Loom |
|---|---:|---:|---:|
| A 1.0.0 tgz bytes | 15,204 | 16,207 | 18,363 |
| B 1.0.0 tgz bytes | 15,267 | 16,292 | 18,543 |
| C 1.0.2 tgz bytes | 15,837 | 16,829 | 19,205 |
| 每包文件数 A/B/C | 8/8/8 | 10/10/10 | 14/14/14 |
| 初始 1.0.0 三包 wrapper 物理行合计 | 36 | 36 | 183 |
| 初始 1.0.0 三包配置物理行合计 | 57 | 63 | 118 |
| A/B/C 直接 npm runtime 依赖 | 0/0/1 | 0/0/1 | 2/2/3 |
| 初始入口检查/构建/打包流程合计 ms | 540 | 430 | 3,661 |

Loom 每包含 56 行 process/schema adapter，A/C 加 3 行 entry、B 加 9 行 Workflow；生成的 JS/d.ts/maps 不重复算手写代码。实验专用 Kernel controller 128 行单列，它用于观测和故障注入，不是消费者每包必写成本。B 的 skip 决策交给 Kernel，但共享 Harness 没有被删除，不能宣称总代码减少。

初始最后成功冻结脚本共 4,723ms，不含设计、学习、调试。实际摩擦包括依赖解析和宽泛 z.json() 在 Workflow 引发 TS2589，改具体 schema 后通过。没有可靠的人力、学习、维护、金额账本；不能用 LOC、包体或最终 build 时间推算净成本。共享包还含其他案例未用资源，属于实验控制，不代表最佳发布包体。

## 10. Distribution & Consumer Experience

三种格式都交付真实 tgz、README、依赖和命令。Original 安装后 `node bin/run.mjs --input input.json`；Skill 解压至项目 `.agents/skills`，读取 SKILL.md 后运行 `scripts/run.mjs`；Loom 安装相应能力/CLI，提交 run 并按 ID 查询 result。具体可执行参数和新目录复现命令保存在英文 README；安装、认证、Node/Git/Codex 及 C 浏览器仍是宿主条件。

初始九包和四框架归档复制到独立消费者，npm 报告 163 packages/7s；没有作者 symlink，96/96 文件匹配。C 1.0.2 独立消费者安装 6,955ms、32/32 文件匹配。这些是合并准备安装，不能拆成每组冷安装成本。

第二消费者只研究 A 代表包，每组新模型会话只知道已安装包和公开文档。安装由脚本预先完成；不是人类新手，也不是自主冷安装。

| 消费观察 | Original | Skill | Loom |
|---|---:|---:|---:|
| workspace-write 外层首次尝试 | 嵌套 Codex EPERM | 嵌套 Codex EPERM | loopback listen EPERM，无 Run |
| 新目录完整宿主配对，marker | 通过 | 通过 | 通过 |
| 配对安装 ms | 230 | 218，另解压 6 | 2,526 |
| 外层消费者全流程墙钟 s | 61.262 | 99.579 | 70.820 |
| 工具事件 | 14 | 18 | 10 |
| 包内调用修复 / 阅读实现排障 | 0 / 无 | 0 / 无 | 0 / 无 |

配对只改变外层权限，包内 workspace-write 与包不变。失败记录保留：Original/Skill 共四次包内初始化失败、无 completed turn；Loom 两次提交 listen 失败。成功的 Loom README 命令未传 `--env HOME`，不能把 HOME 当已证必需修复。较早 Loom 安装 75.180s 与配对 2.526s 受缓存/网络混杂，不能当固有惩罚。

三组在准备好环境后都可由陌生上下文模型首次使用。Loom 增加统一 run/result/history；Skill 有显式 `$` 能力入口，自动发现未测；Original 同步入口最薄。61–100 秒是外层全流程墙钟，包含工具和等待，不是纯模型推理时间；完整冷安装到专业任务交付的总成本未知。

## 11. Reusability & Extensibility

九次新任务复用全部完成，外部功能验收全部通过；每 Case/组 n=1，无独立主观复用盲评。

| Case/组 | 独立检查 | 执行秒 | 完成会话 | input / output tokens |
|---|---:|---:|---:|---:|
| A/Original | 29/29 | 488.1 | 3 | 1,062,971 / 24,324 |
| A/Skill | 29/29 | 528.5 | 3 | 1,337,289 / 23,652 |
| A/Loom | 29/29 | 497.7 | 3 | 1,154,941 / 24,096 |
| B/Original | 28/28 | 1,180.6 | 4 | 2,989,464 / 44,146 |
| B/Skill | 28/28 | 1,147.8 | 4 | 2,891,792 / 41,786 |
| B/Loom | 28/28 | 1,352.9 | 4 | 4,016,332 / 49,416 |
| C/Original | 23/23 | 1,549.7 | 7 | 2,933,118 / 61,764 |
| C/Skill | 23/23 | 2,154.7 | 7 | 3,495,136 / 75,685 |
| C/Loom | 23/23 | 1,526.5 | 7 | 3,681,037 / 59,946 |

合计 42 个完成会话，usage 字段完整；input 包含 cached，output 包含 reasoning。时间为新产品生成执行成本，不是重新封装成本，人力编写 taskText 的时间未测。

复用均从空项目生成新软件，调用同一已构建能力包，只更换共同 taskText；没有重写角色 Harness/adapter 或为 reuse 重打包。A 新增 CSV 查询，B 新增依赖/优先级 ready 队列，C 应用于 Field Notes 编辑计划并新增跨 ISO 年整周复制。它证明邻近任务复用，不是复用另一组产品，也不是零需求编写成本。C 冻结任务文案仍写旧“1.0.0 archive”，三组同样收到；实际正式和复用均为同一 1.0.2，归档/hash 证据优先，旧提示未倒改。

B reuse 三组 Agent 自报 false，因为内部看不到归档来源证据；外层确有安装证据，独立 28 项功能全过。A reuse 自报 false 的 Git 权限限制与正式相同。C reuse 无外部主观盲评；内部 Original accepted=true、professional 4.67/visual 4.75/usability null，Skill/Loom accepted=false、professional/usability null、visual 4.75。不能把 null 当 0、内部评分当外部结论或把正式盲评分数移给复用。

另外完成三类独立扩展：

| 扩展 | 实际结果 | 证据边界 |
|---|---|---|
| A 1.0.0→1.0.1，同身份升级、规则澄清、模型切换 | 每包 3 文件 +7/-3，入口/help 保持；Loom schema 示例/默认值通过；1 次 Sol 可用性 +3 组 smoke | marker 不触发 integrator，未验证新增规则专业效果、模型优劣或 provider 迁移 |
| A 1.1.0 增加 Reviewer、Bun 测试工具、6 项 Node 验收 | 每包 4 文件 +62/-4、wrapper 不变；12 个真实会话；三组原外验 23/23、新检查 6/6、Bun 自测通过 | **三组 Reviewer 都拒绝，exit 1；Loom Run failed。**入口/schema 稳定不等于行为兼容 |
| 无 Kernel 的有限外部 Executor | 独立消费者只装能力包/SDK及依赖；69 行 host 经公开 reader/schema 执行 A Code；9/9 确定性检查、92 文件匹配、1 次真实 marker，17.042s | 仅实际访问的 Context 子集；其余拒绝，环境继承不同；无 Workflow/Agent/恢复/治理等价，不是完整 runtime independence |

1.1.0 Reviewer 要求 SUM 在巨大有限数值先溢出再抵消时仍保留结果；冻结合同未明示补偿、精确或顺序无关求和。独立探针确认现象，但应分类为新增门槛解释争议/可能假阴性，不能称已确认的明示合同违约。没有修包、放松门槛或重跑掩盖。三组分别耗时 532.552/543.711/510.151s，新 Reviewer 约 71–87s；新增治理不必然提高交付质量。

跨能力组合没有实际完成，native child Run 当前未实现；外部 CLI/client 组合的潜力仍未验证。跨环境迁移、回滚、用户数据迁移、多年维护和净人力收益同样未知。

## 12. Value Attribution

| 贡献方 | 本轮真实贡献 |
|---|---|
| 专业知识与方法 | 模块边界、角色提示、Git 协作、进度交接、业务规则、测试与质量 rubric |
| Model | 编码、推理、集成修复、规划、评价；独立结果检验其产物 |
| Agent Host | 模型接入、工具调用、新会话/上下文、权限、usage 事件 |
| Custom Harness | 并发调度、Git、checkpoint、角色循环、交接校验、浏览器与专业门禁 |
| Skill | 专业说明、资源组织、显式宿主加载和完整 executable Harness 分发 |
| Loom Specification/SDK | 标准身份、入口、资源、依赖、schema 和作者合同 |
| Compiler | 定义/类型/依赖/声明/资源检查与可消费构建产物 |
| Kernel | Run/EXE/history/Outcome、边界校验、受管进程、B 持久阶段继续 |
| 自定义业务代码 | StreamQL、LedgerIssue、Weekcraft 的具体功能、状态与规则 |

A/C 的复杂专业流程主要由包内 Harness 提供，Loom 增加外层合同和治理；B 另有原生阶段 skip 的直接增量。没有证据把模型或共享专业方法产生的质量归给包装格式，也没有证明 Loom 的技术治理已提升本轮专业质量。

## 13. Core Product Value Assessment

评级只针对本轮范围；Not Differentiated 不等于无价值，Unvalidated 不等于不可能。置信度不是全产品评级。

| 核心价值 | 判断 | 支持证据 | 反面/限制 | 相对 Skill / Original | 置信度 |
|---|---|---|---|---|---|
| Capability Representation | Validated，限重建范围 | 三案例完整机制、实际产品、九种包装 | 原作者规模/长期能力未复现，原生 DSL 有限 | 两者同样承载；Loom 无专业机制独占 | 高（限定范围） |
| Capability Independence | Partially Validated | 独立安装、无作者路径依赖；有限无 Kernel Code | 仍需 SDK/Host/依赖；完整 runtime 未证 | 三组都有包级独立性；Loom 标准化更强 | 中 |
| Capability Ownership | Not Differentiated | 作者可改规则、代码、版本 | 未测法律权属/跨组织控制 | Skill/Original 同样可控制 | 高（未证差异） |
| Delivery Contract | Validated，机器合同 | 身份/schema/资源/边界/Outcome 实测 | accepted=false 合法；schema 稳定不保行为兼容 | Loom 统一强制；两者可自加等价合同 | 高 |
| Outcome Assurance | Partially Validated | 可承载测试与门禁，边界可强制 | 无增量质量证据；新增 Reviewer 可能假阴性；产品目录未走命名输出 | 专业验收同源，非 Loom 独占 | 中（机制）/低（效果） |
| Execution Governance | Validated，通用范围 | 同 Run 恢复、阶段记录、process/history | 内部会话需额外日志，副作用无 exactly-once | 两者可自建；Loom 原生统一是增量 | 高 |
| Execution Flexibility | Partially Validated | Code 携 Harness，A/C 不强用 Workflow，模型可切 | imports/Context、flat DSL、adapter 扩展面受限 | 不比自由脚本更自由 | 中 |
| Capability Distribution | Validated，本地 | 真实归档、安装、升级 | 无 registry 发布、跨机器/供应链验证 | 三组都能；Loom 增元数据也增构建依赖 | 高（本地） |
| Capability Consumption | Partially Validated | prepared-install 新消费者首调成功 | 单样本 marker；受限宿主均失败，冷安装未知 | Loom run/result；Skill 显式入口；Original 薄 | 中 |
| Capability Reusability | Partially Validated | 九次新任务，同包无重封装，全功能通过 | 每组一次、邻近领域、未测人工成本 | 三组同样成功，未证净复用优势 | 中 |
| Capability Composability | Unvalidated | 单入口和 schema 是基础 | 无真实跨能力组合，原生 child Run 未实现 | 两者脚本也可潜在组合，无增量实证 | 高（证据缺口） |
| Capability Extensibility | Partially Validated | 角色/工具/门禁/版本/模型真实扩展 | 新门禁三组阻断交付，行为兼容未证 | 三组均可扩展，Loom 标准外层有额外约束 | 中 |
| Capability Assetization | Partially Validated | 知识/代码/合同随版本交付，可重复安装 | 长期维护、规模经济、商业生态未知 | Skill/Original 也可资产化，增量经济未证 | 中低 |

未将整体 Outcome Assurance 判为 Contradicted，因为局部边界保证真实存在；但“多一个 Reviewer 就更能保证交付”“schema 不变就行为兼容”这两个较强命题受到本轮直接反证。

## 14. What Interloom Does Well

它保留作者实现自由，允许完整 Custom Harness，通过 Code/资源路径交付复杂能力；不要求所有方法改写为统一 Agent/Workflow。公共身份、schema、资源和构建检查建立了明确的能力边界。Kernel 的运行历史和阶段继续是真实实现，不是设计图。B 显示通用阶段记录可以与专业 feature/progress 共存，责任划分合理。归档能离开作者源码树被安装和使用。

这些工程价值成立，但尚未证明总体成本低于成熟 Skill/Host 或专用 Harness。

## 15. What Interloom Does Poorly

复杂 Harness 内部的角色、用量和验收仍需双套日志，Kernel 的治理深度有限。技术完成与专业通过容易被消费者混淆；包能返回失败值并不等于框架会解释专业质量。包装实测增加 adapter、配置、依赖和构建，尚无维护节省量化证据。

宿主兼容条件没有因打包自动消失，实际发生嵌套进程、监听和浏览器问题。flat Workflow、Code/Agent 同 Run resume、公共外部 Agent adapter 与跨 Loom 接口存在明确边界。规范完整跨 runtime 互操作未证；CLI publish/Desktop/remote 不能作为现有优势。类型/依赖诊断和构建替换行为有摩擦，但不能把未承诺原子性直接说成合同违约。

分享、代码所有权、复用和内部扩展三组都能做；“只有 Loom 才能把专业能力资产化”不受支持。最重要的不足是，当前还没有证明上述标准化的收益足以持续抵偿其额外负担。

## 16. Strategic Recommendations

下表是后续建议，不是已实施功能，也不授权修改本轮冻结框架。

| 优先级/类别 | 建议及对应证据 | 预期价值与不投入影响 | 更简单替代 |
|---|---|---|---|
| P0 产品价值强化 | 明确 Host 兼容矩阵/最小 preflight；实际 EPERM、browser 路径、重复失败说明环境接线重要 | 快速定位进程/监听/浏览器条件；否则用户继续无效重试、误判能力失败 | 先写一页实测条件和两个命令示例；不先造安装平台或默认放大权限 |
| P0 产品价值强化 | 清晰展示技术结束、交付、专业接受和证据缺口；C 与 1.1.0 gate 有直接反例 | 防止虚假完成感和未经约定的质量门槛；否则统一状态反而误导 | 当前 outcome/summary 示例和展示约定；无需内置通用专业评分 |
| P0 产品价值强化 | 固化最小完整 Harness 示例，说明 process/exit/output/step.commit 边界 | 保留成熟专业方法并减少接线试错；否则作者重写 Harness 或误归因 | 文档/模板先行，不新增多 Agent DSL |
| P1 产品价值强化 | 验证可选业务事件/子活动关联；目前内部 session/token 不自动可见 | 减少双日志排障；否则复杂能力能运行但难统一治理 | 先约定带 Run ID 的 JSONL 附件，实测再定公共 API |
| P1 产品价值强化 | 在真实半写/提交边界扩大恢复实验，再决定 API | 明确作者幂等责任；否则将 durable step 误当 exactly-once | 故障示例与现有应用 checkpoint；不提前建设通用事务引擎 |
| P1 已知行为改进/缺陷候选 | 改善依赖、具体 schema 类型诊断；评估构建替换中失败保护 | 降低已观察接线摩擦；否则继续重复排查 | 具体 schema 模板、独立 output 路径；先确认原子性需求再实现 |
| P2 未来探索 | 两项自然关联能力的组合和第二 Executor 实验 | 验证规范独立价值/失败传播；不做则相关产品主张继续未证 | 先用外部 CLI/client 组合和有限 reader/schema 适配 |
| P2 未来探索 | 真实消费者、另一机器、两次需求升级的成本账本 | 判断共享治理能否抵偿包装，检验规模经济；不做则资产化经济只是推演 | 一个能力的小规模长期观察，不先建设市场平台 |

自然语言驱动 Loom 开发值得小范围探索，但本轮开发由熟悉源码的 Agent 完成，没有自然语言作者 UX 或新手成功率对照；不应先将它变成核心竞争力主张。模型变强后，身份、边界、审计、恢复和环境契约仍有价值；固定角色/繁复 sprint 脚手架是否仍有益必须重测。

选择场景的建议如下，属于依据实验的决策推演，未做额外用户研究：

| 优先考虑 | 适用条件 | 本轮依据 |
|---|---|---|
| Loom | 多个能力需要共同输入/输出边界、持久运行历史、统一查询或已提交阶段继续 | 标准接口与 B 原生恢复有实证；须接受额外包装及宿主成本 |
| 完整 Skill | 已有成熟 Agent Host，主要通过对话/显式能力入口消费，附带脚本已能完成专业治理 | 相同复杂任务和复用成功，包装较薄；自动发现收益尚未测 |
| Original Custom Harness | 专业方法仍快速变化，已有专用部署/协调系统，统一跨能力合同暂时没有需求 | 完整机制可独立分发，接线最少；统一治理需自行承担 |

规模化复用经济目前只是假设：更多消费者能否摊薄 Loom 的接线、运行和维护成本，要用持续成本账本验证，不能由九次复用成功直接推出。

不建议把所有专业并发、视觉标准、领域 Reviewer 内置 Kernel，也不建议以更多 DSL、Agent 层级或评分系统作为本轮结论。应停止宣称未经验证的自动质量提升、完整 runtime independence 和净维护节省。

## 17. Limitations & Unresolved Questions

1. 每格 n=3、单模型家族、单机器，没有统计功效或长期稳定性结论；原作者规模、容器隔离和持续自治被缩减。
2. 共享 Harness 控制了专业知识，却可能压低各生态原生最佳实践的优势。Skill 正式组直接调用脚本，自动发现、成熟宿主原生编排未测。
3. 相同模型的全新会话提供职责/上下文独立，不是独立模型家族或人类盲审。评审读取脱敏源码/测试、外验结果及 C 截图，不重跑产品；外验结果可能形成锚定。主观评分离散、存在判断波动；没有评分者间一致性研究。
4. C 父层内部 capture 覆盖有限，无法等同原文章评价者自由交互。外部测试更完整但没有反馈生成器；两者证据范围不同。浏览器、异步等待和只读副本修订均保留，仍影响绝对成本解释。
5. B 真实终止发生在 advanced 早期，通常尚在读文件；验证的是进程消失、跨会话延续和已提交阶段略过，不是任意半写、回滚或 exactly-once。
6. A 集成器受 Git sandbox 限制，内容修复由模型完成，stage/commit 由父 Harness 进行；不能称 Agent 独自完成全部 Git 事务。
7. 用量是 CLI 报告且包含上下文重复、缓存子集；被终止会话缺失，B 和初始中止只有已观察下界。底层 API 请求、金额、精确 snapshot、完整人类/开发干预、学习和维护成本未知。
8. prepared-install 第二消费者、marker 和单次邻近任务复用，不能证明陌生人冷安装、跨组织采用、跨领域迁移或规模经济。
9. 1.1.0 说明验收演进可能破坏行为兼容；没有通过删掉不利样本证明升级成功。无 Kernel 探针只是有限接口，不是完整替代 Executor。
10. 跨能力组合、remote、公开发布、完整原生 Agent 专业路径、跨平台、多 Node、用户数据迁移、回滚和长期维护未完成。下一轮最值得做的是小范围真实消费者/持续升级成本实验，再做自然跨能力组合；不是扩大本轮角色数量。

## 18. Final Strategic Conclusion

**第一，能否完整封装为独立、分享、复用的 Loom Package？** 对本轮定义的三个缩规模专业体系，可以：真实构建、独立安装、模型执行和新任务复用均有证据，无需修改框架。对原作者全规模实践、任意专业体系或任意 runtime，尚未验证。

**第二，相比 Original 和 Skill 是否有工程价值？** 有。统一机器合同、Compiler 检查、Run/history 和 B 的原生阶段恢复是实际增量；完整 Skill/CLI 已能承载同一方法，Loom 的净开发、消费、维护收益仍未证。

**第三，是否有专业质量、可靠性或效率优势？** 本轮没有证明。可说明 Loom 在当前样本中保持了功能成果和复杂机制，但不能从相同完成率、少量评分/时间差推出更强质量或更高效率。更强“等效/非劣”统计结论同样没有建立。

**第四，优势来自哪里？** 身份与边界来自 Specification/SDK，交付前检查来自 Compiler，运行事实和阶段继续来自 Kernel；专业协作、知识、测试与反馈主要来自 Custom Harness、作者、模型和 Codex Host。不能把被承载的价值归给框架。

**第五，是否有通用载体潜力？** 有，Code 携完整 Harness、Workflow 可选、标准外层合同是合理方向。潜力成立于责任划分和局部执行证据，尚不是跨环境互操作、生态采用或规模经济的证明。

**第六，应坚持、强化、放弃什么？** 坚持 Outcome-driven、Loom-first、简单入口与实现自由；强化可消费契约、宿主诊断、结果语义、真实运行观测和有边界的恢复；放弃“封装即差异化”“更多 Agent/Reviewer 必然更好”“Skill 只是提示词”的叙述。让下一轮实际成本与交付证据决定抽象，而不是让抽象数量决定产品方向。

完整交付位于 `experiments/professional-capability-v2/`：research 原始资料与重建差异，audit 源码/环境/测试，cases 九实现，distribution 与 amendments 版本归档，consumption 独立消费者，results JSON/CSV/产品/模型日志，evaluation 独立验收及三阶段盲评留档，evolution/external-executor 扩展证据，reports 对比与最终报告。文件链接只作补充，以上正文包含战略讨论所需的主要事实、机制和边界。

交付核验：12 个当前/基线能力归档、128 个安装文件及 60 份共享资源匹配；框架 tracked staged/unstaged diff 均为空。仅扫描 V2 已保存日志/提示的秘密模式检查无命中，没有读取凭据文件。38 份产品与中止快照的 Git 历史已导出并验证 bundle，仅移除复制品中的嵌套 .git，原执行仓库保留。归档前已核验复制品索引；归档后复查只将已移除索引标为不可核实，原 workspace、父提交及 bundle 证据仍在，不把这种保存形式变化当专业机制失败。
