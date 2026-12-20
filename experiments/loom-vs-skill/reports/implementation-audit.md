# Current implementation audit

审计日期：2026-12-10（Asia/Shanghai）。源码基线：`2919f13e0de843e2c036c3068b5b6e7e2bd01e40`，提交主题 `chore: improve the logic for executation and build`。开始时 `git status --short` 无输出。当前框架包版本为 `0.6.0`，声明格式为 `0.6`。本审计没有修改框架源码，没有发布、提交或推送。

**结论：当前 IntLoom 已有可运行的 Code、Agent、串行 flat Workflow、Schema 边界、持久状态、History 和 Workflow Step 续跑。它还不是通用自主 Agent Harness，也没有声明式业务 Acceptance 门禁。** 技术执行成功、文件声明检查、业务结果和独立验收必须分别记录。

本报告以当前源码和本次新执行的测试为依据。已阅读设计索引以定位问题，但不以历史设计或旧实测证明当前能力。路径均相对于 repository 根目录；机器可读摘要见 [implementation-evidence.json](../audit/implementation-evidence.json)。

## 本次验证范围

开发工具：Bun `1.4.4`，执行工具：Node `v26.13.0`，macOS arm64。先新构建 SDK 和 Compiler，再执行各包脚本；Kernel 的 test 脚本会先重新 build。没有使用 Turbo 缓存结果。

| 命令 | 本次结果 | 覆盖与日志 |
| --- | --- | --- |
| `bun run --cwd packages/loom-sdk build` / `typecheck` / `test` | 构建、类型通过；8/8 测试通过 | 定义读取、Code/Agent/Workflow、JSON、Outcome；[test log](../logs/audit-sdk-test.log) |
| `bun run --cwd packages/compiler build` / `typecheck` / `test` | 构建、类型通过；37/37 测试通过 | 实际临时项目的检查、构建、声明、资源、失败保护；[test log](../logs/audit-compiler-test.log) |
| `bun run --cwd packages/kernel typecheck` / `test` | 类型、内含构建通过；130/130 测试通过 | 真实 Node worker/SQLite/本机服务/恢复/工具，模型部分使用脚本化适配器；[test log](../logs/audit-kernel-test.log) |
| `bun run --cwd apps/cli build` / `test` | 构建通过；28/28 测试通过 | CLI 命令、输入、交互、服务/结果边界；[test log](../logs/audit-cli-test.log) |

共 **203/203** 个现有包测试通过，0 失败、0 跳过。这是框架包与 CLI 的本机验证，不能替代本实验的业务成果评估。未执行根 `bun run verify`、独立 npm archive 消费套件、Linux、Node 22/24、真实供应商调用或发布验证。初始审计只检查凭据类环境变量是否存在，没有输出其值或读取用户数据库配置。后续获授权执行的 Codex CLI 最小模型探测见下文；环境变量存在本身不证明 Kernel 供应商兼容性。

## 能力清单

Implemented 表示本报告所限定的能力经过本次现有测试验证；不表示整个领域已经完备。Partially Implemented 表示明确存在实现和缺口；Designed 只用于规范已描述但当前执行器不接受的能力。

