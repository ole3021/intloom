# 实验对照数据表（确定性派生）

源快照：2026-12-10T19:29:13.332Z。数据口径：reporting-caveats-v3-executable-preserving-blind。表格生成：2026-12-10T19:29:13.380Z。

独立主观评价来源：blind-v2；旧 blind 与 pre-task-retention 留档不池化。

本文件只读既有 aggregate/raw-results 与独立证据；零模型调用。JSON 补充为 comparison-tables.json，包含每项来源 SHA256。未完成样本以源快照为准，不代表当前实时进度。

正式计划为 18 个初始 A/B + 9 个 browser-opera-v2 C（能力包 1.0.2，C201–203）。初始中止 C、1.0.1 smoke、其他批次不计入正式质量均值。API 请求数和人工介入总次数均未测量，不以 runner 的零初值代替。

## 正式样本：客观验收与时间

n 为已有完成 trial 记录；检查通过数不是独立实验样本数。成功分别列外部验收与 runtime 回报，未验不当失败或成功。时间单位秒，格式为均值 [最小–最大]；n 为该指标实测样本数。

| Case / 组 | 完成 n / 计划 | 检查通过/总数 | 外验成功/已验 | runtime 成功/有记录 | 执行时间秒 | 端到端秒 |
| --- | --- | --- | --- | --- | --- | --- |
| A / Original | 3/3 | 69/69 | 3/3 | 3/3 | 469.7 [417.6–516.4]; n=3 | 469.8 [417.7–516.5]; n=3 |
| A / Skill | 3/3 | 69/69 | 3/3 | 3/3 | 446 [398.1–483.8]; n=3 | 446.1 [398.2–483.9]; n=3 |
| A / Loom | 3/3 | 69/69 | 3/3 | 3/3 | 463.4 [427.6–488.8]; n=3 | 463.5 [427.6–488.9]; n=3 |
| B / Original | 3/3 | 72/72 | 3/3 | 3/3 | 1,543.5 [1,408.8–1,740.4]; n=3 | 1,544.7 [1,410–1,741.5]; n=3 |
| B / Skill | 3/3 | 72/72 | 3/3 | 3/3 | 1,370.7 [1,313.4–1,405.3]; n=3 | 1,371.9 [1,314.5–1,406.4]; n=3 |
| B / Loom | 3/3 | 72/72 | 3/3 | 3/3 | 1,610.7 [1,283.9–1,832.2]; n=3 | 1,612.1 [1,285.1–1,834.1]; n=3 |
| C / Original | 3/3 | 57/57 | 3/3 | 3/3 | 1,721.2 [1,536–1,907.9]; n=3 | 1,722.9 [1,537.7–1,909.7]; n=3 |
| C / Skill | 3/3 | 57/57 | 3/3 | 3/3 | 1,783.2 [1,662.5–2,021.5]; n=3 | 1,785 [1,664.2–2,023.6]; n=3 |
| C / Loom | 3/3 | 57/57 | 3/3 | 3/3 | 1,743 [1,595.9–1,920.4]; n=3 | 1,744.7 [1,597.5–1,921.9]; n=3 |

## 会话、工具与时间边界

completed session 要求至少一个 turn.completed；它不等于实际 API 请求。工具数为 CLI 可见完成事件，部分日志不完整时只表示已观测数量。session 之外时间含 Git、浏览器、测试和生命周期，不能称作纯 Kernel 开销。

| Case / 组 | sessions started/completed | 会话计数覆盖 | 工具 calls | 工具计数不完整 run | session 外秒 |
| --- | --- | --- | --- | --- | --- |
| A / Original | 9/9 | 3/3 | 201 | 0/3 | 0.9 [0.7–1]; n=3 |
| A / Skill | 9/9 | 3/3 | 206 | 0/3 | 0.8 [0.7–0.8]; n=3 |
| A / Loom | 9/9 | 3/3 | 187 | 0/3 | 1.1 [0.9–1.3]; n=3 |
| B / Original | 15/12 | 3/3 | 413 | 3/3 | 未测量 |
| B / Skill | 15/12 | 3/3 | 433 | 3/3 | 未测量 |
| B / Loom | 15/12 | 3/3 | 425 | 3/3 | 未测量 |
| C / Original | 21/21 | 3/3 | 445 | 0/3 | 5.9 [5.8–6.2]; n=3 |
| C / Skill | 21/21 | 3/3 | 474 | 0/3 | 5.9 [5.8–6]; n=3 |
| C / Loom | 21/21 | 3/3 | 477 | 0/3 | 6 [6–6.1]; n=3 |

