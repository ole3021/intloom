# 有限外部 Executor 探针

冻结 A Loom Code 1.0.0 可以在本次独立 Node 宿主中通过公开 SDK 读取定义、校验输入/输出并完成一次真实模型 transport smoke，过程中没有安装、import 或启动 Kernel。该结果只验证当前 Code 实际访问的有限 Context 子集，不证明完整 CodeContext、任意 Loom、Workflow/Agent/recovery 或完整 Runtime Independence。

本项单列为 `real_model_external_executor_probe`，不计入正式 27 次或复用 9 次；只有 1 个真实模型会话/完成 turn。正式 query-engine 专业任务未运行。

## 输入、环境与独立性

- 新消费者：`/private/var/folders/nt/kk63ngjx0ln4tkzxybbbtj100000gn/T/intloom-v2-external-executor-22nJmq`；与作者 checkout、正式消费者、演进消费者分开。
- 从复制归档安装 `@professional-v2/parallel-agent-engineering-loom@1.0.0`、`@intloom/loom-sdk@0.6.0`；加 semver/Zod 共 4 个安装包。`npm install --ignore-scripts --no-audit --no-fund --prefer-offline` 实测 378ms，缓存/网络不受控，不是冷安装基准。
- 能力归档 SHA-256：`8c829d08dc15517999c8c4f5adb0e6f1456f082143afa31593e861214cac0735`；SDK 归档：`b7e539df08c21a82d9dd4fbf8d281dd1405aa25b88e281efe7457f55edd1a756`。
- 两包共 92 个安装文件与归档逐字节相同；安装根和文件无 symlink，无作者绝对源码路径引用。冻结能力及资源 Harness 未修改。
- 当前 Node 26.13.0、Darwin arm64。能力 package engines 为 `>=26.13.0 <27`；SDK 支持范围更宽，但本探针没有验证其他 Node/平台。
- 阅读依据为公开 `loom.json`、package exports、安装包 SDK declarations/implementation、公开 runtime/status 文档。没有 import Kernel、作者 TS 源码、私有执行实现或重建完整 Kernel。

## 实际调用契约

1. 通过公开 `packageName/loom.json` export 读取 manifest，用 SDK `compiledLoomSchema.parse` 校验。
2. 通过公开包根 export import 模块，使用 `@intloom/loom-sdk/framework` 的 `readDefinition(namespace, 'default', 'code')` 和 `readSchema(namespace, 'inputSchema')` 读取值。
3. `inputSchema.parseAsync(input)` 后，普通函数调用 `fn(input, context)`；随后调用定义自带的 `outputSchema.parseAsync(value)` 并经 JSON 边界交付探针结果。
4. 当前 A Code 实际访问仅为 `context.mode`、`signal`、`tempDir`、`fs.write`、`process.run`。原始访问 trace 记录在 result.json。
5. `fs.write` 和 `process.run` 输入复用 SDK 的公开 schema。进程工具用 Node spawn、shell:false 的默认方式，提供 stdout/stderr 上限、退出 receipt、超时/取消和本次 POSIX 进程组清理。

主适配代码 [partial-host.mjs](partial-host.mjs) 共 **69 物理行、66 非空行**，包括 loader、有限 Context、schema 调用与输出转换；未通过压缩/外移通用运行时逻辑规避约 100 行上限。确定性验证和 smoke 控制脚本单列，不是能力包内容。人力/Agent 编写与调试时间未独立计时，记为未知，不能由 LOC 推导开发成本。

公开 `CodeContext` 类型还要求 runId、startedAt、kernel、loom、runtime、完整文件工具、user、storage 等成员；此 host **不是**完整实现。没有伪造 Kernel version 或运行身份。未提供的成员通过 Proxy 显式报错。这是“当前 Code 所需接口子集的适配成功”，不能写成“完整规范执行器兼容性已通过”。公开函数/定义读取语义确有帮助，但完整 Context 的 Kernel 元信息及治理语义仍增加独立实现负担。