| 领域 | 判断 | 当前行为、证据与边界 |
| --- | --- | --- |
| Loom Specification | Partially Implemented | 规范主体在 `docs/loom-authoring/references/`，机器契约在 SDK；`loom/manifest.ts:21`、`loom/read.ts:45`。可读、可执行，但完整定义需要导入 JavaScript/Zod；未定义运行时一致性等级。 |
| Package Structure | Implemented | ESM、`package.json` 身份、`loom.json`、入口导出、资源与类型声明；Compiler `output/manifest.ts`、`components/inspect.ts:61`，Compiler 37 测试覆盖。独立 archive 在本轮未重验。 |
| Manifest | Implemented | `schemaVersion: 0.6`，entry、agent、fromEntryInput、usage、permissions、output、resources；SDK `loom/manifest.ts:21`、`loom/compiled.ts:33`。严格对象，不接受任意新 DSL 字段。 |
| Input / Output Schema | Implemented | Code/Step 的 `parseBoundary` 与 JSON 传输检查；`executions/call.ts:111,224`。Agent 最终 JSON 解码和原 Zod schema 校验在 `executions/agent/call.ts:289`。无效结果失败，不自动修复。 |
| Delivery Contract | Partially Implemented | `fs.save` 记录交付回执；`runs/outputs.ts:29` 检查 Code 声明路径。路径存在性不是业务验收；缺失文件不把 execution 改为失败。 |
| Compiler | Implemented | `prepare.ts:9` 串联 resolve/analyze/assemble/verify，`verify.ts:5` 第二次加载并检查稳定性。检查类型、依赖、资源和定义，不调用业务函数，不保证业务正确，也不是安全沙箱。 |
| Kernel | Implemented | `runtime.ts:103` 的 `startServer`、Run 生命周期、进程隔离管理、SQLite 数据与本机服务均有本次测试。仅支持 macOS/Linux；并非操作系统权限沙箱。 |
| Agent Runtime | Partially Implemented | `executions/agent/call.ts` + `agent/model.ts:16` 接 Mastra，支持指令、工具、Skills、结构化结果和用量记录。真实供应商兼容性本轮 Unverified；无原生长时会话压缩/恢复或多Agent协作协议。 |
| Code Execution | Implemented | `execCode` 包装薄执行边界、Schema、取消与元数据；`executions/process/` 管理 Node worker。`code-boundary.test.mjs`、`runtime.test.mjs` 覆盖实际进程。 |
| Workflow Execution | Partially Implemented | SDK `exec/workflow.ts:61` 与 Kernel `executions/workflow.ts:29` 实现串行、向前分支、Step commit。无 backward loop、fanout/join、嵌套 Workflow 或跨 Loom 执行。 |
| Skills & Tools | Implemented | Compiler 打包选择的 Skill，Kernel 加载 SKILL.md 正文；`agent/call.ts:168`。Code tools 同包声明并被校验、串行执行、记录。Skill 资源不全部进提示，脚本不自动运行。 |
| Acceptance | Missing | `manifest.ts:21` 无 acceptance 字段，也无统一业务验收门禁。作者可用 Code、Zod 或测试脚本实现；这是能力包自己的业务逻辑，不是 Kernel 通用 Acceptance。 |
| Runtime State | Implemented | Run/EXE/Step、Run/Loom KV；`runs/records.ts:48`、`store/sqlite.ts:13`。持久化测试验证重开与隔离。不会持久化任意 JavaScript 调用栈。 |
| Journal / History | Implemented | 当前名称为 History；`runs/records.ts:72` 追加事实，`runs/rebuild.ts:14` 重建，状态变更同事务提交。记录步骤/工具事实，不是完整模型 token 级轨迹。 |
| User Interaction | Implemented | `tools/interactions.ts:30` 支持题号、schema 校验、草稿纠正、defer/skip；`runs.test.mjs:147` 验证跨进程执行语义。外部宿主仍需实现适配。 |
| Error Handling & Recovery | Partially Implemented | `errors.ts:39` 分类错误；`runtime.ts:619` 显式重试失败/中断 Workflow Step。已提交 Step 复用；Code/Agent entry 无 continuation；不恢复模型上下文、不回滚副作用。 |
| SDK & CLI | Implemented | SDK `src/index.ts` 与 framework 子入口；CLI `command.ts:137`、`run.ts`、`manage.ts`、`init.ts`。本次测试覆盖 init/check/build/run/state/result/answer/resume 等。Desktop Kernel 集成未实现。 |
| Package Installation & Distribution | Partially Implemented | 本地构建加载、npm 发现/获取已实现，`installations/acquire.ts:77`；现有隔离 npm 夹具测试通过。没有 publish CLI，未验证真实 registry 发布或跨机安装。 |
| Parallel Agent Coordination | Missing | `runs.test.mjs:9` 证明可并发独立 Runs；单包 Workflow 仍串行。无内建任务锁/Git merge/子Agent fanout/join。外部自建协调属于 custom harness，不能记为 Kernel 已有能力。 |
| Declarative Budget | Partially Implemented | 工具调用上限 8，模型 steps 有工具为5、无工具为1，maxRetries=0；详见下一节。没有可由 Loom 声明的 token、费用、总时间与重试预算统一契约。 |
| Nested Workflow / Cross-Loom | Designed | authoring components 文档描述后续目标，但当前 `workflow.ts:69` 只接受 Code/Agent exec。不能用文档目标当可运行功能。 |

## 四项重点审计

### 1. Acceptance 不等于 Runtime success

`packages/kernel/src/runs/outputs.ts:37` 只为 Code entry 遍历 manifest.output。检查文件/文件夹类型、工作目录包含关系、文件夹非空；不运行 acceptance 脚本，也不审查内容。`collectOutputs` 返回的 `execution` 是原结论（第90–102行），`outputs.status` 则可能为 `incomplete`。现有 `packages/kernel/test/runs.test.mjs:212` 明确测试这种独立关系，本次通过。

