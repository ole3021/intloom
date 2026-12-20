# Interloom V2：当前实现审计

本报告依据本轮开始时的当前工作区源码、重新构建的框架和新建探针。未读取、复用或修改 `experiments/loom-vs-skill` 的实现、任务、数据、Evaluator、Executor 或结论。按要求读取 `.design-notes/README.md`，但未将其历史基线或设计条目当成当前实现证据。

## 基线与证据范围

- Git SHA：`2919f13e0de843e2c036c3068b5b6e7e2bd01e40`。
- 声明格式：`0.6`。SDK、Compiler、Kernel、CLI 的 package version 均为 `0.6.0`；这不证明已公开发布。
- 开始时 Git 状态为 `?? experiments/`，已有旧实验目录；本轮只新增独立 V2 内容。审计结束时 tracked staged/unstaged diff 均为空。
- 本机：Darwin arm64，Node `v26.13.0`，Bun `1.4.4`，Codex CLI `0.174.0-alpha.17`。更多机器数据见 `environment-and-tests.json`。
- 审计与探针真实模型调用数为 **0**。正式模型的名称、版本和推理配置由主实验单独核验，不能从 Codex CLI 版本推导。
- 本轮重新执行 SDK、Compiler、Kernel、CLI 的 `build` 脚本，均成功；随后运行四包各自 `test` 脚本。SDK 8、Compiler 37、Kernel 130、CLI 28，共 **203 tests、203 pass、0 fail、0 skipped**。测试是真正执行，不是 Turbo 缓存；未调用 Turbo。
- 未运行 root `verify`、站点构建、根级 archive-consumer tests、远程 CI、发布或多 Node/多平台矩阵。正式 V2 包的独立分发消费由主实验另行验证。

测试命令：`bun run --cwd packages/loom-sdk test`、`bun run --cwd packages/compiler test`、`bun run --cwd packages/kernel test`、`bun run --cwd apps/cli test`。对应完整日志位于本目录。Kernel 的测试脚本会先再次构建 Kernel。

## 能力分类

“Implemented and Verified”在此仅指所列的本地确定性测试或新探针覆盖，不等于真实专业模型成果验证。

