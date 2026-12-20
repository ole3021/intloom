# V2 工程经济与独立消费准备验证

此报告仅依据最终冻结的九包源文件、归档、已安装文件和无模型边界探针。没有读取或评判正在执行的专业任务成果；安装准备成功、真实模型执行成功、专业成果验收成功是三个不同结论。

## 已完成的独立消费验证

实际消费者路径为 /tmp/intloom-v2-consumer-2919f13e，macOS 规范路径为 /private/tmp/intloom-v2-consumer-2919f13e。九个能力归档和四个框架归档已复制到该目录，再由 npm 实际安装。保留的 npm stdout 为 “added 163 packages in 7s”。这是一次合并安装的报告时长，不能分配成某个组的冷启动耗时，也不是新消费者从接包到验收的用时。

本次独立复核结果：

- 9/9 能力包根是实体目录，全部内部文件仍位于消费者目录；无指向作者工作区的 symlink。
- 9/9 复制归档与作者交付归档逐字节相同，其 SHA-256 与最终 inventory 相同。
- 96/96 安装文件逐字节匹配归档中的对应文件；没有绝对作者源码路径。
- 45/45 共享资源 hash 与冻结来源相同。ESM、d.ts、schema reference、resources 都可在实际消费者树内解析。
- 6/6 Original/Skill 帮助命令退出 0；6/6 非法 caseId 在业务 I/O 之前被拒绝。
- 3 个 Loom 各完成 5 个定义级 schema 检查：空输入、错误 caseId、相对工作路径、非法 effort 被拒绝，最小合法输入得到默认 model/effort。共 15/15。
- 上述共有 27 个入口/边界检查，模型调用 0，产品目录写入 0。这不是新增的 27 个真实软件工程样本。

安装与归档证据见 consumption/verification.json；其中明确将 formal execution 标为本报告未评价。读取一次安装树不证明源仓库整体被隔离访问，也不证明后续所有环境都能安装。npm lock 的 packages 键使用 macOS ../../private/tmp 规范路径；依赖统计按实际存在的 package.json 计算，排除了锁文件中的未安装平台可选包。尚未验证复制该 consumer lock 后 npm ci 的可移植性。

## 共享专业工程成本

九包都包含相同的 5 个专业资源，实际只有一份独立编写的共享实现：

| 资源 | 物理行数 | 内容与责任 |
| --- | ---: | --- |
| main.mjs | 156 | 三案例的专业角色、Git 协调、阶段、checkpoint、验收交接与反馈循环，以及公共 I/O/记录/dispatch |
| agent.mjs | 33 | Codex CLI 宿主适配、专业提示边界、事件和 token 数据记录 |
| visual.mjs | 38 | 浏览器服务、截图、交互观察 |
| task-specifications.md + rubric.json | 130 | 等价任务知识、契约与质量标准，合计 13,802 bytes |

共享执行代码合计 **227 物理行、224 非空行、23,684 bytes**；加任务与 rubric 共 37,486 bytes。包内有 9 份副本，不能将 227×9 当成九次开发成本。

可按源码责任分段：main.mjs 中 A 专业编排 34 行、B 24 行、C 25 行，公共 I/O/Git/日志/任务/测试/dispatch 73 行；另有 Codex adapter 33 行及 browser support 38 行。这是可复核的物理分段，不是“纯业务代码”和“纯通用治理”的天然隔离：Git commits、feature checkpoints、测试和专业策略本来就混合在 Harness 中。物理行包含空行/注释，且多条语句和长 prompt 在同一行，因此 LOC 只是辅助体量，不是认知成本或质量评分。

为控制对照，A/B 包也携带未使用的 C 浏览器脚本和三个案例的完整任务文本。它使实现 hash 等价，但不是每个产品最精简的发布内容。不能据九个目录宣称九套独立算法实现；这是允许共享专业逻辑的 Controlled Packaging Comparison。

## 九包的实际封装成本

下面“wrapper 行”按作者源文件计数，未重复计算 Compiler 生成的 JS、d.ts、source maps。“配置行”只包括作者 package.json，以及 Loom 的 loom.yaml/tsconfig.json；README、SKILL.md 和 reference prose 单独记录在 JSON。

| Case | Group | 归档 bytes | 解压 bytes | 文件数 | wrapper 物理/非空行 | 配置物理行 | 直接 runtime 依赖 | 自动 check/build/pack ms |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| A | Original | 15,204 | 40,946 | 8 | 12 / 12 | 18 | 0 | 247 |
| A | Skill | 16,207 | 43,846 | 10 | 12 / 12 | 20 | 0 | 142 |
| A | Loom | 18,363 | 55,906 | 14 | 59 / 57 | 39 | 2 | 1278 |
| B | Original | 15,267 | 41,179 | 8 | 12 / 12 | 18 | 0 | 143 |
| B | Skill | 16,292 | 44,220 | 10 | 12 / 12 | 20 | 0 | 142 |
| B | Loom | 18,543 | 56,120 | 14 | 65 / 62 | 39 | 2 | 1176 |
| C | Original | 15,229 | 41,035 | 8 | 12 / 12 | 21 | 1 | 150 |
| C | Skill | 16,224 | 43,955 | 10 | 12 / 12 | 23 | 1 | 146 |
| C | Loom | 18,589 | 58,955 | 14 | 59 / 57 | 40 | 3 | 1207 |