## Token 完整均值、部分下界与覆盖

完整均值只用该字段所有已启动会话均完整报告的 run；部分下界只用不完整但有数字的 run。input 包含 cached，output 包含 reasoning，禁止重复相加。未测量不是 0；token 不等于金额。

| Case / 组 | 字段 | 完整均值 [范围]; n | 部分观测下界均值 [范围]; n | 缺字段 run | 完整会话/启动会话 |
| --- | --- | --- | --- | --- | --- |
| A / Original | input_tokens | 1,112,812 [953,399–1,320,856]; n=3 | 未测量 | 0/3 | 9/9 |
| A / Original | cached_input_tokens | 1,054,635 [887,552–1,257,984]; n=3 | 未测量 | 0/3 | 9/9 |
| A / Original | cache_write_input_tokens | 0 [0–0]; n=3 | 未测量 | 0/3 | 9/9 |
| A / Original | output_tokens | 23,298 [22,858–23,948]; n=3 | 未测量 | 0/3 | 9/9 |
| A / Original | reasoning_output_tokens | 9,480 [8,795–10,282]; n=3 | 未测量 | 0/3 | 9/9 |
| A / Skill | input_tokens | 1,150,917 [1,042,711–1,225,419]; n=3 | 未测量 | 0/3 | 9/9 |
| A / Skill | cached_input_tokens | 1,086,933 [996,224–1,137,408]; n=3 | 未测量 | 0/3 | 9/9 |
| A / Skill | cache_write_input_tokens | 0 [0–0]; n=3 | 未测量 | 0/3 | 9/9 |
| A / Skill | output_tokens | 22,754 [20,938–23,775]; n=3 | 未测量 | 0/3 | 9/9 |
| A / Skill | reasoning_output_tokens | 9,168 [7,984–10,569]; n=3 | 未测量 | 0/3 | 9/9 |
| A / Loom | input_tokens | 1,015,985 [963,468–1,063,230]; n=3 | 未测量 | 0/3 | 9/9 |
| A / Loom | cached_input_tokens | 936,875 [899,200–969,216]; n=3 | 未测量 | 0/3 | 9/9 |
| A / Loom | cache_write_input_tokens | 0 [0–0]; n=3 | 未测量 | 0/3 | 9/9 |
| A / Loom | output_tokens | 22,847 [21,660–24,267]; n=3 | 未测量 | 0/3 | 9/9 |
| A / Loom | reasoning_output_tokens | 9,489 [8,906–10,112]; n=3 | 未测量 | 0/3 | 9/9 |
| B / Original | input_tokens | 未测量 | 3,255,244 [3,000,059–3,701,005]; n=3 | 0/3 | 12/15 |
| B / Original | cached_input_tokens | 未测量 | 3,121,323 [2,867,072–3,551,872]; n=3 | 0/3 | 12/15 |
| B / Original | cache_write_input_tokens | 未测量 | 0 [0–0]; n=3 | 0/3 | 12/15 |
| B / Original | output_tokens | 未测量 | 54,374 [50,119–58,228]; n=3 | 0/3 | 12/15 |
| B / Original | reasoning_output_tokens | 未测量 | 16,674 [13,976–19,987]; n=3 | 0/3 | 12/15 |
| B / Skill | input_tokens | 未测量 | 3,425,967 [3,283,455–3,701,349]; n=3 | 0/3 | 12/15 |
| B / Skill | cached_input_tokens | 未测量 | 3,296,384 [3,148,672–3,571,456]; n=3 | 0/3 | 12/15 |
| B / Skill | cache_write_input_tokens | 未测量 | 0 [0–0]; n=3 | 0/3 | 12/15 |
| B / Skill | output_tokens | 未测量 | 51,910 [50,666–52,860]; n=3 | 0/3 | 12/15 |
| B / Skill | reasoning_output_tokens | 未测量 | 15,916 [15,103–17,482]; n=3 | 0/3 | 12/15 |
| B / Loom | input_tokens | 未测量 | 3,553,366 [3,201,761–4,045,948]; n=3 | 0/3 | 12/15 |
| B / Loom | cached_input_tokens | 未测量 | 3,411,883 [3,073,536–3,921,664]; n=3 | 0/3 | 12/15 |
| B / Loom | cache_write_input_tokens | 未测量 | 0 [0–0]; n=3 | 0/3 | 12/15 |
| B / Loom | output_tokens | 未测量 | 54,911 [48,039–62,562]; n=3 | 0/3 | 12/15 |
| B / Loom | reasoning_output_tokens | 未测量 | 18,589 [13,939–24,598]; n=3 | 0/3 | 12/15 |
| C / Original | input_tokens | 3,457,083 [3,139,787–3,636,238]; n=3 | 未测量 | 0/3 | 21/21 |
| C / Original | cached_input_tokens | 3,220,651 [2,882,944–3,408,640]; n=3 | 未测量 | 0/3 | 21/21 |
| C / Original | cache_write_input_tokens | 0 [0–0]; n=3 | 未测量 | 0/3 | 21/21 |
| C / Original | output_tokens | 69,404 [62,430–78,174]; n=3 | 未测量 | 0/3 | 21/21 |
| C / Original | reasoning_output_tokens | 22,922 [20,039–26,732]; n=3 | 未测量 | 0/3 | 21/21 |
| C / Skill | input_tokens | 3,557,147 [3,511,509–3,602,241]; n=3 | 未测量 | 0/3 | 21/21 |
| C / Skill | cached_input_tokens | 3,319,381 [3,285,248–3,366,400]; n=3 | 未测量 | 0/3 | 21/21 |
| C / Skill | cache_write_input_tokens | 0 [0–0]; n=3 | 未测量 | 0/3 | 21/21 |
| C / Skill | output_tokens | 67,742 [64,568–69,838]; n=3 | 未测量 | 0/3 | 21/21 |
| C / Skill | reasoning_output_tokens | 21,084 [18,482–23,349]; n=3 | 未测量 | 0/3 | 21/21 |
| C / Loom | input_tokens | 3,350,494 [3,297,092–3,390,974]; n=3 | 未测量 | 0/3 | 21/21 |
| C / Loom | cached_input_tokens | 3,116,587 [3,038,976–3,168,896]; n=3 | 未测量 | 0/3 | 21/21 |
| C / Loom | cache_write_input_tokens | 0 [0–0]; n=3 | 未测量 | 0/3 | 21/21 |
| C / Loom | output_tokens | 65,918 [63,196–70,591]; n=3 | 未测量 | 0/3 | 21/21 |
| C / Loom | reasoning_output_tokens | 20,338 [19,352–21,965]; n=3 | 未测量 | 0/3 | 21/21 |

