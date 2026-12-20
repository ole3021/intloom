> 历史方法合并稿。最终结果以 [final-report.zh.md](final-report.zh.md) 为准；下文保留的阶段性状态不代表当前最终结论。

## 4. Case A：并行专业软件工程

### 4.1 原作者方法、公开实现与本轮重建

Anthropic 的编译器实验采用 bare Git 上游、各自独立的容器克隆、任务认领文件与持续启动的新会话。Agent 通过 Git 同步、合并和处理冲突，原文明确没有一个负责调度的 Agent；测试反馈、进度记录、已知正确的编译器参照与专业分工共同支撑并行开发。公开仓库展示了编译器代码和工作痕迹，但本轮没有取得并原样运行一个完整、可复现的原作者调度包。因此这里的 Original 指 **Reconstructed Original Implementation**，不是原作软件或原作 Harness 的直接运行。[原文](https://www.anthropic.com/research/building-c-compiler) · [公开仓库](https://github.com/anthropics/claudes-c-compiler)

本轮保留真实并行编码、独立 Git 状态、合并冲突和新上下文集成，将规模收敛为两个固定模块开发者加一个集成者。任务分配由确定性父 Harness 决定，整合由专门模型会话执行。这是**有限、中心化分工和人为冲突注入**，不等于原作者去中心化、多 Agent、大规模持续循环。Git 克隆和 Codex workspace-write 也不等同于原作的容器隔离。

### 4.2 工程任务合同

交付 StreamQL：`parse(query)` 解析器、`execute(query, rows)` 查询引擎和真实进程 CLI。语法限定为 SELECT 投影或 COUNT/SUM、FROM data、AND 连接的 WHERE、稳定 ORDER BY 和 LIMIT；不含 OR、JOIN 或任意 JavaScript 执行。固定 AST、错误码、缺失值视为 null、混合类型拒绝、空集合聚合及输入不可变性，构成两个模块的公共接缝。

CLI 成功只向 stdout 输出 JSON 数组，失败向 stderr 输出结构化错误并返回非零状态；交付物须有英文 README 和解析器、引擎、CLI 回归测试。复用任务换成库存分析项目，给同一能力包传入 CSV 输入模式要求，保留原 JSON 行为；不是复制另一组生成的引擎。[冻结合同](../evaluation/task-specifications.md) · [复用合同](../evaluation/reuse-specifications.json)

### 4.3 三种封装的真实架构

三组分发同一专业 Harness、任务文档与 rubric，分别安装到独立消费者，运行使用独立项目和日志。Original 的 `bin/run.mjs` 启动 Node Harness 并等待结束；Skill 包含完整 `SKILL.md`、说明、引用和 `scripts/run.mjs`，脚本调用同一 Harness。正式 Skill 样本走完整脚本入口；实际宿主加载 Skill 的消费者研究另行记录，不能把正式脚本运行称为自动发现能力验证。

三例真实会话统一请求 `gpt-6.2-astra`、`xhigh`，使用已有 ChatGPT 订阅认证的 Codex CLI；每次调用保存提示、事件和使用量。请求型号不等于可知精确供应商 snapshot，完成会话数也不等于底层模型请求数。这些共同条件不靠封装名称推断。

Loom A 为一个 Code 入口，资源随归档携带，模型角色仍由资源中的 Node 程序启动。以下是实际声明字段节选，不是另造的伪接口：

```json
{
  "schemaVersion": "0.6",
  "requireWorkDir": true,
  "resources": ["./README.md", "./resources/harness"],
  "entry": {"module":"./src/main.js","export":"default","kind":"code"},
  "inputSchema": {"module":"./src/main.js","export":"inputSchema"}
}
```

其作者入口只有导出适配器；适配器用包自身位置定位专业资源，通过 Kernel 的受管进程能力运行：

```ts
import { invocation } from './adapter.js';
export { inputSchema } from './adapter.js';
export default invocation();
```

```ts
const script = fileURLToPath(new URL('../resources/harness/main.mjs', import.meta.url));
const args = [script, '--input', inputFile];
if (phase) args.push('--phase', phase);
const receipt = await context.process.run({
  command: process.execPath,
  args,
  cwd: input.workspace,
  maxOutputBytes: 1024 * 1024,
});
```

公共输入含 caseId、绝对 workspace/logs、模型与 effort、Git 授权标志，可附 taskText。Code 用 schema 约束输入/输出，将输入写入 Run 临时目录；非正常退出、非零退出码、输出截断或缺少结果会报错，成功时解析 stdout 最后一行 JSON。Kernel 提供 Run、执行记录和进程回执；专业分工、Git 操作、提示词与测试仍归自定义资源负责，不是 Kernel 原生多 Agent 算法。[A 声明](../cases/parallel-agent-engineering/loom/dist/loom.json) · [适配器](../cases/parallel-agent-engineering/loom/src/adapter.ts)

### 4.4 角色、状态与错误处理

父 Harness 建立本地 bare 上游，给 parser 和 runtime 各建独立 clone/分支，真实并行启动两个 Codex 会话。parser 负责解析器，runtime 负责引擎和 CLI。两者被明确要求改写同一行 feature-registry.json，从而制造可观测的 Git 接缝。`.v2/locks` 记录固定角色的认领/释放，不是 Agent 自主竞争任务的分布式锁。

父层提交并推送两支后依次合并，使用 Git 的 unmerged 文件列表确认实际冲突。没有冲突路径的其他合并错误直接失败，不能假称“已处理冲突”。新 integrator 会话读取当前工程，解决冲突、补跨模块测试和 README；父层记录集成提交并运行生成的测试。模型启动失败、进程错误和专业测试失败是不同事实；返回了结果 JSON 不代表测试全过。

首次 A 三组的 `delivery.agentReportedSuccess` 均为 `false`：nested Codex 的 workspace-write 保护 `.git`，Integrator 无法通过 `git add` 写入索引/`index.lock`。三者已解决工作树 `feature-registry.json` 的内容冲突，但在各自会话结束时 Git 索引仍显示 unmerged；随后由既定父 Harness 统一执行 `git add` 和集成 commit，最终各通过外部验收 23/23。不能将这写成 Agent 自行提交或推送，也不能仅凭该自报 `false` 判为专业成果失败。这进一步限定了与原作者 worker 自治 Git 的差异：本轮模型负责内容整合，父层负责 Git 事务；该适配属于三组共享 Harness，不是 Loom 独有能力。此处只描述首次三个样本，完整次数由最终统计另列。[Original 记录](../results/formal-A-original-01/trial.json) · [Skill 记录](../results/formal-A-skill-01/trial.json) · [Loom 记录](../results/formal-A-loom-01/trial.json)

### 4.5 验收责任与解释边界

生成模型负责实现及自测；父 Harness 负责协作顺序、Git 证据和测试调用；外部验收使用冻结黑盒合同检查最终产物，并不把失败明细送回正式 Agent。独立盲评另看 API、模块组织、README 与测试质量。Loom 的执行成功、模型自报成功、自测通过与外部验收必须分别报告。

本例检验有界模块协作能否被完整封装、分发和运行，不检验长期任务自主发现、任意 worker 崩溃恢复、编译器级规模或各生态最优并行实践。运行数据与对照表由总报告另行填入，方法描述不预判赢家。

## 5. Case B：长运行增量开发与阶段恢复

### 5.1 原作者方法、公开实现与本轮重建

原文针对上下文耗尽后失忆、一次做太多与过早宣告完成：Initializer 建立功能清单、启动方式和进度记录；后续新会话先恢复现场、验证已有功能，再完成小步增量并留下可继续状态。角色差异主要来自提示，而不是两套底层工具。公开 Python/Claude SDK demo 每轮创建新客户端，以功能文件是否存在决定初始化或续作，支持用原项目目录重启；默认循环并没有一个独立专业验收成功即停止的终结门。[原文](https://www.anthropic.com/research/effective-harnesses-for-long-running-agents) · [公开 agent.py](https://raw.githubusercontent.com/anthropics/claude-quickstarts/main/autonomous-coding/agent.py)

本轮独立重写为 Node/Codex 的四阶段有限流程，交付 CLI 产品，采用真实进程级用户流程替代原例的浏览器交互；没有声称运行公开 demo，也没有把数个阶段等同于数百功能的长时自主项目。

### 5.2 工程任务合同

LedgerIssue 每次操作均从新 OS 进程执行 `node src/cli.mjs --store FILE --request JSON`，输出固定成功/失败信封。JSON 存储须持久化、原子替换，非法请求或导入不能破坏旧状态；ID 单调增长且删除后不可复用。功能涵盖增删改查、组合筛选、优先级、依赖环检测、blocked 状态、完成/重新打开约束和整体校验后的导入导出。

开发过程还须留下初始全为 failing 的结构化 feature-list、progress 和可恢复交接。复用输入追加 release-readiness 的 ready 队列，按依赖和优先级产生只读结果；原合同继续有效。[任务与语义](../evaluation/task-specifications.md)

### 5.3 三组流程与 Loom 原生边界

Original/Skill 的完整脚本顺序执行 initializer、foundation、advanced、hardening。每阶段开启新模型上下文，成功返回并完成授权 Git 提交后写 `.v2/checkpoints/<phase>.json`；再次从完整入口启动时，自定义代码跳过已有 checkpoint。阶段完成文件是程序的阶段凭据，不是所有业务功能已通过的证明。

Loom B 则把相同四阶段映射为四个 flat Workflow Step；每步还是 Code 调用同一 Harness 的 `--phase`。实际入口如下：

```ts
export default workflow(inputSchema)
  .step('initializer', { exec: invocation('initializer'), input: { transform: (_, step) => step.input } })
  .step('foundation', { exec: invocation('foundation'), input: { transform: (_, step) => step.input } })
  .step('advanced', { exec: invocation('advanced'), input: { transform: (_, step) => step.input } })
  .step('hardening', { exec: invocation('hardening'), input: { transform: (_, step) => step.input } })
  .build();
```

其 manifest 把入口 kind 声明为 `workflow`；输入 schema 从默认导出对象的 `inputSchema` 属性取得。每步接收原始输入，产品状态由同一项目文件传递。单阶段 Harness 不自行跳过 checkpoint，已 committed Step 的跳过由 Kernel 的同一 Run 恢复承担。Kernel 不解释 feature-list、不会判断依赖实现是否正确，也不把四个业务阶段自动变成事务。[B 声明](../cases/long-running-agent/loom/dist/loom.json) · [完整入口](../cases/long-running-agent/loom/src/main.ts)

### 5.4 中断注入与恢复证据

Initializer 建立清单、README、init.sh 和测试骨架；foundation 实现存储及基础 CLI；advanced 加依赖/导入导出；hardening 以真实子进程检查全链路。后续会话依赖磁盘、进度和 Git，不能获得前一个模型上下文的隐含记忆。

外部实验控制器在 advanced 会话确实存活、出现 turn.started、尚未 turn.completed 且启动超过十秒后注入 SIGKILL。它记录 PID、进程组及 Loom 状态，确认所跟踪进程已消失后才恢复一次。Original/Skill 重启包入口，Loom 恢复原 Run；两者分别依赖自定义阶段 checkpoint 和原生 committed-step 状态。最终仍要检查功能验收，不能以“重启成功”代替“恢复正确”。

这次注入在 advanced 早期，不保证命中具体业务文件写入中点；它**不证明任意 half-write 的幂等性、恰好一次副作用、操作系统崩溃原子性或并发写正确性**。阶段内 Agent 要自行检查残留文件并续作。业务原子存储合同、Harness 阶段恢复和 Kernel Run 生命周期是三个不同层面。

### 5.5 验收责任与边界

自生成测试与 feature passes 标志属于被测能力；外部验收以独立新 CLI 进程、持久化状态及错误不破坏数据的检查作判断。伪完成可以被发现，但本轮没有实施研究提案中“手动把未完成功能标成 passing”的额外注入。盲评再检查进度声明、语义、README 和回归测试质量。B 的价值问题是减少多少必须自写的恢复管理，不是把阶段重启包装成普遍容错结论。

## 6. Case C：规划、生成、评价与有界修正

### 6.1 原作者方法与本轮重建

原作者让规划、实现和怀疑式评价分工，使用设计标准、示例及实际 Playwright 交互给出可执行反馈。较早版本含 sprint 合同，后续更强模型实验移除了部分 sprint 脚手架并改用自动压缩，说明 Harness 应随模型和任务调整。所读文章没有提供本轮能直接原样运行的完整三角色工程；本例按其方法重建，不能称为复现全部原始系统。[原文](https://www.anthropic.com/research/harness-design-long-running-apps)

本轮采用固定 Planner→Generator→Evaluator 文件交接，最多两次 correction、三次内部评价。它不复刻原作长时复杂应用、完整浏览器自主探索或所有主观标定程序。

### 6.2 产品与复用合同

Weekcraft 是无远程资产、无生产依赖的本地容量规划网页。固定 Alex/Mei/Sam 每周容量 24/20/16h，默认 2026-W50、初始无任务。任务包含稳定 ID、标题、成员、ISO 周、估时与状态；CRUD、校验、取消编辑、localStorage 刷新保持都须真实工作。容量按当前周全部非 done 任务计算，不受显示筛选影响；CSV 导出也独立于筛选，并正确转义。交付还须具备标签、键盘焦点、反馈和 390px 无横向滚动布局，公开 data-testid 只固定自动化接缝，不规定视觉风格。

复用换为 Field Notes 编辑计划，追加“复制整周到下一 ISO 周”，要求新 ID、planned 状态、跨年正确且不覆盖原任务。现行正式与复用都使用同一 C 1.0.2 包，仅修改生成产品。冻结复用文案仍含修订前的“1.0.0 archive”旧句，三组收到相同文本；实际版本以 started/trial 的 distribution 与归档哈希为准，不能声称复用了最初的 C 1.0.0。[复用原始文案](../evaluation/reuse-specifications.json)

### 6.3 三组架构、状态与停止条件

Original/Skill 继续使用完整 CLI Harness；Loom C 为单个 Code，内部角色与修正循环仍由资源中的 Node 程序管理，入口与 A 相同。现行声明的真实身份为：

```json
{
  "package": {"name":"@professional-v2/planner-generator-evaluator-loom","version":"1.0.2"},
  "entry": {"module":"./src/main.js","export":"default","kind":"code"},
  "resources": ["./README.md","./resources/harness"]
}
```

Planner 写 plan.json，父层检查产品意图、需求、设计字段、交互和验收清单的结构后才交给 Generator。Evaluator 在新会话中读取实际代码与父层浏览器证据，写 accepted、三项 0–5 或 null 分数、分级缺陷与 requestedChanges；父层检查格式、范围及“接受却含 major/critical”的矛盾。反馈送入新的 correction 会话；到达上限只是停止，不是通过。父层浏览器不可用时，accepted=true 或非 null 视觉分数都会被拒绝；这些结构约束不替代内容真实性验证。

所有角色使用相同指定模型/effort、独立新 session，因此这里只能称为角色与上下文分离，**不等于不同模型交叉验证，也不等于外部盲评**。Kernel 只看到这个 Code 的调用/进程/结果，内部每轮评价不是原生 Workflow Step。

### 6.4 浏览器修订及初始中止

初始两个 C 尝试暴露了两类不同问题：父层截图在异步保存完成前读取并刷新；内部模型反复自行搭建 Python ctypes/JXA/WebKit，出现真实 abort，且一个内部 Node→Brave 子进程也 SIGABRT。未知路径的沙箱拒绝不足以解释全部崩溃，部分桥接异常明确涉及参数和方法实现。初始 Original/Skill 被中止并保留日志、abort 记录和当时产物，不能替换为后来通过的样本。

统一修订后，内部角色被告知用 Node 做本地测试，父 Harness 提供浏览器证据，不再在嵌套沙箱反复启动原生浏览器；workspace-write 和审批设置未放宽。父 capture 修正 MIME，并在单次保存后有限等待 localStorage 变化与原任务卡/容量/超载状态，再刷新验证；不要求保存按钮必须继续存在。1.0.1 候选和其 smoke 保留，当前 C 为 1.0.2、cohort browser-opera-v2。内部 input.browserPath 与外部 V2_BROWSER_PATH 都显式使用 `/Applications/Opera.app/Contents/MacOS/Opera`，旧默认不参与选择。[修订清单](../execution/amendments/browser-host-2026-12-11/package-revision-1.0.2/README.md)

父 capture 的创建、刷新及桌面/移动截图只是有限交互证据，并不覆盖所有编辑、删除、筛选和导出情境；报告缺口是职责的一部分，不能因为提供了截图就视作完整 E2E 验收。

### 6.5 三层判断与方法限制

内部 Evaluator 是被测专业能力的一部分，它的反馈会改变产品。外部确定性浏览器验收不向正式 Agent 反馈；外部 blind 使用不暴露组别的产物副本、冻结标准和外部功能证据，主观判断单独报告。后者仍使用同一模型的独立 session，而非多模型评审团；功能结果也可能锚定主观判断。

运行完成、内部接受、外部功能通过和主观质量不可互换。初始中止成本进入单独 attempted-work 记录，候选归档与 transport smoke 不进入专业完成率。当前方法只支持同一修订条件下的三种封装比较，不提前给出完成数量、均分或赢家；跨版本变化须与正式结果一起披露。
