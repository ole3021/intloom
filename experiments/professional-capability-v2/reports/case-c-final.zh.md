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
