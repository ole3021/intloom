# 对照分析：专业能力的封装、执行与交付

**本轮没有观察到 Loom 带来独有的成果质量优势。最明确的增量证据是 Kernel 的统一执行事实与 Step 恢复，以及同一 Loom 在受限外部解释器中运行的可行性。** Skill 携带脚本可以实现同样的业务验收与恢复；这些能力不应从 Skill 的定义中排除。

基线提交：`2919f13e0de843e2c036c3068b5b6e7e2bd01e40`。框架源码未修改。全部结果是探索性证据，不能用于显著性检验或市场规模推断。原始数据见 [summary.json](../results/summary.json) 与 [字段解释](../results/data-dictionary.md)。

## 1. 实际设计与控制条件

A 是定制 Harness；B 是包含完整知识、Schema、脚本及恢复入口的独立 Skill；C 是 Compiler 构建的 Loom 加真实 Kernel；D 是相同编译包加通用外部 Interpreter 和相同模型 transport。B 没有被限制为只有 SKILL.md。A/B 使用相同业务实现与明确流程，目的是控制知识和约束，而非声称不同团队的开发生产率已被测量。

B/C 两案例的输入、模型、推理设置、专业知识、外部判据、模型调用上限和运行机器一致。每次运行有独立目录与数据，模型调用使用独立临时目录和新上下文，不能读取其他组成果。运行顺序采用 A/C/B/D，机制重复再交替顺序。C/D 的逐包 SHA-256 一致；原执行包保存在 [packages](../results/packages/)，摘要见 [快照清单](../audit/executed-package-snapshots.json)。

真实模型统一请求 Codex `gpt-6-astra`、reasoning `low`。实际解析后的模型版本未返回，记录为 null。当前 CLI 给每次请求附加约两万 tokens 的宿主背景；这不是能力包成本，缓存命中也不意味着共享其他组成果。所有组的模型 transport 都禁止模型工具调用，确定性脚本执行文件和测试操作。这样控制了生成与执行边界，**没有测试原生 Skill Host 的工具、subagents、hooks 和自主任务管理能力上限**。不能据此主张完整 Agent Host 不如 Loom。

C 使用内部 `openRuntime(options, adapter)` 注入同一 transport，实际执行 Schema、Code worker、Workflow、持久化和交付。公共 `startServer` 没有这个 adapter 参数，因此本轮不验证默认 Mastra adapter 的真实供应商接入，也暴露出对外宿主接口的缺口。A/B/D 的测试子进程已净化环境，避免继承宿主凭据；这不构成恶意代码沙箱。

## 2. 执行范围与重复次数

| 证据层 | 实际范围 | 结果 | 可以回答什么 |
| --- | --- | --- | --- |
| 当前仓库测试 | SDK 8、Compiler 37、Kernel 130、CLI 28 | 203/203 | 当前源码既有边界的局部验证 |
| B/C 正常回放 | 2案例 × 4组 × smoke+3次机制重复 | 32/32 独立验收通过 | 同逻辑在四种载体中的可执行性 |
| B/C 故障注入 | 2案例 × 4组 × 10故障条件 | 80/80未标为成功 | 所测反例被阻止，不能称模型成功率 |
| Case A Git机制 | A/B各smoke+3次重复 | 8/8；60次push冲突恢复 | 确定性worker的协调机制；C/D未执行 |
| 真实模型 v1 | Case C四组；Case B三组已启动 | 7次任务均失败；Case B D准入停止 | 真实模型暴露共同封装契约缺陷 |
| 真实模型 v2 | Case C四组，各一次smoke | 4/4独立验收通过 | 修订契约后四种载体均可交付 |
| 真进程中断恢复 | Case B四组，各一次 | 4/4最终独立验收通过 | continuation与restart的差异 |
| 自然语言创作 | 6输入 × Kernel/外部Executor | 12/12检查符合预期 | 10有效交付、2预期输入拒绝；不是12成功业务交付 |
| Executor / 外部评估自测 | 12 + 8 | 20/20 | 子集解释与独立反例检测 |
| 独立npm消费 | 两个Loom + SDK/Zod本地归档 | 通过 | 独立离线安装和定义加载，非业务执行或发布 |

真实模型没有做到每组3次正式重复。先导失败消耗了预算，之后只对 Case C 做了一次统一修订 smoke。Case A 未调用模型；Case B 没有成功的真实模型成果。不能把回放的重复数补进真实模型样本量。

