# V2 报告口径复核与修正记录

2026-12-11（Asia/Shanghai）。仅审查报告、统计源码和现有会话/试验元数据；不读取正式生成产品，不启动模型，不修改冻结包、原 trial.json 或 active runner。正式、reuse和盲评仍在运行，此文不提供最终样本或质量结论。

## 复核结论

结构分析稿已正确区分 shared Custom Harness、Kernel原生执行、Skill完整代码能力、prepared-install、marker smoke与专业成果；经济JSON的人力、包装编写、调试、维护时间均为null，没有将未测成本写0。仍需修正几处聚合口径，避免最终报告误用。

首次扫描20个已写trial时，没有实际发现“失败meta被当completed”已污染这批计数；该代码风险通过独立确定性失败fixture证实。不能将潜在问题写成这20个真实试验已经发生的失败。修正后的具体衍生字段差异和当前覆盖范围保存在 [reporting-review.json](reporting-review.json)，它是执行过程中的快照。

## 发现、影响与处理

| 事项 | 原位置/证据 | 风险 | 本次修正或保留边界 |
|---|---|---|---|
| 缺失token字段补0 | 修改前 aggregate.mjs:30 `u[k]??0` | 字段未报告不等于0；均值分母不透明 | 按字段显示reported/complete/partial样本数；完整观察样本均值和所有已观察下界分别输出；无完整观察则null。 |
| metadata数量充当completed session | run-suite.mjs:98 `metas.length` | 初始化失败也生成meta；中断可能只有started/JSONL | 聚合器从 started/meta/JSONL 派生；至少一个turn.completed才算完成session；terminal metadata、started session、completed turn分别计数。源指标保留。 |
| usage完整性仅比较文件数 | run-suite.mjs:100 | 零turn、usage null或失败终止也可能数量相等 | 逐字段校验每个started session的实际reported usage；成功terminal metadata及完成turn才支持完整性；缺失/中断保持未知。 |
| 中断用量进入普通成本平均 | 原 aggregate.mjs:28-30 | 已观察用量是下界，会低估真实成本 | `mean_reported_tokens`仅完整字段；`mean_observed_reported_token_lower_bounds`单列；B中断有未知用量时不能据此宣布省token。 |
| 中断时工具调用漏计 | runner仅sum完成meta | 被杀会话此前已完成的工具事件不在meta | 聚合器读取对应JSONL中实际item.completed；数量仍标明complete/partial，不补猜未观察事件。 |
| 模型requests口径 | 源记录与aggregate均null | session/turn/toolitem不是底层requests | 保持actual_model_request_count/actual_model_requests为null，另列sessions与turns。不推算API费用。 |
| 人工干预0 | run-suite.mjs:42初始常量0，无干预账本 | 不能冒充独立测量的总人力/开发成本 | 聚合human_interventions改null；原counter保留为reported_runner_human_intervention_counter和source_record_metrics。若协调者有独立事件账本可补真实范围。 |
| 缺失验收当失败 | 原 aggregate.mjs:35 `!acceptance?.passed` | 未评价/评价器失败可能被当专业不合格 | 列出unevaluated_trial_ids，只有passed===false算明确验收失败；已有runtime failure保留但不替代专业判定。 |
| 外部评价异常覆盖runtime成功 | run-suite.mjs:95共享catch | entry exit0后评价器失败仍可能写runtime_reported_success=false | 聚合用已记录runtime_exit_code重新确认技术成功，保留原值；评价错误仍在failure_reason。 |
| agent/internal false success | 原aggregate仅检查否定acceptance，internal只认C accepted | A/B generated-test exit0未被覆盖；缺失外验也能被算假成功 | 只与明确外验失败比较；A/B看内部tests code0，C看review accepted=true；指标名称旁保留口径说明。 |
| 盲评缺失critical count补0 | 原aggregate `critical_defect_count??0` | 无结果变成无严重缺陷 | 仅sum已报告numeric值，并列样本数；全未知为null。未评完不计作0缺陷。 |
| 部分评分向量混合平均 | 原aggregate Object.values过滤null后直接平均 | 各样本维度权重会随缺失变化 | 维度均值各列n；综合值仅全维度有分的向量，明确等权描述性平均，不是独立专业通过门槛。 |
| 剩余墙钟误认Kernel开销 | 原aggregate outside字段已有正确note | session区间之外还含Git/测试/browser/包装；截断负值可掩盖不一致 | 保留note，缺span或负差额置null；不称纯Kernel overhead，不从其比较CPU/计费。 |
| 运行中样本静默省略 | 原aggregate读trial失败直接catch | 读失败/尚未落盘看起来像没有样本 | 单列incomplete_attempts和aggregation_issues；最终应与计划27/9及盲评目标对账，不能以目录发现结果作为全实验分母。 |

