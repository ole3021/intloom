# Loom Specification 独立性审计

**当前 Loom 已经具有脱离 Kernel 执行的基础，本次验证的是 JavaScript/SDK 生态中的受限兼容子集。尚未证明外部 Agent 仅凭自然语言阅读规范，即可遵守完整契约或提供 Kernel 等价保证。**

基线为 `2919f13e0de843e2c036c3068b5b6e7e2bd01e40`，Loom 声明格式 `0.6`。本报告使用当前源码审计、确定性正常/故障执行、解释器自测、Git 机制测试、恢复补测和自然语言创作验证。首版真实模型失败记录已保留；修订版Case C四组各一次smoke全部通过，未提供Loom独有质量优势的证据。详见[对照分析](comparative-analysis.md)。

## 1. 证据与可主张范围

| 证据 | 实测结果 | 支持的判断 | 不支持的判断 |
| --- | --- | --- | --- |
| [正常 replay](../results/replay.json) | 两案例 × 四组 × smoke＋3次重复 = 32/32 独立验收通过；D 共8次 | 相同输入、知识和确定性答案可通过外部解释器完成当前任务 | 模型成功率、模型理解能力或复杂任务质量提高 |
| [故障注入](../results/faults.json) | 80条全部被拒绝，未出现 runtime success；D 共20条 | 所用 Schema、业务脚本与执行控制能够拒绝这些已定义反例 | 所有错误均受约束；所有拒绝都来自规范或 Kernel |
| [解释器自测](../executor-skill/test/verification.json) | 12/12，通过实际 Schema/工具/命令/路由边界 | 通用执行器的受测子集有确定性语义检查 | 完整 Runtime conformance、恶意代码隔离、跨平台兼容 |
| [自然语言创作](../results/natural-language-authoring.json) | 同一新增 Code 包两运行环境共12次检查通过，5对有效产物文件相同 | 相同通用解释器可执行第三个包，未增加供应商业务适配 | 任意自然语言均可正确翻译；AI优于人工 |
| [外部恢复补测](../results/external-recovery.json) | A/B 自定义 checkpoint 续跑；D 重开后从入口重做 | 任务最终完成与保持已提交执行边界不同 | D 已实现 durable Workflow continuation |
| [实现审计](implementation-audit.md) | 当前SDK/Compiler/Kernel/CLI共203项现有测试通过 | 当前宿主有稳定的输入、调用、状态和交付基础 | 所有这些保障都已被外部解释器复现 |

正常与故障数据中，Case B 的 C/D 包哈希均为 `64b56c18f9a57e9871b8e36442fc9bc3280c9f23d7fa3bcb9a9ce5069a5086d8`，Case C 均为 `b654ab35273a023f236710ab7e3ee20772fbc7670f460fea74589042a3f0030e`。同包结论来自这些记录，不仅是使用了同一个目录名称。自然语言例单独保留每次执行的包哈希及 `packageUnchanged`。

[首版live记录](../results/live.json)暴露了另一个边界：Case C四组均未通过共同业务criterion门禁；Case B的A/B/C未通过阶段功能门禁，D因预算准入停止而没有启动模型任务。它们没有形成成功交付。共同包中的字符串取值和阶段责任必须被充分描述，确定性fixture通过不能证明模型能从自然语言恢复隐含约定。修订版补充了这些业务契约，未修改框架；其结果与首版分开，四组均通过独立验收，见[live-v2.json](../results/live-v2.json)。

## 2. 四个层次必须分别回答

| 层次 | 当前判断 | 说明 |
| --- | --- | --- |
| 外部 Agent 能读取并理解 Loom | 部分支持 | manifest、README、Skills、入口源码和公开规范可读；没有开展盲测来测量陌生 Agent 的理解正确率。 |
| 外部执行者能完成 Loom 任务 | 已支持所测任务 | D 的8次正常机制执行及新增Code包有效输入均完成独立验收；模型由适配器提供时，其能力属于模型/宿主。 |
| 能遵守 Loom 完整执行契约 | 未验证 | 当前解释器明确拒绝或缺少部分 Context、持久状态、交互、恢复与宿主语义；通过所测子集不等于完整兼容。 |
| 能提供 Kernel 等价保证 | 不支持当前等价主张 | D 没有事务History、受管执行进程、持久问题和Step续跑；实际恢复补测重做了已完成阶段。 |