Original 和 Skill 每包都是 1 个 12 行 CLI launcher；Skill 另有 SKILL.md 与 public contract reference。Loom 每包有 1 个 56 行 process/schema adapter，加 A/C 3 行 Code entry 或 B 9 行 Workflow entry。因此包级源码 wrapper 分别是 A/C 59 行、B 65 行。这里 Loom **增加**了 schema 和宿主桥接，没有删除共享 Harness；不能宣称本实验已经减少了专业编排 LOC。

三个 Loom 都有 SDK、Zod 两个直接 runtime dependencies；C 各组另外需要 playwright-core。Original/Skill 的 A/B 没有 npm runtime dependencies，但仍依赖 Node、Git、Codex CLI、订阅认证和可写文件系统，不能将“零 npm 依赖”写成“零环境依赖”。

在本次合并安装的实际依赖图中，能力包可达 runtime dependency 数为 Original/Skill A/B=0、C=1；Loom A/B=3、C=4。宿主另计：Kernel 可达 147 个、CLI 152 个实际安装 dependency nodes（均不含宿主本身，含本安装图解析到的 peer/optional dependency）。这不是为各包做独立最小安装的结果，也不是加载时内存或执行耗时；Code-only Loom 仍安装声明的 Kernel 依赖，但不能据此推导这些库都被实际加载。

整体冻结脚本的自动生成/check/build/pack 用时 **4,723 ms**。单包计时只是最后一次成功自动化运行的分段：Original 三包 540 ms、Skill 430 ms、Loom 3,661 ms；整体还包括公共脚本开销。它不包含前期研究、编写、失败重试和学习时间。实际开发、包装编写、调试及长期维护用时均为 **未测量**，机器 JSON 使用 null，没有填 0 或估计值。

已发生的可证实开发摩擦包括：开发依赖解析链接错误；通用 z.json() 输出穿过 Workflow 导致 TS2589，改成具体业务 summary schema 后通过；C 交接与视觉 acceptance 规则的收紧；均发生在正式执行之前，历史日志已保留。前两项与当前 Loom 开发工具链有关，后两项是共享专业 Harness 的工程成本。没有可靠的分离时钟来量化这些成本。

## 构建、安装与消费者必须理解什么

| 事项 | Original | Skill | Loom |
| --- | --- | --- | --- |
| 实际产物 | npm tgz，CLI + Harness +任务+README | 同等完整 tgz，加 SKILL.md/reference | Compiler 产物 tgz，manifest+ESM+d.ts+maps+资源 |
| 构建流程 | 拷贝冻结资源，检查 --help，npm pack | 同 Original，加 Skill 格式验证 | 拷贝资源，intloom check、build，npm pack |
| 安装前提 | Node/Git/认证 Codex；C 再装 playwright-core 和本地 browser | 同 Original；自动发现另需正确 Skill 放置位置 | 同专业依赖，再安装匹配 CLI/Kernel/SDK 与本地 archive overrides |
| 正常入口 | node bin/run.mjs --input FILE | node scripts/run.mjs --input FILE；或宿主发现后的 Skill 调用 | intloom run，取得 Run ID，再读 result |
| 配置概念 | task JSON、workspace/logs、model/effort、Git-history 授权 | 同 Original，加 Skill 安装/发现和 invocation | 同专业输入，加 package build、runtime dataDir、Run ID/outcome、env forwarding；B 再含 resume |
| 内部实现知识 | 正常调用无需改 Harness；失败排查需读 log | 同 Original；host可据 Skill 引导，但本项未做陌生宿主验证 | 正常调用无需改 Harness；需要知道通用 Run 契约，内部任务问题仍需专业日志 |

上述是根据交付文档和实际入口得出的步骤/概念清单，**不是陌生消费者试用时间的实测**。只有 npm install 和只读/边界探针已由本报告复核。模型 Smoke、首次专业成果和独立评价由主实验记录。Skill 的直接脚本消费与原生 Codex 自动发现须分开；没有发现过程证据不能写 Skill 已被宿主自动加载。

冻结 Loom README 没有 --env HOME/CODEX_HOME；Kernel 默认不转发它们。随后第二消费者在完整宿主中按原 README、没有任何 --env 首次调用成功，因此显式 HOME 转发不是已证明的本机必要条件，README 省略该参数也不是已证缺陷。主实验 driver 的环境转发只是其适配配置。跨环境行为及成功时凭据定位机制未调查，不能推测 fallback；详见文末反证增补。

C 的用户还需已有 Chromium-compatible executable；playwright-core 本身不安装浏览器。distribution README 说明 browserPath，包内通用 README 没有完整展开这个前提。浏览器路径默认 macOS Brave，换环境需提供路径；迁移代价未计时。

## B 恢复：两种 skip 机制的责任不同