| 能力 | 分类 | 当前事实、源码与验证证据 |
| --- | --- | --- |
| Loom Specification / Manifest | Implemented and Verified | SDK `src/loom/manifest.ts:21` 使用 strict schema，声明格式固定 0.6，单 public entry，可选 adapter、resources、permissions、output；SDK 8 tests 和 Compiler 37 tests。 |
| Package identity / structure | Implemented and Verified | Compiler `src/output/manifest.ts:9` 写入实际 npm name/version、明确 module/export/kind；`:61` 只导出 package entry 与 `./loom.json`。新 Code probe 的实际 dist 已生成。 |
| SDK shared author contracts | Implemented and Verified | `packages/loom-sdk/src/exec/code.ts:32`、`agent.ts:63`、`workflow.ts:126` 提供定义函数；SDK 不依赖 Kernel，Kernel/Compiler 都依赖 SDK。 |
| Compiler source/build | Implemented and Verified | `prepare.ts:9`→`analyze-source.ts`→`assemble.ts`→`verify.ts`；检查源类型、公共声明、resources、imports，两次独立 definition inspection；`build.ts:5` 才替换正式输出。Compiler 37 tests。 |
| Compiler atomicity | Partially Implemented | preparation 失败保留旧 dist；已经开始替换 dist 后写失败则不保证旧产物，正式测试 `authoring.test.ts:21` 明确验证旧输出已被移除。不是任意故障的原子发布。 |
| Code entrance | Implemented and Verified | `kernel/src/executions/call.ts:164` 准备公共 schema，再 `execCode:220` 调用；`execute.ts:3` 为 thin fn call；本轮新 Code probe 实际 4 条最终验证 RUN。 |
| Agent entrance | Implemented and Verified | `executions/agent/call.ts:40/90` 加载入口、Skill、工具、JSON guidance 和最终 schema；现有 `agent-entry/agent-tools/agent-responses` 测试通过，但本审计没有调用真实模型。 |
| Workflow entrance | Implemented and Verified | `executions/workflow.ts:29` 串行执行平面 Steps，输入/输出变换、schema、route、step.commit；本轮新两步 Workflow 被真实 SIGKILL 后续跑成功。 |
| Nested / parallel / backward Workflow | Missing | SDK `exec/workflow.ts:61` 的 exec 只接受 Code 或 Agent；`:85` 起只允许向前 route。没有 nested、原生并行 DAG、循环 DSL。可在 Code Harness 内实现，不能据此断言包无法承载。 |
| Agent Skills & same-Loom tools | Implemented and Verified | Compiler `resources/skills.ts` 收集完整 Skill material；Agent `call.ts:168` 读取 SKILL.md 到 instructions；工具仍在 Run Context 中执行。脚本不自动执行。现有测试通过。 |
| Custom code / custom Harness | Implemented and Verified | `context.process.run` 可运行资源中的外部脚本；新 probe 的 `harness.mjs` 被 actual build 打包并由 Kernel managed process 执行。复杂多 Agent 业务仍需主实验验证。 |
| Direct native filesystem/process import | Partially Implemented | Compiler `typescript.ts:321-350` 拒绝 `fs`、`fs/promises`、`child_process` 的静态或 literal import，报 `UNMANAGED_CAPABILITY`；需 Context I/O 或包内 resource script。不是 OS sandbox，也不扫描所有第三方依赖的内部行为。 |
| External Agent invocation | Partially Implemented | 可以用 managed command 调用 Codex 等外部 Agent Host；此审计仅验证实际外部 Node process。没有原生 Codex subscription adapter；native Agent 使用 Mastra provider 适配器。真实 Codex 调用由主实验记录。 |
| Dependency management | Implemented and Verified | `typescript.ts:329/379` 要求 runtime imports 在依赖中；`declarations.ts` 校验 public declaration dependencies。新 probe 开发使用正式测试同样的 node_modules junction；这部分不能算干净安装。 |
| Package distribution | Implemented and Verified | build 生成独立 npm 结构、ESM、d.ts、maps、resources、README 和 consumption metadata；当前 V2 干净 npm archive 安装不由本审计声称。 |
| Installation/acquisition | Implemented and Verified | `installations/acquire.ts:77-147` 通过 npm 安装/切版本，阻止正在使用的安装被替换；`npm.ts` discovery/select；acquisition/npm-loom/installations tests 通过，测试中包含隔离 fixture，不等于公开 registry 验证。 |
| CLI run/query/configuration | Implemented and Verified | `apps/cli/src/run.ts` 提交本地 service，manage 查询；28 CLI tests 通过。`run --json` 只返回 ID，`result ID --json` 才返回 Outcome。 |
| CLI publish / App run | Designed but Not Implemented | 当前 `docs/loom-authoring/references/status.md` 明确未实现；CLI 现有命令无 publish。不能制造命令或把本地包当公开发布。 |
| Input / Output schema | Implemented and Verified | `call.ts:111/188/252` async schema + JSON boundary。新 probe 空 message 产生 validation failed；output schema 在返回后校验。Agent resultSchema 提供 guidance 并最终验证，不自动修复非法回复。 |
| Runtime Context | Implemented and Verified | SDK `exec/context.ts:43` 暴露 signal、fs、process、user、storage、kernel/loom/runtime；Kernel `executions/context.ts:12` 经 IPC 绑定当前 Run。新 probe 实际使用 fs/process/storage。 |
| Lifecycle / cancellation | Implemented and Verified | `runs/lifecycle.ts:73`、`runtime.ts:109`、`executions/process/launch.ts:6`；runtime/tools/recovery tests 验证正常停止、强杀、错误、问题清理。 |
| Persistence / History | Implemented and Verified | `persistence/schema.ts` 存储 RUN、EXE、event；`data.ts` 查询；`store/sqlite.ts:44` KV；新 probe host reopen 后 Loom KV 由 1 变为 2，history 和 EXE 可读。 |
| Recovery / continuation | Partially Implemented | 已实现 Workflow 当前未提交 Step 的 explicit resume，已提交 step 不重做；HTTP host 验证旧 worker/group 停止后自动 settle，embedded host 要独立确认停止；Code/Agent 不支持同 Run resume。不是任意 custom Harness 的自动 checkpoint。 |
| Acceptance / outcome assurance | Partially Implemented | 已有边界 schema、delivery/declared outputs、执行状态与用户业务 Outcome；`runs/outcome.ts:8` 把 succeeded 投影为 completed，不代表业务目标正确。专业标准、测试、独立验收和反馈循环由包作者实现。 |
| User interaction | Implemented and Verified | `tools/interactions.ts:30` 维护问题与答案 schema，`runtime.ts:735` submitAnswer；问题持久化与 CLI answer 由现有测试验证。 |
| Cross-Loom invocation / composition | Designed but Not Implemented | 文档列明 cross-Loom runtime 尚未实现；SDK Context 没有 child Run API。外部 CLI/Kernel client 可以作为 adapter，但本审计未验证这种组合，更不能称为 native composition。 |
| Remote execution | Missing | 当前 CLI service 为本地 loopback；没有现成的远程部署/执行入口。无 Kernel 的完整执行未验证。 |
| Supported platform/runtime portability | Implemented but Unverified | package engines 声明支持 Node 22/24/26；本次仅验证 Mac arm64 + Node 26.13.0，未验证 Linux、Windows 或其他 Node 版本。 |