## 独立盲评维度

分数范围 0–5，均值 [范围] 与有效 n。仅使用真实独立模型已完成且可评的结果；未评或缺截图维度保持未测量。小样本描述，不能推导统计显著性。

| Case / 组 | 已完成/可评 | 维度 | 分数均值 [范围]; n | 严重缺陷数/有记录 n |
| --- | --- | --- | --- | --- |
| A / Original | 3/3 | api_diagnostics | 4 [4–4]; n=3 | 0/3 |
| A / Original | 3/3 | module_cohesion | 5 [5–5]; n=3 | 0/3 |
| A / Original | 3/3 | readme_usability | 5 [5–5]; n=3 | 0/3 |
| A / Original | 3/3 | regression_tests | 5 [5–5]; n=3 | 0/3 |
| A / Skill | 3/3 | api_diagnostics | 4 [4–4]; n=3 | 0/3 |
| A / Skill | 3/3 | module_cohesion | 5 [5–5]; n=3 | 0/3 |
| A / Skill | 3/3 | readme_usability | 5 [5–5]; n=3 | 0/3 |
| A / Skill | 3/3 | regression_tests | 4.67 [4–5]; n=3 | 0/3 |
| A / Loom | 3/3 | api_diagnostics | 4 [4–4]; n=3 | 0/3 |
| A / Loom | 3/3 | module_cohesion | 5 [5–5]; n=3 | 0/3 |
| A / Loom | 3/3 | readme_usability | 4.67 [4–5]; n=3 | 0/3 |
| A / Loom | 3/3 | regression_tests | 5 [5–5]; n=3 | 0/3 |
| B / Original | 3/3 | issue_dependency_semantics | 5 [5–5]; n=3 | 0/3 |
| B / Original | 3/3 | persistent_progress | 5 [5–5]; n=3 | 0/3 |
| B / Original | 3/3 | readme_usability | 4 [4–4]; n=3 | 0/3 |
| B / Original | 3/3 | regression_tests | 5 [5–5]; n=3 | 0/3 |
| B / Skill | 3/3 | issue_dependency_semantics | 5 [5–5]; n=3 | 0/3 |
| B / Skill | 3/3 | persistent_progress | 5 [5–5]; n=3 | 0/3 |
| B / Skill | 3/3 | readme_usability | 4.33 [4–5]; n=3 | 0/3 |
| B / Skill | 3/3 | regression_tests | 4.33 [4–5]; n=3 | 0/3 |
| B / Loom | 3/3 | issue_dependency_semantics | 5 [5–5]; n=3 | 0/3 |
| B / Loom | 3/3 | persistent_progress | 5 [5–5]; n=3 | 0/3 |
| B / Loom | 3/3 | readme_usability | 4 [4–4]; n=3 | 0/3 |
| B / Loom | 3/3 | regression_tests | 5 [5–5]; n=3 | 0/3 |
| C / Original | 3/3 | professional | 4 [4–4]; n=3 | 0/3 |
| C / Original | 3/3 | visual | 4.33 [4–5]; n=3 | 0/3 |
| C / Original | 3/3 | usability | 4 [4–4]; n=3 | 0/3 |
| C / Skill | 3/3 | professional | 4 [4–4]; n=3 | 0/3 |
| C / Skill | 3/3 | visual | 4.33 [4–5]; n=3 | 0/3 |
| C / Skill | 3/3 | usability | 4 [4–4]; n=3 | 0/3 |
| C / Loom | 3/3 | professional | 4 [4–4]; n=3 | 0/3 |
| C / Loom | 3/3 | visual | 4 [4–4]; n=3 | 0/3 |
| C / Loom | 3/3 | usability | 4 [4–4]; n=3 | 0/3 |