本次 Group D 的准确称呼是“外部 Agent 宿主＋通用确定性 Loom 子集解释器”。本轮由脚本读取manifest并解释Workflow，模型仅接收Agent调用请求；没有独立测量外部Agent阅读整个规范与包的理解能力。不是“模型自主阅读后即可靠执行”，也不是“没有任何 Runtime”。[execute.mjs](../executor-skill/scripts/execute.mjs) 当前为约517物理行（510非空代码行），还需 Skill、语义说明、测试、SDK/Zod 和 host callback；这些重建与维护成本应计入外部执行方案。

## 3. 当前契约的构成

`loom.json` 是可验证的包目录与引用契约。入口定义、Schema、动态 instructions、Step transforms 则在 JavaScript 模块中。Compiler 保留 ESM 布局和类型声明，SDK 提供 `readDefinition` 等读取器。外部宿主负责模块定位、导入、依赖安装和执行。[Manifest](../../../packages/loom-sdk/src/loom/compiled.ts)、[定义读取](../../../packages/loom-sdk/src/loom/read.ts)、[作者契约](../../../docs/loom-authoring/references/package.md)。

因此它是**含可执行定义的包契约**，不是纯 JSON 的语言无关 Workflow 描述。Zod refinement/transform 可以执行任意合法 JavaScript；投影出的 JSON Schema 是数据形状指导，不能替代原始校验器。这个选择并非天然错误，它方便 TypeScript 作者表达业务约束；代价是通用消费者需要兼容 JavaScript 和依赖，而“跨任意语言、无需执行代码即可完整理解”的定位目前不成立。

SDK 没有反向依赖 Kernel，这是独立性的基础。但调用 SDK 与“不依赖任何 IntLoom 组件”不是同一件事。本次 D 仍使用 SDK `framework` 导出与 Zod，通过本地依赖链接运行。另行完成了两个Loom及SDK/Zod本地归档的独立离线npm消费与定义加载，见[distribution验证](../results/distribution/verification.json)；未证明发布版本、归档后业务执行或跨机兼容。

## 4. 哪些执行语义尚未成为独立的一致性契约