Workflow/Agent 的交付以实际 `fs.save` 回执为主，其 manifest.output 不经过同样路径扫描。`packages/kernel/src/runs/finalize.ts:135` 能把 terminal Step 的 `{error}` 作为业务值保留，而技术执行仍可完成。因此以下情况不能自动视为违约漏检漏洞：作者显式设计业务拒绝却技术正常结束；但产品若将其显示或统计为业务成功，就会混淆契约。

`outcome()`（SDK `loom/outcome.ts:24`）是展示结果包装，`readLoomOutcome` 验证展示格式，均不证明内容正确。当前可靠方案是作者把独立测试/业务判据写入 Code 或 schema，失败时禁止交付；所有组都应获得相同的判据和脚本。

### 2. 运行语义并未全部成为可移植声明

可从规范读到 Schema/Step 边界、`_completed_`、按顺序执行、文件与状态含义。但若要实现等价 Runtime，还需当前 Kernel 细节：

- `runs/lifecycle.ts:64,271`：每个 Agent 最多 **8** 次工具调用，串行队列，未声明工具会失败；不是包可配置预算。
- `executions/agent/model.ts:78,84`：Mastra `maxRetries: 0`；无 tools 时 `maxSteps: 1`，有 tools 时为 **5**。达到 model step limit 无最终回复会失败。新外部执行器如果沿用宿主默认值，保障不等价。
- `settings.ts:101`：`thinking` 选择 default/thinkingLow/Medium/High 对应模型；当前 adapter 未将同名数值映射为供应商 reasoning effort。实验不得声称仅相同 thinking 标签就控制了推理配置。
- `executions/agent/call.ts:185`：JSON Schema 是提示指导；最终结果另用原 Zod 校验。`agent/model.ts:112` 选择最终 response/phase；聚合文本并不总是最终结果。
- Step 输入默认接收上一实际执行 Step 的完整 `{data|error,next?}`；Step schema 替换 Code 默认 schema，不能重复 parse 导致 transform 两次执行。`executions/workflow.ts:85–119,171–223`。
- 续跑需要 package identity/entry/step、模型配置和原 canonical workDir；已保存文件、KV 不回滚。兼容运行时不能只把“从失败节点再执行”当作完整恢复语义。

这些细节有的已写入 authoring references，有的主要在 Kernel 实现/测试中；它们整体还没有成为独立、版本化的 Runtime conformance 规范和测试集。

### 3. Code、Tools、Agent 与 Runtime 的耦合

SDK 本身不依赖 Kernel；Compiler 和 Kernel 依赖 SDK。Code 定义可保存普通函数，纯函数逻辑不必调用 Kernel；这为独立执行提供了基础。`readDefinition(namespace, exportName, kind?)` 接收已导入 namespace，宿主负责文件定位与导入，不强制启动 Kernel。

然而实际 I/O 被导向 `CodeContext`：`packages/loom-sdk/src/exec/context.ts:45–58` 包括 fs/process/user/storage/signal，以及名为 kernel 的版本元数据。Compiler `typescript.ts:343` 拒绝直接 fs/child_process 导入；因此遵循规范的有副作用 Code 通常依赖这些能力接口。外部执行者需要实现接口或明确拒绝不支持能力，不能仅调用 `fn(input,{})` 就宣称完整兼容。

Agent 静态 instructions/resultSchema 相对容易移植；动态 instructions 要提供 prompt 与 execution metadata；Code tools 要提供同样 Context 与 Schema 顺序。Workflow 是带 callback 的 JavaScript 定义，`loom.json` 提供引用，不是完整可直接读出的 JSON DAG。外部 Agent 可读包源/声明理解意图，但确切执行需要 JS/Zod 依赖环境与边界解释器。

`permissions` 是检查/展示用摘要，不是完整 I/O 权限沙箱。本机 Loom 可以用 context 访问工作目录外的文件与命令（`context.test.mjs:9` 本次通过）；source import 检查不能替代隔离执行恶意第三方包。

### 4. 独立执行的基础及限制