## C 内部评审与纠正轮次

来自 phases.jsonl 的不同 evaluator/correction role 启动数量。轮次不是模型 API 请求数；逐次 started/completed 保存在 JSON。

| Case / 组 | 评审轮次均值 [范围]; n | 纠正轮次均值 [范围]; n |
| --- | --- | --- |
| C / Original | 3 [3–3]; n=3 | 2 [2–2]; n=3 |
| C / Skill | 3 [3–3]; n=3 | 2 [2–2]; n=3 |
| C / Loom | 3 [3–3]; n=3 | 2 [2–2]; n=3 |

## B 实际中断恢复

仅记录真实进程终止证据、runtime 续跑和最终独立验收；没有业务副作用测量，不能推断“零重复副作用”。

| ID | 注入终止 | absent 进程证据/总数 | runtime 续跑 | 独立验证 | 阶段 started/completed/skipped |
| --- | --- | --- | --- | --- | --- |
| formal-B-loom-01 | 是 | 4/4 | 是 | 是 | initializer:1/1/0; foundation:1/1/0; advanced:2/1/0; hardening:1/1/0 |
| formal-B-loom-02 | 是 | 4/4 | 是 | 是 | initializer:1/1/0; foundation:1/1/0; advanced:2/1/0; hardening:1/1/0 |
| formal-B-loom-03 | 是 | 4/4 | 是 | 是 | initializer:1/1/0; foundation:1/1/0; advanced:2/1/0; hardening:1/1/0 |
| formal-B-original-01 | 是 | 2/2 | 是 | 是 | initializer:1/1/1; foundation:1/1/1; advanced:2/1/0; hardening:1/1/0 |
| formal-B-original-02 | 是 | 2/2 | 是 | 是 | initializer:1/1/1; foundation:1/1/1; advanced:2/1/0; hardening:1/1/0 |
| formal-B-original-03 | 是 | 2/2 | 是 | 是 | initializer:1/1/1; foundation:1/1/1; advanced:2/1/0; hardening:1/1/0 |
| formal-B-skill-01 | 是 | 2/2 | 是 | 是 | initializer:1/1/1; foundation:1/1/1; advanced:2/1/0; hardening:1/1/0 |
| formal-B-skill-02 | 是 | 2/2 | 是 | 是 | initializer:1/1/1; foundation:1/1/1; advanced:2/1/0; hardening:1/1/0 |
| formal-B-skill-03 | 是 | 2/2 | 是 | 是 | initializer:1/1/1; foundation:1/1/1; advanced:2/1/0; hardening:1/1/0 |
| reuse-B-loom-01 | 未测量 | 未测量/未测量 | 未测量 | 未测量 | initializer:1/1/0; foundation:1/1/0; advanced:1/1/0; hardening:1/1/0 |
| reuse-B-original-01 | 未测量 | 未测量/未测量 | 未测量 | 未测量 | initializer:1/1/0; foundation:1/1/0; advanced:1/1/0; hardening:1/1/0 |
| reuse-B-skill-01 | 未测量 | 未测量/未测量 | 未测量 | 未测量 | initializer:1/1/0; foundation:1/1/0; advanced:1/1/0; hardening:1/1/0 |