| 语义 | 当前权威或实现位置 | 外部执行风险 |
| --- | --- | --- |
| 公共输入只parse一次；Step Schema替换组件默认Schema | [components.md](../../../docs/loom-authoring/references/components.md)、[call.ts](../../../packages/kernel/src/executions/call.ts) | 重复parse可重复执行transform，产生不同业务结果。 |
| Step接收上一实际执行Step的完整结果；跳过位置没有结果 | [workflow.ts](../../../packages/kernel/src/executions/workflow.ts) | 把输入简单理解为上一步data，会改变Workflow语义。 |
| Agent最终候选、JSON解码和原始Schema校验顺序 | [agent/call.ts](../../../packages/kernel/src/executions/agent/call.ts) | 把聚合文本、推理文本或Schema投影当最终业务值。 |
| 工具串行、最多8次；有工具的模型maxSteps=5，无工具为1；maxRetries=0 | [lifecycle.ts](../../../packages/kernel/src/runs/lifecycle.ts)、[model.ts](../../../packages/kernel/src/executions/agent/model.ts) | 外部宿主默认预算不同，不能声称相同执行限制。D工具默认上限100，明确不等价。 |
| thinking标签的模型purpose选择 | [settings.ts](../../../packages/kernel/src/settings.ts) | 同名标签不自动等于同一模型版本或供应商reasoning effort。 |
| `fs.save`交付、静态路径检查、技术结果分离 | [outputs.ts](../../../packages/kernel/src/runs/outputs.ts)、[result.ts](../../../packages/kernel/src/runs/result.ts) | 文件存在或技术完成被误当业务验收通过。 |
| 中断确认、Step commit、续跑条件与不回滚副作用 | [runtime.ts](../../../packages/kernel/src/runtime.ts)、[recovery说明](../../../packages/kernel/README.md#interruption-and-continuation) | 重新运行产生同样文件，也可能重复收费、消息或外部写入。 |

这些事实并非全部未写文档；问题是它们还没有被收敛为一个版本化、面向第二运行时的规范和符合性测试集合。第二实现需要在作者文档、SDK、Kernel和测试之间拼接完整语义。

## 5. Code、Tools、Agent 与 Context 的耦合

纯 Code 可保留普通业务函数。涉及 I/O 的作者代码通常使用 `CodeContext.fs/process/user/storage/signal`；Compiler 对直接 native fs/child_process 导入的限制把副作用导向 Context。这有利于统一执行接口，也意味着外部执行者必须提供能力或拒绝执行，而不能用空对象调用 `fn`。[CodeContext](../../../packages/loom-sdk/src/exec/context.ts)、[Compiler检查](../../../packages/compiler/src/typescript.ts)。

`context.kernel` 当前主要是版本信息，不是可调用 Kernel 实例；它仍是带原运行时命名的耦合点。D 在读取该字段时拒绝，而非伪造 Kernel 身份。将来若确有外部消费者需要通用 runtime identity，应在独立契约审阅中讨论，不能在实验包中静默替换语义。

Agent instructions、Skills 和结果约束可交给宿主；模型循环、模型版本、context management、tool dispatch和usage记录依赖宿主适配。D无需包含采购或ledger业务知识，但仍须正确准备调用、执行同包Code工具并校验结果。这是“包业务独立、宿主执行有关”的边界。

## 6. 十个独立性问题的回答

| 问题 | 基于本轮证据的回答 |
| --- | --- |
| 足够自描述吗 | 对熟悉JS/SDK、可阅读作者规范的开发者有基础；对于不读Kernel即复刻全部保障，尚不足。缺少明确运行时能力要求和完整conformance目录。 |
| 只靠规范和包能理解吗 | 任务和入口能定位，解释器成功运行支持局部可执行性；陌生Agent的理解准确率未测。完整执行还依赖JS/Zod环境和Runtime语义。 |
| 哪些语义依赖Kernel内部 | 预算默认值、模型候选选择、错误投影、事务历史和恢复条件等，见上表；不能仅从manifest还原。 |
| 哪些Code/Tools耦合 | 使用Context能力的副作用代码；需要Kernel身份、持久Store、user.ask或管理进程语义时耦合更强。 |
| Workflow能被准确解释吗 | 所测flat forward-only子集可以，12项解释器自测包含路由和Schema覆盖。自然语言口述执行未验证；嵌套/跨Loom本身尚不支持。 |
| Schema与Acceptance可独立执行吗 | 原始Zod与业务Code可以，四组故障拒绝及NL双运行验证支持。Loom当前没有通用Acceptance字段或语义保障。 |
| 用户交互可移植吗 | SDK提供问题接口，Kernel有持久题号和校验；D明确不支持。仅有类型定义不足以证明跨宿主交互等价。 |
| 需要最小Interpreter吗 | 要可靠执行当前可执行定义，需要确定性胶水；本轮约517物理行（510非空代码行）子集是证据。它不应扩展成第二个完整Kernel。 |
| 需要Compatibility/Conformance等级吗 | 建议需要，先描述已实现能力和拒绝行为，再用同一测试包约束Kernel与第二执行器。此为建议，不是现有规范。 |
| 存在不必要复杂度吗 | 对简单规则任务Code就够；强行加Workflow/Agent没有本轮证据支持。重复Schema语义、预算默认值和Runtime依赖需要显式化，不能靠增加通用DSL解决。 |

## 7. 最小必要改进

以下都是待审阅建议，本次没有修改框架或公共契约。

1. **公布可执行的兼容性基线。** 先覆盖当前Code、Agent和flat Workflow真正使用的Schema顺序、工具错误、forward routing、交付与技术结果分离。复用本次解释器正反例，明确unsupported必须拒绝。把重要默认预算和错误边界写到规范所有者处。
2. **按实际能力声明兼容范围。** 可先区分“定义读取”“无持久状态的执行”“持久交互与Step续跑”。等级名称和字段尚需设计确认；没有需求就不添加并发、任意循环或跨语言DSL。
3. **业务门禁可组合，运行时结论不混淆。** 允许包的确定性业务判据与独立评估接入明确交付流程；记录验收器版本、输入/产物摘要、判定和失败原因。保持业务拒绝、技术失败、未验收三个事实可区分，不将所有业务拒绝强制转换为异常。
4. **用真实第二消费者验证移植成本。** 下一步选一个与本机脚本明显不同的宿主，固定同一包、业务测试和权限边界。先公开最小callback/能力接口，避免依赖Kernel内部测试seam；没有实际需求就不复制完整模型SDK。
5. **让作者知道能力代价。** 输出包检查可列出其需要的Context能力与兼容档位。静态提示不应冒充权限沙箱，依赖可安装性和进程隔离仍需宿主验证。

本次最有希望的方向是：让同一专业包通过一个明确的小契约在多个宿主中运行，Kernel提供需要持久状态、交付事实和恢复的完整实现。开放性应通过第二实现和共同测试证明，而非通过宣称“Agent能读Markdown”证明。