## 确定性验证与真实 smoke

确定性 9/9：公开定义/默认值、非法 case/相对路径拒绝、输出 schema、真实文件写入及非法路径拒绝、真实非零进程 receipt 与双输出流、输出截断、真实超时杀进程、启动失败 receipt、不支持成员显式报错。此阶段 0 个模型调用，没有用 stub 伪造 Code 执行成功。

随后只运行一次 `node smoke.mjs`。原冻结 Harness 启动真实 Codex subscription 会话，保留 `--sandbox workspace-write`、`approval_policy="never"`。外部 Node 宿主使用既有宿主权限；没有为了 smoke 降低 nested Codex sandbox，也未读取或记录凭据。宿主进程环境继承当前环境，不等同于 Kernel 默认环境策略。

| 观测项 | 结果 |
| --- | --- |
| Code / process / smoke exit | 0 / 0 / 0 |
| 总 wall time / Harness process | 17,042ms / 17,035ms |
| 独立 marker 验收 | 精确等于 `{"ready":true}` |
| Code 输出 schema | `case_id:A, execution_type:real_model_smoke, phase:null` 通过 |
| 实际 session | `01a26108-42d1-7542-8ca2-34d0760e7d0f` |
| 请求与观测配置 | `gpt-6.2-astra` / `xhigh`；对应 session turn_context 一致 |
| 实际 nested 权限配置 | `workspace-write` / `never` |
| 完成 session / turn / tool items | 1 / 1 / 2 |
| 已报告 token | input 63,796；其中 cached 55,936；output 214；reasoning output 0；cache write input 0 |
| 底层模型请求数 / 后台精确版本 / 费用 | 未知 / 未知 / 未知 |

缓存 input 是 input 子集，不应相加；reasoning/output 字段关系也不能重复加总。这里两个 0 来自实际 usage 事件，不是缺失值补零。会话计数不能当成底层请求计数。

## 由外部 host 承担与没有覆盖的能力

外部 host 自己承担包加载、定义/schema 校验、输入输出边界、临时路径、文件写入、进程启动/输出/取消/超时、最终证据保存。能力的专业协调、模型调用与 marker 逻辑仍来自未改动的资源 Harness。这里没有 Kernel 原生 Agent，也没有把 Custom Harness 行为重新归为 SDK/Kernel 能力。

未实现或未验证：Kernel RUN/EXE 生命周期、持久 History/Store、完整 diagnostics、交付文件注册、交互工具、完整文件工具、Kernel 目录/环境/授权策略等价性、Workflow/Agent 调度及恢复、跨能力调用、远程执行、跨平台、任意包兼容性、完整专业产物质量。基本 Node 进程组清理也不等于 Kernel crash recovery 或 exactly-once 副作用治理。

该结果补强“包级独立 + 单 Code 函数可被有限外部宿主执行”，并将先前“完全没有外部执行实测”缩小为“完整 Executor 仍未验证”。它不能证明三组速度/成本优劣；本项没有 Original/Skill 对等外部 host 速度实验，更不能以一次 marker 代替成果验收。没有开展第二次模型调用或将范围扩展到 Workflow/Agent。

## 可复核证据

- [机器汇总](summary.json)：归档 SHA、逐文件核验、真实配置、usage、适配成本和边界。
- [独立安装计时](installation.json)、[位置与输入归档身份](location.json)。
- [确定性检查](consumer-evidence/deterministic.json)、[真实执行结果与访问 trace](consumer-evidence/result.json)。
- [真实模型 JSONL](consumer-evidence/logs/smoke-1.jsonl)、[对应 session 配置投影](consumer-evidence/observed-session-configuration.json)、[marker](consumer-evidence/work/smoke-marker.json)。
- 独立消费者及其 installed packages 保留；证据副本不包含 node_modules，不含凭据。