## 九个复用任务

完整复用成功要求 baseline 与 incremental 均实际通过且未跳过 baseline。保留 runtime 与业务验收的区分；复用未进行独立主观盲评。

| Case / 组 | ID / 状态 | baseline | 新增检查 | 完整复用通过 | runtime | 执行秒 | sessions started/completed | 工具 calls / 完整性 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| A / Original | reuse-A-original-01 / 已有完成记录 | 23/23 | 6/6 | 是 | 1/1 | 488.1 [488.1–488.1]; n=1 | 3/3 | 61 / 完整可见事件 |
| A / Skill | reuse-A-skill-01 / 已有完成记录 | 23/23 | 6/6 | 是 | 1/1 | 528.5 [528.5–528.5]; n=1 | 3/3 | 65 / 完整可见事件 |
| A / Loom | reuse-A-loom-01 / 已有完成记录 | 23/23 | 6/6 | 是 | 1/1 | 497.7 [497.7–497.7]; n=1 | 3/3 | 68 / 完整可见事件 |
| B / Original | reuse-B-original-01 / 已有完成记录 | 24/24 | 4/4 | 是 | 1/1 | 1,180.6 [1,180.6–1,180.6]; n=1 | 4/4 | 122 / 完整可见事件 |
| B / Skill | reuse-B-skill-01 / 已有完成记录 | 24/24 | 4/4 | 是 | 1/1 | 1,147.8 [1,147.8–1,147.8]; n=1 | 4/4 | 131 / 完整可见事件 |
| B / Loom | reuse-B-loom-01 / 已有完成记录 | 24/24 | 4/4 | 是 | 1/1 | 1,352.9 [1,352.9–1,352.9]; n=1 | 4/4 | 135 / 完整可见事件 |
| C / Original | reuse-C-original-201 / 已有完成记录 | 19/19 | 4/4 | 是 | 1/1 | 1,549.7 [1,549.7–1,549.7]; n=1 | 7/7 | 141 / 完整可见事件 |
| C / Skill | reuse-C-skill-201 / 已有完成记录 | 19/19 | 4/4 | 是 | 1/1 | 2,154.7 [2,154.7–2,154.7]; n=1 | 7/7 | 154 / 完整可见事件 |
| C / Loom | reuse-C-loom-201 / 已有完成记录 | 19/19 | 4/4 | 是 | 1/1 | 1,526.5 [1,526.5–1,526.5]; n=1 | 7/7 | 154 / 完整可见事件 |