## 对三个专业案例有直接影响的边界

### 外部 Harness 可承载，但治理可见性有限

Custom Harness 可以作为 `resources` 中的 Node/Python/其他本机脚本，通过 Code 的 `context.process.run` 启动。这保留原始算法、Git 协作、多 Agent 调度、进度文件及测试机制，不必重写框架。Compiler 不把资源脚本当源 entry 编译；该脚本内的原生 fs/child_process 是外部工具自己的执行机制，Kernel 记录其 managed command，而非每个内部 Agent 的 EXE。

Kernel 原生贡献包括 Run 身份、Schema 边界、受管过程、取消、持久化 history、files 和 failure。它不会自动读懂自定义 Harness 的 feature list、Agent sessions、Git conflict、内部 retry、token usage 或专业验收。要让这些内部事实可审计，Harness 自己需要 JSONL/state/evaluation logs。不要将这部分 LOC 或成果归功于 Loom。

`context.process.run` 默认 stdout+stderr 总计上限 1 MiB；可指定 `maxOutputBytes`。它对非零 exit 返回 receipt，不自动抛错，Code 必须按业务决定何时失败。命令执行 `shell:false`，取消先 SIGTERM、250ms 后 SIGKILL；POSIX command 是独立 process group，command leader 正常结束也会清理其后代。因此专业 Harness 应以前台等待所有 Agent 完成，不能启动后台 Agent 后提前退出。

### 环境与模型公平性

`runtime.ts:247` 默认只向 Code/command 提供 PATH 和 Run 的 TMPDIR/TMP/TEMP，加显式 env。HOME/CODEX_HOME 不自动继承。通过 CLI `--env HOME` 或 driver `--env HOME` 传入路径可以复用既有 Codex 会话；只有实际存在时才传 `CODEX_HOME`，不复制或记录认证文件。所有正式组应记录环境差异。

原生 Agent 的 `thinking` 仅 low/medium/high，是宿主模型用途映射，不是 Codex xhigh 参数。`executions/agent/model.ts:78-90` 设置 maxRetries=0、有工具 maxSteps=5，无工具 maxSteps=1；`runs/lifecycle.ts:64` 限 8 次工具调用。当前公开 `startServer` 不暴露任意 AgentAdapter 配置（内部 openRuntime 测试入口可注入，但不能冒充稳定 public API）。使用同一 Codex Custom Harness 进行控制封装实验可避免这些宿主能力差异；同时限制了对原生 Agent 最佳实践的外推。

### 恢复的实际粒度

原生 Workflow 的 step.commit 是继续执行的边界。中断中的未提交 Step 会重试，先前完成的 Step 可略过；未提交 Step 已写的文件和 KV 不回滚。所以它提供 durable execution facts，并不保证 exactly-once 外部副作用。

