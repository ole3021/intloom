# 实现状态 {#implementation-status}

本页负责说明当前已确认的 Loom 契约中，哪些行为已有框架支持。其他编写文档用于描述契约，不能作为某次安装或某个发布版本已通过验证的依据。

本参考对应 Intloom `0.7.2`。CLI 和 Kernel 支持具有一个或多个[公开入口](/zh/docs/loom-authoring/references/package#named-entries)的 Loom。每次 Run 选择一个 Code、Agent 或扁平 Workflow，步骤按顺序执行。尚不支持并行步骤、多文件事务、桌面端运行集成、嵌套 Workflow 和跨 Loom 调用。

## 契约与实现情况 {#contract-versus-implementation}

| 领域 | 当前状态 |
| --- | --- |
| 作者声明 | Compiler 接受 `0.6` 和 `0.7`。新建源码包使用 `0.7`。不会隐式升级 `0.5`。 |
| 编译后的定义 | `0.6` 的 `artifact.formatVersion` 为 `1`，`0.7` 使用 `entry` 时为 `2`，使用 `entries` 时为 `3`。三者都对规范化的清单和交付文件清单计算 SHA-256，作为 `buildId`。预览时直接读取此结构，不导入业务模块。详见[分发](/zh/docs/loom-authoring/references/package#distribution)。 |
| 框架包 | SDK、Compiler、Kernel 和 CLI 各包独立发布。验证 Loom 时请核对本机实际安装的依赖。 |
| 示例包 | `@intloom/hello-loom` 和 `@intloom/meeting-notes` 已在 npm 公开发布。两者使用 CLI 开发，运行时仅依赖 SDK。两个 Trip Planner 示例保持私有。 |
| CLI 编写命令 | `intloom dev init [DIR] [--name PACKAGE] [--project]` 在新目录或已有目录中创建 Code 初始包。`intloom dev check [directory]` 和 `intloom dev build [directory]` 委托 Compiler 执行。详见 [CLI 指南](/zh/apps/cli/README)。 |
| CLI 运行 | CLI 要求 Node 26.4.0 或更高版本。`intloom run … --json` 返回 `runId` 和 `requestId`。多个入口时需传入 `--entry ID`。`intloom` 打开终端工作台。两者都使用业务协议 `0.16` 和控制协议 `1`。后续客户端可用 `wait` 等待，用 `state` 读取状态，用 `answer` 回答问题，并通过 `result` 读取同一个结果。详见 [CLI 指南](/zh/apps/cli/README)。 |
| 入口展示与交付 | `entry.inputDescription` 补充静态输入提示。Code 和 Agent 入口可在组件成功后通过 `toEntryOutput(value, input)` 交付业务值。Workflow 交付实际终止步骤的结果。见[公开输入](/zh/docs/loom-authoring/references/package#public-input)。 |
| 公开输入 | 无论使用带类型的 `entry({exec, inputSchema, fromEntryInput})` 还是直接使用组件，都只需一份[公开输入契约](/zh/docs/loom-authoring/references/package#public-input)。Kernel 在 Run 准备阶段解析输入，并等待可选适配器执行完毕。对于 Code 和 Workflow 入口，Kernel 会单独校验并记录附件。SDK 的执行上下文不提供附件列表。Agent 入口不接受附件。 |
| Code 调用 | Kernel 启动处于 `preparing` 状态的 RUN，输入准备好后创建 Code EXE，并在受管进程中调用轻量的 Exec，在调用前后分别检查输入和输出。原始输出和最终输出可以是 JSON 数据，也可以没有返回值（void）。 |
| 运行环境的信息来源 | `context.runtime` 提供 Kernel 进程的信息。EXE 元数据在调用前另行记录 Code 工作进程或 Agent 适配器的实际运行环境，以及必要的 Kernel 和 Loom 上下文信息。 |
| EXE 内部结果 | Code 和 Agent 调用共用 Kernel 负责的结果封装。作者的业务值、输出 schema 和 Workflow 转换函数都不接触或构造这层封装。元数据只在 EXE 记录上持久化一次。 |
| Run 状态与结果 | 快照、列表行和状态变更都报告 `open` 或带有技术原因的 `ended`。`kernel.call("result", { runId })` 可独立于事件读取当前 Outcome。诊断服务提供 `getRunResult` 和 `waitRun` 来读取底层记录。详见 [RUN 状态、更新与结果](/zh/docs/loom-authoring/references/runtime#run-state-updates-and-results)。 |
| 业务结果 | SDK 的 `outcome()` 和 `readLoomOutcome()` 支持摘要、有序明细及可选的 JSON 数据，每条明细可以带路径。CLI 的 JSON 输出保留完整的 `RunOutcome`。如果文件已登记、当前可读且在 Run 工作目录内，用户可在本地交互式 CLI 中选中并打开它。业务结果中提供的位置本身不能充当文件回执。 |
| 运行时错误 | Kernel 负责定义 `LoomError` 及其数据形式。作者可以抛出普通错误。SDK 定义读取器返回问题列表。 |
| Compiler | 两条命令都以固定的严格设置编译 `.ts` 和 `.mts`，检查适配器兼容性和交付的声明，然后在两个新建的检查进程中核对所选定义。检查不会运行业务回调或安装包。 |
| 构建输出 | Compiler 先在暂存区准备 ESM、声明、映射文件、资源及供使用方读取的元数据，再切换 `dist`。资源目录树中不能有嵌套的忽略规则文件或空目录。构建会保留 npm 的 `private` 设置。详见[分发](/zh/docs/loom-authoring/references/package#distribution)。 |
| 使用本地构建 | `kernel.call("loadLoom", { directory })` 为独立 Loom 保留构建和运行时依赖的副本。`intloom loom info ./dist` 还可在启用前预览项目包。用 `intloom project add ./dist --project DIR` 将其绑定到工作项目。详见[本地测试](/zh/docs/loom-authoring/references/authoring#test-a-project-loom)。 |
| 手动清除 Loom 数据 | 计划由用户或开发者主动管理，构建和重新加载都不会触发清理。具体范围、命令和实现尚未确定。 |
| Agent 入口和 Workflow 运行时 | Agent 入口和 Agent Step 使用宿主配置的模型。每个成功的 Agent EXE 对应一个经校验的结果。扁平 Workflow 可以组合 Code、Agent 和提问步骤。实际调用组件时创建 EXE，Code 工具共用所属 Agent 的 EXE。独立提问步骤记录步骤尝试，不创建 EXE。 |
| Workflow 编写类型 | 链式构建器在顺序执行和前向跳转的路径上跟踪每个 Step 的完整结果，并检查直接连接、转换函数的输入输出及 schema 兼容性。动态路由和实际数据在执行时校验。 |
| Agent 结构化结果 | Kernel 将 `resultSchema` 转换为给模型的生成指引，解码最终候选 JSON，并在受管进程中应用原始 schema。这一流程无需供应商原生的结构化输出模式，也不会修复无效回复。 |
| Agent Skill 与 Code 工具 | Compiler 打包所选的 Skill，并转换同一 Loom 内 Code 工具的参数定义。Kernel 提供所选 `SKILL.md` 的指令。每个已声明的工具都在本次 Run 的 Context 中执行。Skill 脚本不会自动运行。 |
| Agent 模型与用量 | Kernel 在受理 Run 或执行续跑前，会[逐项检查所需的模型用途](/zh/packages/kernel/README#settings-and-directories)，覆盖全部入口和条件步骤。明确显示的兼容性警告不阻止尝试执行。Agent EXE 保留已报告的用量，包括零。缺失的用量视为未知。 |
| 模型设置 | CLI 和工作台可以为全局、项目、独立 Loom 分别配置模型。`modelPurpose` 决定使用哪条引用。Provider 根据引用选择连接、模型和可选推理强度。Agent 与 Workflow 中的 Agent 步骤可用 `modelOptions.reasoningEffort` 建议 low、medium 或 high。临时的全程与单步调整优先于长期设置和作者建议。受理前检查最终档位、连接授权与订阅模型的可见性。 |
| Agent 工具记录 | 用 `kernel.call("historyDetail", { runId, exeId })` 查找 Agent 执行记录。如有工具调用，可在 `execution.toolCalls` 中查看。History 和订阅报告工具调用的开始及结果，不保留完整的工具参数或返回值。 |
| 恢复与交付 | 宿主崩溃后，服务确认工作进程和受管命令停止后再收尾。证据不完整时结果保持 `not-ready`。暂停的 Workflow 仍未结束。Kernel 升级可以自动继续本次升级暂停的 Workflow。手动暂停和失败的步骤需要显式续跑。即使运行失败，`fs.write` 通过 `deliver: true` 交付的文件仍保留在结果中。详见[中断与续跑](/zh/packages/kernel/README#interruption-and-continuation)。 |
| 上下文与提问 | 本地 Loom 可以操作文件和执行命令，Kernel 不会弹出授权提示。`context.storage` 默认使用 Run 作用域的键值存储，传入 `{ scope: "loom" }` 可选择 Loom 共享的键值存储。`context.user.ask` 的 schema 可以使用异步细化校验和转换。Code 会收到当前 `exeId`，在适用时还会收到 Workflow 的 `stepName`。宿主按 `questionId` 提交答案，也可使用同一个 ID 更正无效答案。 |
| 持久化问答 | Workflow 的 `ask` 步骤可跨重启等待。静态定义支持 Zod，工厂只接受可序列化的校验。Code 可用 `key` 匹配并重新校验后复用答案。Agent 设置 `ask: true` 后可使用 `askUser` 工具。Kernel 保存校验后的答案再继续。详见[提问步骤](/zh/docs/loom-authoring/references/components#workflow-questions)。 |
| 安装与发现 | `intloom run NAME` 依次选择本地路径、受管默认版本、全局导入或从 npm 获取。`intloom run NAME@VERSION` 保留默认值。`intloom run --package NAME` 只选择已安装的包。兼容的全局包可替代缺失的项目依赖，本地安装无效时会阻止选择。 |
| 共享数据 | 作者负责兼容性。`0.7` 支持在暂存副本上执行[共享 Store 迁移](/zh/docs/loom-authoring/references/package#shared-store-migrations)。Kernel 保护仍未结束或可以续跑的旧任务，并保留旧 Store。 |
| 项目 Run | `intloom init` 初始化已有目录。用 `project add`、`list`、`status` 和 `remove` 管理项目 Loom。[项目配置](/zh/docs/reference/intloom-json)介绍 npm 全局安装、路径确认、项目 Provider 和 `.env`。项目 Loom 在指定根目录运行，业务文件在普通 Run 内准备。尚不支持跨 Loom 执行。 |
| 发布 | 根据已确认的契约，发布从作者项目发起，发布内容为构建产物。发布策略保留在源码中，`private: true` 禁止发布。CLI 发布功能尚未实现，具体设置和选项也尚未确定。实际发布需要单独授权。 |

## Hello Loom {#hello-loom}

Hello 接收单行昵称，去除首尾空白后长度为 1 至 50 个 Unicode 码点。Code 入口返回一段问候语，包括本地时间、可获取的附近天气和简体中文、繁体中文或英文的简短介绍。安装后的 CLI 测试分别模拟天气请求成功和返回 HTTP 503 的情况。

## Meeting Notes {#meeting-notes}

Meeting Notes 使用 `0.6` 的扁平 Workflow。每次接收一份原始材料（文本或调用方选择的文件），依次进行分析、起草、复核，最多修订一次。需配置 `default` 和 `reasoning` 两种用途，可以使用同一个模型。该示例在不同步骤中复用起草和复核 Agent 并分别建议强度。工作区集成测试通过本机回环服务比对五个 Agent 位置的预览和实际请求，独立归档也通过预设回复验证流程。这些检查不评估线上模型质量。

Meeting Notes 正常完成时也可能只返回说明，不生成文档。请阅读 `summary`，通过 Run 的 `files` 核对已确认写入的文件。如果业务结果包含 `data`，可读取 `data.delivered` 和 `data.reason`（`delivered`、`empty_input`、`not_meeting` 或 `review_failed`）。较早的构建可能没有 `data`，不能凭这个字段缺失就判断没有交付。

## Trip Planner Simple {#trip-planner-simple}

Trip Planner Simple 是一个 Agent 入口，接收非空白的提示词并返回文本。CLI 可以构建并使用配置好的模型运行它，宿主也可以直接使用 Kernel。归档测试通过同一个模型适配器和脚本预设的回复，分别运行新生成的本地构建产物和通过 npm 安装的副本，检查两者的 Agent EXE 与 RUN 记录。该测试不评估真实的出行建议。

## Trip Planner {#trip-planner}

Trip Planner 展示了 Agent 的结构化结果、随包分发的 Skill，以及按需读取本地规划指南的已声明 Code 工具。归档测试通过真实的 Kernel 和模型适配器执行，模型回复由脚本预设。测试不核对实时旅行信息，也不验证生产模型的支持情况。

独立归档检查将这些示例的业务结果与持久化的 Run、EXE、Step 和工具记录逐一关联，区分已经确认的交付与原本就存在的文件。检查范围见[开发与验证](/zh/docs/maintainers/development#test-scope)。

## 尚未定稿的接口 {#interfaces-still-being-finalized}

以下细节尚未确定，请勿根据旧代码或设计草图自行推断。

- 通用客户端的浏览功能、远程下载，以及打开 Run 工作目录以外的资源。
- 通用的客户端表单模型。Kernel 加载 API 提供输入元数据和可选的 JSON Schema 提示。客户端不运行作者的可执行 schema。
- Agent 调用时的重试或备选模型策略，以及额外的工具追踪或记录保留选项。
- 子 RUN 的产物视图字段、显式指定子目录的选项及跨 Loom 恢复。
- App 接入本地构建、手动清理数据的范围和命令、对话式交互与 PATCH 集成、更丰富的客户端输入收集方式以及 CLI 发布功能。本地验证沿用客户端使用本地来源的常规流程，不会因此新增一套自动化测试产品。

## 编写规则 {#authoring-rule}

在声明交付物可运行之前，请验证已安装的 SDK、Compiler 和 Kernel 是否支持文档所述的契约。若不支持，应报告缺失的能力。只有用户明确要求仅交付源码，并在开发交付证据中注明这一范围时，才可以只提供源码。这并不授权更改框架范围或擅自恢复旧版 API。

面向用户的包文档应介绍能力本身及其可用性。技术兼容性问题和执行证据应写入编写或维护文档。请根据实现变更和实际验证更新本页，不能仅凭设计示例可擦除类型或以前的输出可以导入就更改状态。