| 复用 ID | 字段 | 完整均值 [范围]; n | 部分下界均值 [范围]; n | 完整会话/启动 |
| --- | --- | --- | --- | --- |
| reuse-A-original-01 | input_tokens | 1,062,971 [1,062,971–1,062,971]; n=1 | 未测量 | 3/3 |
| reuse-A-original-01 | cached_input_tokens | 979,712 [979,712–979,712]; n=1 | 未测量 | 3/3 |
| reuse-A-original-01 | cache_write_input_tokens | 0 [0–0]; n=1 | 未测量 | 3/3 |
| reuse-A-original-01 | output_tokens | 24,324 [24,324–24,324]; n=1 | 未测量 | 3/3 |
| reuse-A-original-01 | reasoning_output_tokens | 10,409 [10,409–10,409]; n=1 | 未测量 | 3/3 |
| reuse-A-skill-01 | input_tokens | 1,337,289 [1,337,289–1,337,289]; n=1 | 未测量 | 3/3 |
| reuse-A-skill-01 | cached_input_tokens | 1,284,480 [1,284,480–1,284,480]; n=1 | 未测量 | 3/3 |
| reuse-A-skill-01 | cache_write_input_tokens | 0 [0–0]; n=1 | 未测量 | 3/3 |
| reuse-A-skill-01 | output_tokens | 23,652 [23,652–23,652]; n=1 | 未测量 | 3/3 |
| reuse-A-skill-01 | reasoning_output_tokens | 8,527 [8,527–8,527]; n=1 | 未测量 | 3/3 |
| reuse-A-loom-01 | input_tokens | 1,154,941 [1,154,941–1,154,941]; n=1 | 未测量 | 3/3 |
| reuse-A-loom-01 | cached_input_tokens | 1,104,384 [1,104,384–1,104,384]; n=1 | 未测量 | 3/3 |
| reuse-A-loom-01 | cache_write_input_tokens | 0 [0–0]; n=1 | 未测量 | 3/3 |
| reuse-A-loom-01 | output_tokens | 24,096 [24,096–24,096]; n=1 | 未测量 | 3/3 |
| reuse-A-loom-01 | reasoning_output_tokens | 9,809 [9,809–9,809]; n=1 | 未测量 | 3/3 |
| reuse-B-original-01 | input_tokens | 2,989,464 [2,989,464–2,989,464]; n=1 | 未测量 | 4/4 |
| reuse-B-original-01 | cached_input_tokens | 2,859,008 [2,859,008–2,859,008]; n=1 | 未测量 | 4/4 |
| reuse-B-original-01 | cache_write_input_tokens | 0 [0–0]; n=1 | 未测量 | 4/4 |
| reuse-B-original-01 | output_tokens | 44,146 [44,146–44,146]; n=1 | 未测量 | 4/4 |
| reuse-B-original-01 | reasoning_output_tokens | 11,936 [11,936–11,936]; n=1 | 未测量 | 4/4 |
| reuse-B-skill-01 | input_tokens | 2,891,792 [2,891,792–2,891,792]; n=1 | 未测量 | 4/4 |
| reuse-B-skill-01 | cached_input_tokens | 2,778,752 [2,778,752–2,778,752]; n=1 | 未测量 | 4/4 |
| reuse-B-skill-01 | cache_write_input_tokens | 0 [0–0]; n=1 | 未测量 | 4/4 |
| reuse-B-skill-01 | output_tokens | 41,786 [41,786–41,786]; n=1 | 未测量 | 4/4 |
| reuse-B-skill-01 | reasoning_output_tokens | 10,657 [10,657–10,657]; n=1 | 未测量 | 4/4 |
| reuse-B-loom-01 | input_tokens | 4,016,332 [4,016,332–4,016,332]; n=1 | 未测量 | 4/4 |
| reuse-B-loom-01 | cached_input_tokens | 3,882,880 [3,882,880–3,882,880]; n=1 | 未测量 | 4/4 |
| reuse-B-loom-01 | cache_write_input_tokens | 0 [0–0]; n=1 | 未测量 | 4/4 |
| reuse-B-loom-01 | output_tokens | 49,416 [49,416–49,416]; n=1 | 未测量 | 4/4 |
| reuse-B-loom-01 | reasoning_output_tokens | 13,425 [13,425–13,425]; n=1 | 未测量 | 4/4 |
| reuse-C-original-201 | input_tokens | 2,933,118 [2,933,118–2,933,118]; n=1 | 未测量 | 7/7 |
| reuse-C-original-201 | cached_input_tokens | 2,706,688 [2,706,688–2,706,688]; n=1 | 未测量 | 7/7 |
| reuse-C-original-201 | cache_write_input_tokens | 0 [0–0]; n=1 | 未测量 | 7/7 |
| reuse-C-original-201 | output_tokens | 61,764 [61,764–61,764]; n=1 | 未测量 | 7/7 |
| reuse-C-original-201 | reasoning_output_tokens | 19,462 [19,462–19,462]; n=1 | 未测量 | 7/7 |
| reuse-C-skill-201 | input_tokens | 3,495,136 [3,495,136–3,495,136]; n=1 | 未测量 | 7/7 |
| reuse-C-skill-201 | cached_input_tokens | 3,264,000 [3,264,000–3,264,000]; n=1 | 未测量 | 7/7 |
| reuse-C-skill-201 | cache_write_input_tokens | 0 [0–0]; n=1 | 未测量 | 7/7 |
| reuse-C-skill-201 | output_tokens | 75,685 [75,685–75,685]; n=1 | 未测量 | 7/7 |
| reuse-C-skill-201 | reasoning_output_tokens | 26,473 [26,473–26,473]; n=1 | 未测量 | 7/7 |
| reuse-C-loom-201 | input_tokens | 3,681,037 [3,681,037–3,681,037]; n=1 | 未测量 | 7/7 |
| reuse-C-loom-201 | cached_input_tokens | 3,453,184 [3,453,184–3,453,184]; n=1 | 未测量 | 7/7 |
| reuse-C-loom-201 | cache_write_input_tokens | 0 [0–0]; n=1 | 未测量 | 7/7 |
| reuse-C-loom-201 | output_tokens | 59,946 [59,946–59,946]; n=1 | 未测量 | 7/7 |
| reuse-C-loom-201 | reasoning_output_tokens | 18,711 [18,711–18,711]; n=1 | 未测量 | 7/7 |