Code entry 内整个 Harness 只是一项 Code EXE，Kernel 不知道内部哪个 Agent 完成。仅用 Code wrapper 时，恢复靠 Harness 自己的 progress/git/session；B 案例若自然分为 initializer/foundation/advanced/hardening，平面 Workflow 能分别持久化这些阶段。没有必要为 A/C 的内部并行/评价循环额外堆砌 Workflow。

## 新建探针与失败记录

### Code / subprocess / KV / schema

执行 `node experiments/professional-capability-v2/audit/probes/run.mjs`。最终 `probe-run-4.log` 及 `probes/probe-results.json` 保存 4 个检查、4 个 RUN：

1. 构建后的资源脚本真实执行，返回 `external-process-ok`，output schema 通过，fs.save 产生 1 个确认收据。
2. 关闭并重启 host，另一个 Run 读取同 Loom KV 的 prior=1，写 current=2。
3. message 空字符串导致 `validation` failed，业务函数不执行。
4. 外部脚本 exit 7，Code 主动抛错，Run failed；外层 message 为 `Code execution failed`，cause.message 保留 `Harness failed: exited/7`。

开发探针的三个失败都保留：第 1 次 import 相对路径多了一层；第 2 次开发 package 未装/链接 SDK/Zod 且 Node types 未启用；第 3 次错误地期待最外层 message 就是业务 message，4 个 RUN 实际已执行，最后断言失败。修正后重跑 4 个 RUN，因此此 probe 的实际 RUN 总数为 8，最终独立检查为 4。它们均为确定性验证，**0 模型调用**。

### 通用 Kernel driver

`../harness/kernel-driver.mjs` 只使用当前 public `startServer` 和其公开方法，未复写 Kernel。它支持：

```sh
node experiments/professional-capability-v2/harness/kernel-driver.mjs start \
  --built /absolute/built-package --work-dir /absolute/task \
  --data-dir /absolute/kernel-data --input-file /absolute/input.json --env HOME

node experiments/professional-capability-v2/harness/kernel-driver.mjs resume \
  --run-id RUN_ID --work-dir /absolute/task --data-dir /absolute/kernel-data \
  --processes-stopped --env HOME
```

`settle` 同 resume 参数，但只 finalizes interrupted Run，不继续业务。每 500ms 原子写 `.v2-kernel.json`，记录 runId、PID、RUN record、EXEs、详细 History、Outcome、时间和传入环境变量的名称，不记录其值。stdout 以 JSONL 输出 accepted/finished；只有 completed 退出 0。可选 `--kernel-module /absolute/consumer/node_modules/@intloom/kernel/dist/index.js` 指定干净消费者安装的 Kernel；默认使用当前工作区的 Kernel public dist。driver 本身不放入能力包。

Embedded host 没有 HTTP service 自动停止核验。实验控制器必须真实终止旧 driver、记录的 Code worker 和 detached command groups，并独立确认全部停止，才能传 `--processes-stopped`；driver 还检查所记录 PID/进程组均 absent。此选项是调用方对公开嵌入 API 的事实确认，不是从模型输出推测恢复安全。

新 driver 两次默认模块 Code smoke 均成功，第二次验证最终快照含 ready/completed、1 EXE、23 History entries。第一版 smoke 暴露最后快照可能早于 completed；已修正 driver 在退出前再次记录最终快照。另一次显式 `--kernel-module` 路径 smoke 成功，保留 `driver-module-smoke.log`；这不是独立 archive 安装的验证。

### 真实 SIGKILL / restart / Workflow continuation

执行 `node .../audit/probes/verify-driver.mjs`，使用本轮新建的两步 Workflow。第一步增加持久 KV；第二步启动真实 Node process 等待本地 release marker。观测到第二步及已注册 process 后 SIGKILL driver、Code worker 与 command group，确认均停止后重新启动 driver resume。

- 最终证据：`probes/driver-recovery-results.json`、`driver-recovery-2.log`。
- Run ID：`5611f87e-51d1-42b8-9e66-d7e850081ba7`，恢复前后保持相同。
- 原 driver exit：`[null, "SIGKILL"]`；恢复 driver exit：`[0, null]`。
- 最终 Outcome：completed，`initializerRuns=1`，`text=resumed-complete`。
- EXE 数为 3：已提交 initialize、被中断 finish、重试 finish；初始化未重复。
- 这是**真实进程中断、确定性工具执行**，不是模型长周期开发成果，不能计入正式 B 模型样本。
- 第一次 controller 因误读 `workflow.current` 的公开类型（实际是 string）未识别等待状态，断言失败；已终止该次作用域内遗留进程，保留 `driver-recovery.log`。修正字段后重新独立执行成功。