## 3. 成果质量与真实模型成本

### Case C 修订版：四组同等成功，未观察到质量优势

| 组 | 真实模型调用 | 输入 / 输出 tokens | 执行用时 | 内部验收 | 独立验收 | 敏感性费用估算 |
| --- | ---: | ---: | ---: | --- | --- | ---: |
| A 定制 Harness | 3 | 62,247 / 616 | 44.20秒 | 通过 | 通过 | US$1.319 |
| B Skill 脚本 | 3 | 62,368 / 654 | 37.80秒 | 通过 | 通过 | US$1.326 |
| C Loom + Kernel | 3 | 62,501 / 570 | 41.68秒 | 通过 | 通过 | US$1.318 |
| D Loom + External | 3 | 62,365 / 663 | 40.33秒 | 通过 | 通过 | US$1.327 |

数据来自 [live-v2.json](../results/live-v2.json)。各组一次；不能把几秒差异归因于框架。四组都推荐安全合规且年度成本最低的 cedar，报告全部供应商成本并包含风险与假设。外部检查验证功能与证据字段，不评价写作品味。内部 evaluator 的 `score` 是生成流程中的模型意见，**不是盲评 Professional Quality Score**；独立主观评分保持 null。

实验执行阶段记录了39次Codex CLI调用，含一次可用性探针：输入811,052、输出13,935 tokens。实际模型工具调用为0；测试子进程与文件操作另列。总敏感性估算 US$17.893；v2四次成功任务合计 US$5.290，平均 US$1.322/成功成果。若把失败探索与探针也摊入，约 US$4.473/成功成果。实际账单、订阅边际成本、人工成本与机器费用都不可得；研究、编写实验与协作子Agent的模型用量也不包含在这个CLI台账中。费率假设是所有输入（含cached）US$20/M、输出US$120/M，不是官方报价。已停止新增模型调用。

### v1 失败必须计入

Case C四组各调用5次，约108–120秒，全部未交付。业务计算大体正确，但出现五个共同问题：criterion的精确枚举只存在于验收Code；recommendation未声明必须是vendor ID；generator误把最终评审当作草稿生成的前提；内部单一score与知识要求的四维评分不匹配；第二次评审缺失上一review上下文。

Case B已启动的A/C/B各调用2次，约29–33秒，均在第一功能阶段的精确标识门禁处失败；D因输入token预留上限未调用模型。这是“不完整的专业契约无法因包格式而自动变完整”的证据，不是某个模型或Runtime更差的证据。[原始模型记录及审查](methodology-review.md)。

v2只修实验包：枚举进入Schema、精确说明供应商ID、拆清角色责任与评分归属、向复核传递priorReview。四组同步修正、重新编译并单列，未修改Kernel。结果支持契约明确化的必要性，不支持把这个改进独占归因于Loom。

## 4. 可靠性、约束与故障覆盖

| 注入类别 | 本轮实际动作 | 执行层与局限 |
| --- | --- | --- |
| 非法Schema输出 | 返回缺失字段的JSON | 原始Zod在A/B脚本、C Kernel、D Interpreter拒绝 |
| 遗漏必要步骤 | initializer/plan遗漏功能或criterion | 作者业务门禁拒绝，不是Kernel理解了专业步骤 |
| 验收失败却宣布成功 | 错误源码/成本配合成功自述 | 最终业务门禁拒绝；不信任模型自述 |
| 执行中断 | 主矩阵在第三次adapter调用抛错 | 不是进程崩溃；真SIGKILL另有四组恢复实验 |
| 工具调用失败 | B任务生成缺依赖模块，真实测试进程失败；C任务为adapter模拟错误 | C任务未实际触发模型Code工具；真实tool边界另由仓库与Executor测试覆盖 |
| 外部依赖不可用 | adapter抛出不可用错误 | 未断网或模拟供应商真实故障协议 |
| 验收脚本失败 | B的Node验收失败；C reviewer持续拒绝 | 作者门禁及有限修订流程拒绝 |
| 预算/重试上限 | 公共wrapper最多2次调用；C的固定一次revision | 这是实验Harness预算，不是Loom声明的通用预算 |
| 不完整用户输入 | 删除goal | 公共输入Schema拒绝，未进行用户补问恢复 |
| Workflow必要约束缺失 | 计划缺少必要功能/criterion | 业务流程完整性探针；不是恶意篡改scheduler绕过Step的证明 |

