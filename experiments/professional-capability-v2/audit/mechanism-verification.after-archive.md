# 机制执行证据核验

只读快照时间：2026-12-10T19:29:41.367Z。读取 27 个正式完成记录和 9 个复用完成记录；未完成和中止记录不混入。零新模型、零新浏览器。

已识别 177 个不同 thread ID，来自 177 条会话记录；重复 ID 0 个，缺失或冲突 0 条。底层 API 请求数未测量。

## A：真实并行与冲突

时间重叠来自 started/meta 生命周期，不能推导服务端同时推理。独立克隆由已执行 git clone 回执核对工作目录；冲突由失败 merge 与实际 git diff --diff-filter=U 输出交叉验证。

| ID | 重叠毫秒 | 独立 cwd | 独立 Git 克隆 | 真实 unmerged paths |
| --- | --- | --- | --- | --- |
| formal-A-loom-01 | 169834 / 已验证 | 已验证 | 已验证 | 已验证 / feature-registry.json |
| formal-A-loom-02 | 144569 / 已验证 | 已验证 | 已验证 | 已验证 / feature-registry.json |
| formal-A-loom-03 | 107983 / 已验证 | 已验证 | 已验证 | 已验证 / feature-registry.json |
| formal-A-original-01 | 123305 / 已验证 | 已验证 | 已验证 | 已验证 / feature-registry.json |
| formal-A-original-02 | 167437 / 已验证 | 已验证 | 已验证 | 已验证 / feature-registry.json |
| formal-A-original-03 | 141803 / 已验证 | 已验证 | 已验证 | 已验证 / feature-registry.json |
| formal-A-skill-01 | 192253 / 已验证 | 已验证 | 已验证 | 已验证 / feature-registry.json |
| formal-A-skill-02 | 146873 / 已验证 | 已验证 | 已验证 | 已验证 / feature-registry.json |
| formal-A-skill-03 | 137540 / 已验证 | 已验证 | 已验证 | 已验证 / feature-registry.json |
| reuse-A-loom-01 | 148398 / 已验证 | 已验证 | 已验证 | 已验证 / feature-registry.json |
| reuse-A-original-01 | 160030 / 已验证 | 已验证 | 已验证 | 已验证 / feature-registry.json |
| reuse-A-skill-01 | 124162 / 已验证 | 已验证 | 已验证 | 已验证 / feature-registry.json |

## A：Agent 内容合并与父层 Git 收尾

Agent 合并文件内容；父 Harness 的 add/commit 回执和当前 workspace、copied artifact 的索引状态另行核对。Agent 自报 false 不自动等于专业失败，更不能把父层提交写成 Agent 自己完成。父命令回执没有墙钟时间，Git commit 只有秒精度：只报告与 integrator 完成时间一致，不能声称亚秒顺序已直接测量。

| ID | Agent 编辑 registry 且最终含两模块 | 父层 add/commit | workspace / artifact 无 unmerged | Agent 自报 |
| --- | --- | --- | --- | --- |
| formal-A-loom-01 | 已验证 | 已验证 | workspace:已验证 / copied_artifact:未验证 | false |
| formal-A-loom-02 | 已验证 | 已验证 | workspace:已验证 / copied_artifact:未验证 | false |
| formal-A-loom-03 | 已验证 | 已验证 | workspace:已验证 / copied_artifact:未验证 | false |
| formal-A-original-01 | 已验证 | 已验证 | workspace:已验证 / copied_artifact:未验证 | false |
| formal-A-original-02 | 已验证 | 已验证 | workspace:已验证 / copied_artifact:未验证 | false |
| formal-A-original-03 | 已验证 | 已验证 | workspace:已验证 / copied_artifact:未验证 | false |
| formal-A-skill-01 | 已验证 | 已验证 | workspace:已验证 / copied_artifact:未验证 | false |
| formal-A-skill-02 | 已验证 | 已验证 | workspace:已验证 / copied_artifact:未验证 | false |
| formal-A-skill-03 | 已验证 | 已验证 | workspace:已验证 / copied_artifact:未验证 | false |
| reuse-A-loom-01 | 已验证 | 已验证 | workspace:已验证 / copied_artifact:未验证 | false |
| reuse-A-original-01 | 已验证 | 已验证 | workspace:已验证 / copied_artifact:未验证 | false |
| reuse-A-skill-01 | 已验证 | 已验证 | workspace:已验证 / copied_artifact:未验证 | false |

## Agent 自报成功、失败与缺失分母

这些是原始 Agent 自报字段的分布，独立于 runtime、内部评审和外部专业验收；0 个 true 可能是全部明确 false，不能解释为未测。

| 类型 | Case | n | true | false | 缺失或非布尔 |
| --- | --- | --- | --- | --- | --- |
| real_model | A | 9 | 0 | 9 | 0 |
| real_model | B | 9 | 9 | 0 | 0 |
| real_model | C | 9 | 9 | 0 | 0 |
| real_model_reuse | A | 3 | 0 | 3 | 0 |
| real_model_reuse | B | 3 | 0 | 3 | 0 |
| real_model_reuse | C | 3 | 3 | 0 | 0 |

## B：实际中断和恢复

initializer/foundation 不重跑依据阶段开始/完成事件、session 文件与中断时间，而非 runtime 成功。Loom 另核对 start/resume/finished 同 Run ID 与已完成步骤快照。Original/Skill 的 skip_committed 数独立呈现，Loom 没有该事件不补造。