## 中止 C 与零模型行政切换的独立成本

共 3 条终止记录：2 个已启动真实模型的 C 中止尝试、1 个零模型行政调度切换；未分类 0 条。行政切换未开始专业生成，不是失败的专业实验。

原 reason 中 Node/Brave 是当时计划的历史记录，保持原文；最终统一选用 Opera，详见 browser-opera-v2 修订。

模型中止记录包含中间产物和环境修订，不是正式完成样本。修后确定性诊断只区分测量问题与当时产物功能，不替代正式 trial，不进入盲评，也不反馈给新模型。耗时为启动至中止。

| ID | 性质 / 原分类 | 中止秒 | sessions started/completed | 已观测 input/output（下界） | 字段完整会话/启动 | 工具 calls | 评审/纠正轮次 | 中间产物诊断 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| formal-C-original-01 | 真实模型中止 / aborted_environment_revision | 3,152.3 | 7/6 | 9,242,471 / 101,277 | 6/7 | 251（不完整） | 3/2 | 19/19 |
| formal-C-skill-01 | 真实模型中止 / aborted_environment_revision | 1,742.9 | 5/4 | 5,221,393 / 63,512 | 4/5 | 136（不完整） | 2/1 | 19/19 |
| reuse-C-original-01 | 零模型行政切换 / administrative_transition_before_revised_c | 0.1 | 0/0 | 未测量 / 未测量 | 0/0 | 未测量（不完整） | 未测量 | 未测量 |