当前生成的 `raw-results.json`/`raw-results.csv` 与 `reports/aggregate.json` 是衍生统计。`source_record_metrics`保留原trial指标；原始trial.json没有被覆盖。没有修改正在运行的run-suite.mjs，因而它后续仍可能写出旧口径字段，**最终须再次执行修正后的aggregate，并以其衍生口径为准**。

新辅助模块为 `execution/reporting-metrics.mjs`，只用于日志统计。修改前脚本保存在 [reporting-before/aggregate.mjs](reporting-before/aggregate.mjs)，补丁保存在 [reporting-aggregate.patch](reporting-aggregate.patch)。

## 文档修正

1. economics早期段落仍含“driver补env不等于按README成功”的过时表述，虽文末已纠正，容易被节选误读；现将原段直接对齐反证：完整宿主下CLI不带任何--env成功，HOME不是已证明的本机必要项，也不是已证README缺陷。源码默认不转发HOME仍成立，凭据fallback未调查。
2. structural-analysis增加统计复核与C共同测量问题增补；保留pending正式/reuse结果和初步评级，不把正在运行的结果补成未知的通过率。
3. 版本1.0.1专业规则的确修改并打包，但smoke未调用integrator；仍只支持版本安装和模型配置调用，不支持规则质量或维护收益。future1.1.0追加演进若执行，应另列专业样本与配置，不能倒填此结论。
4. Skill的代码、状态、验收和恢复能力没有被缩成prompt；Loom的原生贡献仍限Run/EXE/schema/command及B阶段commit，A/C内部多Agent/视觉/评估属于Custom Harness。

## C MIME与异步保存测量问题

协调者已确认共同内部浏览器测试存在MIME/异步保存测量缺口，且外部验收正在做跨组统一、保留原始证据的修正。本次只核对冻结 `harness/visual.mjs` 的测量实现和协调者说明，不检查生成产品来独立判定哪些产品受影响。

最终报告应同时给出：旧测试行为及触发条件、修订的明确理由、修订前后对应验收结果、是否所有组/所有既有样本统一重评、盲评是否看到旧外验并由此可能锚定。包内冻结Harness不重写，模型运行不冒充重跑；外部修正是评价器版本更新，应有版本/时间和覆盖清单。

不能把共享测试基础设施错误归为Kernel专业能力缺陷；也不能因测试有缺口就删除全部真实产品缺陷。`visualInfo.available`、截图和内部accepted只在其实际覆盖范围内成立。对无法区分测量缺陷和产品缺陷的结果标明未决，不能静默填通过或0分。

## 验证

`node --test audit/reporting-metrics.test.mjs`：3 tests、3 pass、0 fail、0 skipped、0模型调用。覆盖失败初始化meta、真实0 token保留、被中断会话的已观察下界、缺失字段均值分母、completed/session/request区别。日志见 [reporting-metrics.test.log](reporting-metrics.test.log)。

修正后的aggregate已对当前落盘结果执行成功；过程日志见 [reporting-aggregate-validation.log](reporting-aggregate-validation.log)。该执行是确定性统计，不是新的专业成果或模型样本。最终汇总前需要在所有任务终止及外验修订覆盖齐备后重新运行一次。

## 后续 C 宿主修订：须作为独立 cohort 记账

在基础统计修正后，协调者提供并保留 [browser-host-2026-12-11/intervention.json](../execution/amendments/browser-host-2026-12-11/intervention.json)：因用户要求更换反复崩溃的浏览器/Python工具，中止初始 formal-C-original-01 和 formal-C-skill-01；分类为 aborted_environment_revision。A/B基线保持；研究协作者准备隔离C v1.0.1，在不降低sandbox的前提下统一父进程Node/Brave capture与环境提示，修正visual MIME/wait；新C将用browser-host-v1 batch，各组3次。

以上是协调者的已记录修订决定，不是新版C已经执行通过。本次没有更改batch选择或cohort merge逻辑。最终主比较计划为初始A/B共18加新版C9；初始C两次中止仍须单列启动/完成会话、已观察usage、崩溃、时间和中止理由，不能消失，也不能合入新版C的同质均值。版本/hash、宿主拓扑与评价器版本必须标注，修订后的27个计划项不能与未完成样本混淆。

聚合器当前会将有started而无trial的目录列入incomplete_attempts；这不替代aborted事件的正式计数。cohort合并和aborted日志用量提取由协调者接入后，再统一运行最终统计。