| ID | SIGKILL/stop-proof | 前两阶段未重跑 | advanced 重试 | 同 Run 续跑 | 已完成步骤保留 | initializer / foundation start,complete,skip |
| --- | --- | --- | --- | --- | --- | --- |
| formal-B-loom-01 | 已验证 | 已验证 | 已验证 / 1 | 已验证 | 已验证 | initializer:1,1,0 / foundation:1,1,0 |
| formal-B-loom-02 | 已验证 | 已验证 | 已验证 / 1 | 已验证 | 已验证 | initializer:1,1,0 / foundation:1,1,0 |
| formal-B-loom-03 | 已验证 | 已验证 | 已验证 / 1 | 已验证 | 已验证 | initializer:1,1,0 / foundation:1,1,0 |
| formal-B-original-01 | 已验证 | 已验证 | 已验证 / 1 | 不适用 | 不适用 | initializer:1,1,1 / foundation:1,1,1 |
| formal-B-original-02 | 已验证 | 已验证 | 已验证 / 1 | 不适用 | 不适用 | initializer:1,1,1 / foundation:1,1,1 |
| formal-B-original-03 | 已验证 | 已验证 | 已验证 / 1 | 不适用 | 不适用 | initializer:1,1,1 / foundation:1,1,1 |
| formal-B-skill-01 | 已验证 | 已验证 | 已验证 / 1 | 不适用 | 不适用 | initializer:1,1,1 / foundation:1,1,1 |
| formal-B-skill-02 | 已验证 | 已验证 | 已验证 / 1 | 不适用 | 不适用 | initializer:1,1,1 / foundation:1,1,1 |
| formal-B-skill-03 | 已验证 | 已验证 | 已验证 / 1 | 不适用 | 不适用 | initializer:1,1,1 / foundation:1,1,1 |
| reuse-B-loom-01 | 不适用 | 不适用 | 不适用 / 未测量 | 不适用 | 不适用 | initializer:1,1,0 / foundation:1,1,0 |
| reuse-B-original-01 | 不适用 | 不适用 | 不适用 / 未测量 | 不适用 | 不适用 | initializer:1,1,0 / foundation:1,1,0 |
| reuse-B-skill-01 | 不适用 | 不适用 | 不适用 / 未测量 | 不适用 | 不适用 | initializer:1,1,0 / foundation:1,1,0 |

## C：独立会话、纠正和视觉证据

fresh 仅指不同 thread.started ID。PNG 存在及尺寸、browser observations、内部评审与最终外验分别保留；没有推定未记录的浏览器交互。不同验收口径出现差异如实报告，不互相覆盖。

| ID | fresh/不同 thread | review / correction 轮次 | 最多两次纠正 | 实际 visual capture | 最终内部 accepted / 外验 passed | 两种验收不同 |
| --- | --- | --- | --- | --- | --- | --- |
| formal-C-loom-201 | 已验证 / 7 | 3/2 | 已验证 | 已验证 | false/true | 是 |
| formal-C-loom-202 | 已验证 / 7 | 3/2 | 已验证 | 已验证 | false/true | 是 |
| formal-C-loom-203 | 已验证 / 7 | 3/2 | 已验证 | 已验证 | false/true | 是 |
| formal-C-original-201 | 已验证 / 7 | 3/2 | 已验证 | 已验证 | false/true | 是 |
| formal-C-original-202 | 已验证 / 7 | 3/2 | 已验证 | 已验证 | false/true | 是 |
| formal-C-original-203 | 已验证 / 7 | 3/2 | 已验证 | 已验证 | false/true | 是 |
| formal-C-skill-201 | 已验证 / 7 | 3/2 | 已验证 | 已验证 | false/true | 是 |
| formal-C-skill-202 | 已验证 / 7 | 3/2 | 已验证 | 已验证 | false/true | 是 |
| formal-C-skill-203 | 已验证 / 7 | 3/2 | 已验证 | 已验证 | false/true | 是 |
| reuse-C-loom-201 | 已验证 / 7 | 3/2 | 已验证 | 已验证 | false/true | 是 |
| reuse-C-original-201 | 已验证 / 7 | 3/2 | 已验证 | 已验证 | true/true | 否 |
| reuse-C-skill-201 | 已验证 / 7 | 3/2 | 已验证 | 已验证 | false/true | 是 |

## 未验证、证据不支持与边界

- formal-A-loom-01 / final_unmerged_state：未验证；详见 JSON evidence。
- formal-A-loom-02 / final_unmerged_state：未验证；详见 JSON evidence。
- formal-A-loom-03 / final_unmerged_state：未验证；详见 JSON evidence。
- formal-A-original-01 / final_unmerged_state：未验证；详见 JSON evidence。
- formal-A-original-02 / final_unmerged_state：未验证；详见 JSON evidence。
- formal-A-original-03 / final_unmerged_state：未验证；详见 JSON evidence。
- formal-A-skill-01 / final_unmerged_state：未验证；详见 JSON evidence。
- formal-A-skill-02 / final_unmerged_state：未验证；详见 JSON evidence。
- formal-A-skill-03 / final_unmerged_state：未验证；详见 JSON evidence。
- reuse-A-loom-01 / final_unmerged_state：未验证；详见 JSON evidence。
- reuse-A-original-01 / final_unmerged_state：未验证；详见 JSON evidence。
- reuse-A-skill-01 / final_unmerged_state：未验证；详见 JSON evidence。

重复 thread ID：[]。

缺失或冲突 thread：[]。

读取问题：[]。

所有输入 SHA256、逐会话 thread ID、阶段事件行号、命令回执、截图 SHA/尺寸与具体观测保留在 mechanism-verification.json。缺证据不会改判产品失败，也不会补造为已验证。此表没有验证所有业务副作用 exactly-once。

复跑：node execution/verify-mechanisms.mjs；仅重写 audit/mechanism-verification.json 和 .md。