## Specification 与 Kernel 的耦合

独立价值已有源码与构建支持：标准 npm 身份/version、public entry、资源和依赖、schema references、shared SDK reader；SDK 无 Kernel 依赖，消费者可以检查 manifest 和 public definitions。

但 `loom.json` 不是整个能力的自包含 JSON。输入/输出 Zod schemas、Code functions、dynamic instructions、Workflow transforms 仍是 executable modules。外部完整 executor 需要实现 Context、JSON边界、Workflow commit/recovery、tool behavior、usage/history/outcome 等语义。当前实验没有证明开放规范已获得多宿主互操作；不能把 npm 包可独立安装等同于完整 Runtime Independence。

## 审计可支持与不能支持的结论

可支持：当前框架能构建运行自定义工具资源、提供通用执行事实与边界；平面 Workflow 原生恢复确实可以跳过已提交阶段；Schema 和 runtime success 与专业验收有明确区别；完整工程逻辑无需因缺少原生多 Agent API 就被判无法封装。

不能单凭本审计支持：三个复杂案例已经完整承载；真实模型质量更高；Loom 比 Skill 更省钱或更可靠；外部消费者无需环境配置；长期维护成本下降；跨能力组合或跨 Runtime 已成立。这些判断必须引用主实验的真实模型、归档消费和独立评价数据。

## 后续实测更正：本机 CLI 无 HOME 转发也成功

第二消费者的独立 host-integration 验证提供了反面证据：按原 README 的 CLI 命令执行，**没有任何 --env 参数**，Run `b2feb8eb-81f7-49c0-8114-1e4515f0f915` 最终返回 ready/completed；随后消费者用 Node strict equality 验证 smoke-marker.json 为 {"ready":true}，没有 repair。对应真实记录为 `consumption/second-consumer/host-integration/loom/consumer.jsonl`，交叉记录为同目录的 `consumer-files/consumer-report.json`。

源码中 Kernel 默认不转发 HOME 的事实仍然成立，但“本机 CLI 必须 --env HOME 才能调用已登录 Codex”**不成立为必要条件**。本轮没有调查成功时的凭据定位或 fallback 机制，不能猜测原因。先前关于 README 省略环境转发的讨论应视为条件性的跨环境待验证问题，而不是已经证实的本机消费缺陷；不能用该疑问扣减已经成功的 README-only consumer 结果。实验 driver 显式转发 HOME 是其配置选择，不能解释成当前机器所有消费者的强制步骤。

该实测是能力入口和真实模型 smoke 的成功，不替代完整 query-engine 专业成果验收，也不证明所有平台/认证配置均有同样行为。

## 后续实测增补：无 Kernel 的有限 Code 适配

[外部 Executor 探针](../external-executor/report.md)在独立consumer中仅安装冻结A Loom 1.0.0、SDK 0.6.0及semver/Zod，共4包，没有安装/import/start Kernel。69行partial host通过公开package exports、SDK `readDefinition/readSchema`和输入/输出schema，适配当前Code实际访问的mode/signal/tempDir/fs.write/process.run；9项确定性检查及唯一一次真实astra/xhigh marker调用均通过。对应session观测workspace-write/never，宿主没有降低nested Codex权限；92个能力/SDK安装文件与归档逐字节一致。

因此早期“没有外部执行实测”的范围需更新：本次已经存在当前单Code有限接口互操作的直接证据。但完整CodeContext还要求Kernel身份、运行信息及完整工具等语义，probe未实现且对未支持成员显式报错；它没有运行History/Store/delivery、Workflow/Agent/recovery。外部host自己承担进程/临时文件/schema/证据管理，并继承当前宿主环境，不能视作Kernel治理等价。完整Runtime Independence和多平台任意包互操作仍未验证；此1次transport smoke不进入正式或复用专业结果分母。