Original/Skill 调用共享 longRunning(input, task) 时，循环先查 .v2/checkpoints/<phase>.json；已存在就写 skip_committed 并跳过。该自定义机制与 phase invoke、Git commit、feature-list/progress、checkpoint 写入都在同一个 Harness 中。它以 checkpoint 文件存在为条件，没有 Kernel 的 RUN/EXE/history/stop-proof 协议。

Loom B 是 initializer → foundation → advanced → hardening 四个 Code Steps。每个 Code 调同一个 Harness 的 --phase 单阶段入口；源码明确 **在传入 phase 时禁用上述自定义 skip**。因而续跑略过已完成阶段是 native Workflow step.commit 的贡献，不能归给 JSON checkpoint。各阶段仍会写专业 checkpoint/feature/progress，并由新 Codex session 恢复项目语义。Kernel 没有理解或替代专业进度内容。

这验证的是“保留完整专业 Harness，再借用原生阶段治理”的设计。共享 Harness 文件仍含全部 custom coordinator，Loom 包体没有删去它。只有运行路径的 skip 决策移交给 Kernel；没有证据支持声称本轮已减少所有恢复代码或维护成本。恢复途中未提交 step 的外部副作用仍可能需要 Harness/Agent 检查，Kernel 并不提供任意外部副作用 exactly-once。

## 契约与成果保障的归因

三个 Loom 的公开 schema 固定对应 caseId、绝对 workspace/logs、model/effort、gitCommits 等，Consumer 可加载定义进行机器验证；Original/Skill 的共用脚本只做 caseId/path 基础校验，并对 C 的 planner/reviewer handoff 做相同专业检查。后两组的 launcher 实际可转发 A/B/C 任一 caseId，Loom 入口则锁定本包案例。这是当前实现的边界丰富度差异，并不证明 Skill 不能携带 JSON Schema 或强制验证脚本。

Loom outputSchema 验证的是 summary 形状。A/B 的 internal_acceptance.passed=false，以及 C 的 accepted=false，仍然是合法结果。因此三组的运行技术成功均不能替代业务验收；Loom 没有仅凭 schema 自动提供专业质量门禁。

可归因给专业知识/Custom Harness：并行任务分配、Git isolation/integration/conflict、持久 feature list、fresh Agent context、专业角色分离、review feedback、visual interaction、acceptance standards。

可归因给 Codex Host/Model：真实代码推理、工具使用、上下文中的工程决策、输出质量、模型 token 报告。

可归因给 Skill：宿主可发现的说明入口、资源组织、可附带完整代码与专业方法。本轮未测自动发现收益。

可归因给 Specification/Compiler/Kernel：稳定包身份和公共定义、dependency/resource/declaration build 检查、Run/EXE/history/outcome、schema boundary、受管 command 生命周期，及 B 的原生 step commit/resume。A/C custom process 内部的各 Agent 不自动成为 Kernel Agent EXE，token/角色/子过程明细仍来自共享 Harness。

实验外的 kernel-driver.mjs 当前 128 行，承担模型实验的 Kernel 嵌入启动、快照和恢复观察；它不是能力包内容。真实消费者也可使用既有 CLI，不能把该研究控制器的全部代码算作每个 Loom 的必要产品成本。反过来，也不能隐去它在本轮实现公平对照、环境转发和观测时的适配作用。

## 当前能够支持的工程判断

九个归档都能独立安装且不依赖作者源码目录；Skill 确实可以携带与 Original/Loom 等价的完整 Custom Harness。Loom 相比两组增加了通用契约、构建检查和运行记录，B 有更明确的阶段继续接口；同时增加 wrapper、依赖和宿主配置，并未在本轮减少共享专业代码。

这些证据支持工程能力承载与标准化边界，尚不支持综合开发成本必然下降、陌生消费者更快、长期维护节省或专业成果更好。要得出后者，必须结合独立成果验收、真实运行的失败/恢复及不同消费者实验，不能从包装成功推出产品竞争优势。

## 后续实测更正：本机 CLI 无 HOME 转发也成功

第二消费者的独立 host-integration 验证提供了反面证据：按原 README 的 CLI 命令执行，**没有任何 --env 参数**，Run `b2feb8eb-81f7-49c0-8114-1e4515f0f915` 最终返回 ready/completed；随后消费者用 Node strict equality 验证 smoke-marker.json 为 {"ready":true}，没有 repair。对应真实记录为 `consumption/second-consumer/host-integration/loom/consumer.jsonl`，交叉记录为同目录的 `consumer-files/consumer-report.json`。

源码中 Kernel 默认不转发 HOME 的事实仍然成立，但“本机 CLI 必须 --env HOME 才能调用已登录 Codex”**不成立为必要条件**。本轮没有调查成功时的凭据定位或 fallback 机制，不能猜测原因。先前关于 README 省略环境转发的讨论应视为条件性的跨环境待验证问题，而不是已经证实的本机消费缺陷；不能用该疑问扣减已经成功的 README-only consumer 结果。实验 driver 显式转发 HOME 是其配置选择，不能解释成当前机器所有消费者的强制步骤。

该实测是能力入口和真实模型 smoke 的成功，不替代完整 query-engine 专业成果验收，也不证明所有平台/认证配置均有同样行为。
