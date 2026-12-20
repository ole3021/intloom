# 全实验 CLI 模型会话账本（快照）

扫描：2026-12-10T19:29:41.369Z 至 2026-12-10T19:29:42.501Z。仅本实验目录；不含主聊天或协作 Agent 推理。零新模型、零新浏览器。

| 口径 | 数量 |
| --- | --- |
| 启动尝试（去重下界） | 293 |
| 有 thread ID 的不同会话 | 289 |
| 至少完成一个 turn 的会话 | 278 |
| 完成 turns（去重下界） | 278 |
| 直接证据支持的中断会话 | 9 |
| 已中止试验中的未终结会话 | 2 |
| 无 thread 初始化失败 | 4 |
| 无 thread 未定尝试 | 0 |
| 底层 API 请求数 | unknown |
| 可完整计费 | 否：存在中断、缺失使用量及配置未知来源 |

## 按来源分类

| 类别 | 启动下界 | thread会话 | 完成会话 | 完成turns | 直接中断 | 中止上下文未终结 | 无thread初始化失败 | 未完成且非已中止 | 完成turn但无终态回执 | usage不完整 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| blind_authoritative_v2 | 27 | 27 | 27 | 27 | 0 | 0 | 0 | 0 | 0 | 0 |
| blind_legacy_v1 | 24 | 24 | 24 | 24 | 0 | 0 | 0 | 0 | 0 | 0 |
| blind_pre_task_retention | 6 | 6 | 6 | 6 | 0 | 0 | 0 | 0 | 0 | 0 |
| core_aborted | 12 | 12 | 10 | 10 | 0 | 2 | 0 | 0 | 0 | 2 |
| core_formal | 135 | 135 | 126 | 126 | 9 | 0 | 0 | 0 | 0 | 9 |
| core_reuse | 42 | 42 | 42 | 42 | 0 | 0 | 0 | 0 | 0 | 0 |
| core_smoke | 15 | 15 | 15 | 15 | 0 | 0 | 0 | 0 | 0 | 0 |
| development_agent_smoke | 1 | 1 | 1 | 1 | 0 | 0 | 0 | 0 | 0 | 0 |
| development_model_probe | 1 | 1 | 1 | 1 | 0 | 0 | 0 | 0 | 1 | 1 |
| evolution_model_availability | 1 | 1 | 1 | 1 | 0 | 0 | 0 | 0 | 0 | 0 |
| evolution_model_smoke | 3 | 3 | 3 | 3 | 0 | 0 | 0 | 0 | 0 | 0 |
| evolution_v1_1_professional | 12 | 12 | 12 | 12 | 0 | 0 | 0 | 0 | 0 | 0 |
| external_executor | 1 | 1 | 1 | 1 | 0 | 0 | 0 | 0 | 0 | 0 |
| second_consumer_host_inner | 3 | 3 | 3 | 3 | 0 | 0 | 0 | 0 | 0 | 0 |
| second_consumer_host_outer | 3 | 3 | 3 | 3 | 0 | 0 | 0 | 0 | 0 | 0 |
| second_consumer_initial_inner | 4 | 0 | 0 | 0 | 0 | 0 | 4 | 0 | 0 | 4 |
| second_consumer_initial_outer | 3 | 3 | 3 | 3 | 0 | 0 | 0 | 0 | 0 | 0 |

## 盲评批次单列

| 目录 | 完成 | 运行/准备 | 失败 | 权威评分 |
| --- | --- | --- | --- | --- |
| blind | 24 | 0 | 0 | 否，历史成本单列不池化 |
| blind-v2-pre-task-retention | 6 | 0 | 0 | 否，历史成本单列不池化 |
| blind-v2 | 27 | 0 | 0 | 是 |

## 配置来源

配置来自 metadata/started；缺失时只按本账本已知 thread ID 定位匹配 turn_context 的 model/effort 字段，未读取其他会话内容。匹配 287 个会话。provider 实际快照版本仍未知。

| configured model / effort | 启动下界 | thread会话 | 完成会话 |
| --- | --- | --- | --- |
| gpt-6.2-astra / xhigh | 288 | 284 | 273 |
| gpt-6.2-sol / xhigh | 4 | 4 | 4 |
| unknown / unknown | 1 | 1 | 1 |

## 重复、未归类与覆盖边界

同一 thread ID 合并为一个会话；同一无 thread 失败的同名/时间/退出元数据也去重。发现 1 组多份证据来源；完整来源与 SHA 位于 JSON，不重复相加。

| 去重键 | 证据 bundle 数 | 来源 |
| --- | --- | --- |
| no-thread:6fa5575ead9bf08db7e19393ab31f552e982dd8965f3638914c4d914ec8e46ee | 2 | consumption/second-consumer/original/consumer-files/logs/attempt-1/smoke-1; consumption/second-consumer/original/consumer-files/logs/smoke-1 |


未归类来源：[]。

零会话中止容器：[{"id":"reuse-C-original-01","classification":"administrative_transition_before_revised_c","model_session_evidence":0,"note":"Aborted run container with no discovered CLI session evidence; not counted as model launch."}]。

候选文件 1125，CLI trace 289；未包含 CLI 生命周期的日志保留在覆盖清单但不计会话。扫描中变化的文件：[]。

计费不能完整还原：中断或未报告字段保持未知，token 仅为去重已观测下界，不是金额。input 已包含 cached，output 已包含 reasoning。完成会话定义与程序退出成功、产品验收分开；一个 session 不是一个底层 API 请求。历史 relocation 只在本账本解析，不修改旧记录。

复跑：node execution/inventory-model-sessions.mjs。最终报告引用 snapshot_finished_at，并在所有执行和重评结束后复跑。