| 层次 | 审计结论 |
| --- | --- |
| 能读懂 Loom | 有基础：版本、描述、入口引用、Schema、Skills 和英文 authoring references。但这不是业务理解准确率实测。 |
| 能完成 Loom 定义的任务 | 纯 Code、静态 Agent、受限 flat Workflow 可由外部宿主执行；须由 Group D 实测确认，源码审计不能替代。 |
| 能遵守完整执行契约 | 需要处理 JS callbacks、异步 Schema、JSON 边界、工具、状态/问题、错误、取消、Step commit 等。一个只成功执行快乐路径的脚本不足以证明。 |
| 能提供 Kernel 等价保障 | 当前没有独立一致性标准或第二个完整 Runtime。文件收据、事务History、worker取消、受控恢复均需实测，不可从包相同推断。 |

最小改进方向是把已经实现且值得承诺的语义整理成 **小型运行时兼容性文档和可执行 conformance fixtures**，区分 definition/read、stateless execution、stateful execution 等能力；不需要为本实验扩展通用 Workflow DSL。Acceptance 首先明确业务门禁与声明输出的关系；是否改变现有 public contract 应另行设计确认。

## 最小实际 API 与实验执行边界

公共 Code/Workflow 运行入口：

```js
import { startServer } from '@intloom/kernel';
const server = await startServer({ dataDir: isolatedDataDir });
try {
  const { loom } = await server.loadLoom({ directory: freshlyBuiltLoom });
  const { runId } = await server.startRun({ loom, input, workDir: isolatedWorkDir });
  await server.waitRun(runId);
  const outcome = await server.getRunOutcome(runId);
  // Separately evaluate business artifacts and acceptance criteria.
} finally {
  await server.stop();
}
```

`check(projectDir)`、`build(projectDir)` 从 `@intloom/compiler` 导出。Agent 的公共 startServer 通过 `modelOverrides` 选择模型目的配置；没有公开可注入 AgentAdapter 字段。现有测试使用未从包入口导出的 `openRuntime(options, adapter)` 测试接口（`runtime.ts:109`）；若对照实验使用它，必须标注为 deterministic adapter experiment，不能称为真实模型或稳定公共宿主扩展接口。

在这些限制内，Case B 可以真实验证已提交 Step 的续跑、独立状态/文件与提前成功；Case C 可以验证 Planner/Generator/Evaluator 分离的控制流及独立验收，但循环须显式展开有限次数或作者自己编码；Case A 的原生并行协作不能由 flat Workflow 直接表示，应该记录缺口而不是修改 Kernel 后追认基线成功。

## 后续模型可用性探测

在用户批准真实模型实验费用上限后，额外执行一次独立临时目录中的 `codex exec --ephemeral --ignore-user-config` 调用，请求 `gpt-6-astra`、`model_reasoning_effort=low`，read-only/no-tools，要求只回复 `OK`，进程超时上限55秒。结果 exit 0、8.212秒、正确回复 OK、0 工具调用。usage 为 input 19,910、cached input 12,160、output 5、reasoning output 0。JSON事件没有返回实际模型版本，`actualModel` 保留 null。

证据：[audit-codex-model-probe.json](../logs/audit-codex-model-probe.json)。原始 stderr 未保存，只记录其存在及字节数；本次未暴露凭据、连接地址或原始配置。这个结果证明当前 Codex CLI 模型通道可调用，**不证明 Kernel 默认 Mastra adapter 已能调用同模型**。通过测试接口桥接 CLI 的实验应单列 adapter 依赖、宿主基础上下文、模型版本不可观测和费用不可精确归属等限制。即使只请求 OK，本次也报告约2万 input tokens；后续成本估算必须包含宿主背景上下文，不能仅按业务提示长度估算。

## 新增实验恢复证据

审计后的隔离实验进一步运行了 `scripts/recovery-kernel.mjs`。它在 Case B 的 save1 Step 已提交、code2 Agent 调用阻塞时杀死真实调度宿主；从持久 process_tracking 查询所有已登记PID/进程组，观察worker消失（ESRCH），新宿主再次确认停止后才传入 processesStopped。显式 finalize 后 resume 同一 Run，已提交的 initialize/code1/save1 没有重跑，code2仅重试一次，原stage1文件保持相同hash，独立22项检查通过。详细 before/reopened/after History 和 EXE 记录见 [kernel-recovery.json](../results/kernel-recovery.json) 的 logPrefix；最终七个文件已复制进 results/artifacts，未依赖被忽略的运行数据库作为唯一证据。这是实际进程/持久化恢复证据，模型部分为确定性夹具，模型调用及模型费用为零；宿主计算成本未计价。