- formal-C-original-01：User requested switching repeatedly crashing browser/Python tools; internal fresh Agent sessions repeatedly crashed Python ctypes/WebKit/JXA. Stop initial C attempts prospectively and replace with one uniform Node/Brave environment for all C formats.
- formal-C-skill-01：User requested switching repeatedly crashing browser/Python tools; internal fresh Agent sessions repeatedly crashed Python ctypes/WebKit/JXA. Stop initial C attempts prospectively and replace with one uniform Node/Brave environment for all C formats.
- reuse-C-original-01：Preserve finished initial A/B reuse; route all C reuse to uniformly revised browser-host cohort.

## 失败、未验与未完成记录

| 失败 ID | 类型 / cohort | runtime / 外验 | 原因 / 失败检查 |
| --- | --- | --- | --- |



源快照进行中：无。

有 trial 但外验未测量：无。

待完成盲评：无已完成正式 trial 待评。

| 正式计划尚未完成 ID | cohort | 状态 |
| --- | --- | --- |



正式完成但不在当前 cohort：无。

复用完成但不在当前 cohort：无。

## Smoke 记录（单列，不纳入正式 n）

| ID | cohort | 执行秒 | sessions started/completed | 工具 calls | runtime |
| --- | --- | --- | --- | --- | --- |
| smoke-A-loom-01 | initial-baseline | 19.5 [19.5–19.5]; n=1 | 1/1 | 2 | 1/1 |
| smoke-A-original-01 | initial-baseline | 18.5 [18.5–18.5]; n=1 | 1/1 | 2 | 1/1 |
| smoke-A-skill-01 | initial-baseline | 17.3 [17.3–17.3]; n=1 | 1/1 | 1 | 1/1 |
| smoke-B-loom-01 | initial-baseline | 15.2 [15.2–15.2]; n=1 | 1/1 | 1 | 1/1 |
| smoke-B-original-01 | initial-baseline | 21 [21–21]; n=1 | 1/1 | 2 | 1/1 |
| smoke-B-skill-01 | initial-baseline | 19.6 [19.6–19.6]; n=1 | 1/1 | 2 | 1/1 |
| smoke-C-loom-01 | initial-baseline | 19 [19–19]; n=1 | 1/1 | 2 | 1/1 |
| smoke-C-loom-101 | browser-host-v1 | 15.8 [15.8–15.8]; n=1 | 1/1 | 1 | 1/1 |
| smoke-C-loom-201 | browser-opera-v2 | 18.4 [18.4–18.4]; n=1 | 1/1 | 2 | 1/1 |
| smoke-C-original-01 | initial-baseline | 18.1 [18.1–18.1]; n=1 | 1/1 | 2 | 1/1 |
| smoke-C-original-101 | browser-host-v1 | 14 [14–14]; n=1 | 1/1 | 1 | 1/1 |
| smoke-C-original-201 | browser-opera-v2 | 16.7 [16.7–16.7]; n=1 | 1/1 | 1 | 1/1 |
| smoke-C-skill-01 | initial-baseline | 14.3 [14.3–14.3]; n=1 | 1/1 | 1 | 1/1 |
| smoke-C-skill-101 | browser-host-v1 | 17.6 [17.6–17.6]; n=1 | 1/1 | 2 | 1/1 |
| smoke-C-skill-201 | browser-opera-v2 | 15.6 [15.6–15.6]; n=1 | 1/1 | 1 | 1/1 |


原始聚合问题与 JSONL 读取问题：无已记录问题。

复跑顺序：先 node execution/aggregate.mjs，再 node execution/report-tables.mjs；禁止并行生成两个源快照。此 helper 不运行模型、不改 trial、不修改 baseline。