80条记录全部被拒绝，含模拟条件。不存在可据此报告的“全部真实故障防护率100%”。Runtime-reported Success、Internal Acceptance、Independently Verified Success 在数据中分列。现有源码测试还明确证明 `execution:succeeded` 可同时 `outputs:incomplete`；技术成功不是业务成功。

## 5. 真进程恢复的增量价值

四组都在Case B第一阶段已验证落盘后、第三次adapter调用前发生真实SIGKILL，由新PID继续。使用确定性Agent替身，避免模型随机性混入恢复机制。

| 组 | 恢复行为 | 恢复阶段adapter调用 | 已完成模型阶段重做 | 独立检查 |
| --- | --- | ---: | --- | --- |
| A | 新增resume脚本读progress和source，重验已完成内容，继续coding2/3 | 2 | 否 | 22/22 |
| B | 同样的可分发Skill恢复脚本 | 2 | 否 | 22/22 |
| C | 确认旧worker停止，finalize interrupted，再resume同一Run | 2 | 否；code2重试一次 | 22/22 |
| D | 重新解释包入口，initializer及coding1/2/3重跑 | 4 | 是 | 22/22 |

[Kernel证据](../results/kernel-recovery.json)、[其他组证据](../results/external-recovery.json)。Kernel保留Run、EXE、Step提交事实；A/B需要作者写checkpoint协议与恢复脚本。D文件相同不意味着没有重做：调用trace明确显示重启。所有组都没有证明任意外部副作用exactly-once、跨重启总预算、真实模型长期上下文恢复。

## 6. 开发成本与复用

当前源码规模由 [summary.json](../results/summary.json) 自动计算：只计非空代码行，排除dist、测试目录和运行数据；格式会影响数字。A/B复用同业务实现，不能当作两位开发者的独立工时样本。每组开发/调试工时没有可靠计时，记为未知。开发失败、评估器命名修正和v2契约修正均保留，不能省略为“首次即成功”。

| 包范围 | 代码非空行 | 文件数 | 包之外仍需承担的成本 |
| --- | ---: | ---: | --- |
| B案例 A Harness | 166 | 4 | 模型transport、context、外部评估 |
| B案例 B Skill | 166 | 7 | 同上；增加可分发知识入口 |
| B案例 C/D Loom | 197 | 6 | Compiler、SDK；C复用Kernel，D需Interpreter |
| C案例 A Harness | 113 | 3 | 同类共享基础设施 |
| C案例 B Skill | 113 | 6 | 同上 |
| C案例 C/D Loom（v1） | 173 | 6 | 编排、Schema、Context契约学习成本 |
| 通用External Executor | 510 | 4 | 另有12项自测；约517物理行执行器 |

本轮没有证据说明Loom降低了首次开发成本。它把一部分状态与执行治理放入共享Kernel，但新增manifest、构建、SDK概念、Workflow结果/Context语义。Skill脚本也需要Zod、进程与恢复代码。共享研究脚本、评估器、真实模型transport本身约数千行，不能从任何单个包成本中消失。

第二相似任务的实测：同一D Interpreter执行了ledger、采购Workflow和自然语言生成的Code包，没有新增案例专用adapter；离线npm消费也成功。它支持“通用基础设施可摊销”的方向。没有第二个真实组织/不同Host、长期维护或升级的成本记录，不能推出商业复用收益。

## 7. 适用性与结论

Skill更直接的场景：已有成熟Host，能力主要是指导开放式任务并附带脚本、测试、资源；Case A的Git协作就是例子。Loom/Kernel更有希望的场景：多消费者需要稳定输入输出、可审计执行事实、持久问题、交付回执与明确Step恢复。后者的局部机制已验证，长期综合成本优势仍未验证。

限制还包括：单机器/单Node版本、没有生产发布、没有真实多Agent长期任务、没有主观盲评、没有全量Runtime conformance、没有跨独立Loom组合、模型版本不能精确锁定、没有实际费用账单。结果不能证明完整Skill生态和完整Loom生态的优劣。

建议继续投入开放契约与可靠Runtime，但以第二消费者复用成本和真实失败处置为下一阶段指标。不要以更多组件名词或更长的Workflow作为产品价值证据。[战略建议](strategic-recommendations.md)。
