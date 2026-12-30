# Intloom 术语表 {#intloom-glossary}

为代码命名、编写文档或评审翻译时，请按读者选用下列中英文术语。开发者公开**入口**，使用者选择**操作**。标识符、参数和文件名保留实际拼写。跨版本使用示例前，请核对[版本兼容性](/zh/docs/reference/versions)。

## 项目与包 {#projects-and-packages}

| English | 中文 | 含义与用法 |
| --- | --- | --- |
| Intloom | Intloom | 开发和运行 Loom 的框架。正文中品牌大小写固定，命令写作 `intloom`，npm 命名空间为 `@intloom`。 |
| Loom | Loom | 为特定工作封装的一组可重复使用的操作，例如整理会议纪要。 |
| Loom Package | Loom 包 | 按包名和版本分发 Loom 的软件包。 |
| Loom Source Project | Loom 源码工程 | 开发者编辑、构建 Loom 的目录。表示这条路径时用 `sourceDir`。 |
| Loom Build | Loom 构建产物 | 编译器生成的可安装内容，通常位于 `dist/`。 |
| Intloom Project | Intloom 项目 | 使用者通过 `intloom.json` 启用 Loom 的目录。根目录用 `projectDir` 表示，产品界面简称“项目”。 |
| Standalone Loom | 独立 Loom | `usage: standalone`，运行时无需项目。界面写“可独立运行”。 |
| Project-only Loom | 项目专用 Loom | `usage: project`，每个需要使用它的项目都要先启用。界面写“需在项目中启用”。 |
| Installation | 安装实例 | 本地可用的包及其运行依赖。安装软件包和在项目中启用它是两个操作。 |
| Binding | 绑定信息 | 一次运行所选的包、版本、位置和来源。界面写“所选版本与来源”。 |
| Working Directory | 工作目录 | 处理业务文件的 `workDir`。项目专用 Loom 使用项目的真实根目录。 |
| Data Directory | 数据目录 | 内核保存安装实例、设置、运行历史和数据存储的 `dataDir`。 |
| Temporary Directory | 临时目录 | 单次运行的 `tempDir`。需要保留的交付文件应存入工作目录。 |

例如，开发者在 `notes/` 中构建 Notes。使用者可在 `research/` 和 `team/` 分别启用 `notes/dist/`。每个项目有各自的[项目配置](/zh/docs/reference/intloom-json)和 Loom 共享存储。同一数据目录内，只要真实项目根目录和包名相同，切换入口、版本或来源仍沿用原存储。从项目移除 Loom 会停用它，保留包、文件和数据。

## 文件与框架 {#files-and-framework}

| English | 中文 | 含义与用法 |
| --- | --- | --- |
| npm Package | npm 包 | 整个软件包，包括代码和资源。 |
| npm Package Manifest | npm 包配置 | 声明包名、版本、依赖等信息的 `package.json`。说明时区分源码和构建产物中的两份文件。 |
| npm Package Metadata | npm 包元数据 | 从包配置中读取的包名、版本等信息。 |
| npm Configuration | npm 配置 | npm 客户端的设置，例如 `.npmrc` 中的内容。 |
| Loom Declaration | Loom 声明 | 开发者编写的 `loom.yaml`，声明使用方式、入口和资源等。 |
| Loom Manifest | Loom 构建清单 | 编译器生成、内核读取的 `loom.json`。 |
| Project Configuration | 项目配置 | 使用者的 `intloom.json`，记录已启用的 Loom、来源、版本要求和项目设置。 |
| Skill Definition | Skill 定义 | 包含技能元数据与说明的 `SKILL.md`。 |
| Intloom Maintainer | Intloom 维护者 | 维护 Intloom、工具、协议或文档的人或编程 Agent。 |
| Loom Developer | Loom 开发者 | 使用框架开发 Loom 的人或编程 Agent。维护者也可以兼任 Loom 开发者。 |
| Coding Agent | 编程 Agent | 协助修改代码、测试或文档的 AI 助手。Loom 内运行的模型组件称为智能体。 |
| Loom SDK | Loom 开发工具包 | `@intloom/loom-sdk` 提供开发接口与共享定义。 |
| Loom Compiler | Loom 编译器 | `@intloom/compiler` 检查源码、预览结构并构建软件包。 |
| Intloom Kernel | Intloom 内核 | `@intloom/kernel` 管理安装实例、运行任务、组件执行、数据和宿主资源。 |
| Runtime | 运行时 | 内核中负责调度、活跃运行任务及关闭流程的部分。 |
| Service | 服务 | 向客户端提供内核操作的本地进程。 |
| Client | 客户端 | 连接服务、发起操作并读取结果的调用方。 |
| Intloom CLI | Intloom 命令行工具 | `intloom` 包提供标准命令 `intloom` 和快捷命令 `int`。两者都启动 `@intloom/cli`，共用配置、内核和运行历史。 |
| Development Launcher | 开发版启动器 | `intloom-dev` 运行维护者当前检出版本的 CLI 构建，默认使用独立的 `~/.intloom-dev`。 |
| Intloom Studio | Intloom Studio | 桌面应用。目前的应用外壳尚未接入运行任务。 |
| Intloom Website | Intloom 官网 | 提供产品介绍、Loom 目录、双语文档与开发资料下载。 |

例如，`intloom loom init ./notes --usage project` 创建 Loom 源码工程。`intloom project init ./research` 在已有目录中初始化 Intloom 项目，供用户启用 Loom。安装后，`int loom inspect ./notes` 等同于 `intloom loom inspect ./notes`。维护者用 `intloom-dev loom inspect ./notes` 测试当前检出版本的 CLI。脚本使用 `intloom`，临时调用使用 `npx intloom`。

## 操作与组件 {#operations-and-components}

| English | 中文 | 含义与用法 |
| --- | --- | --- |
| Operation | 操作 | 使用者可以发起的工作，例如“搜索笔记”。协议中的内核操作指客户端可发起的请求。 |
| Entry | 入口 | 开发者为一个操作公开的调用入口。技术说明保留 `entry`、`entries`、`defaultEntry`、`entryId` 和 `--entry` 等拼写。 |
| Component | 组件 | 实现入口的代码组件、智能体或工作流。 |
| Code | 代码组件 | 通过 `code()` 定义的程序逻辑。 |
| Agent | 智能体 | 通过 `agent()` 定义、使用模型完成工作的组件。 |
| Workflow | 工作流 | 通过 `workflow()` 定义、组织步骤与数据流转的组件。 |
| Step | 步骤 | 工作流中的具名位置。`.step()` 可以调用代码组件、智能体、子工作流或提问。回调通过 `WorkflowView` 只读访问当前位置和之前的结果。 |
| Map | 值转换 | `.map()` 节点计算 JSON 值并在自己的位置提交。步骤的输入或输出转换则属于该步骤。 |
| Child Workflow | 子工作流 | 步骤在同一 Loom、同一次运行中调用的工作流，有自己的输入和局部步骤结果。 |
| Step Path | 步骤路径 | `StepPath` 标识嵌套步骤的位置。模型设置使用静态路径 `documents.review.check`，查询第十七项的历史记录使用运行时路径 `documents[16].review.check`。 |
| Route | 路由 | `route` 决定步骤之后的去向。`by` 指定字段，`select` 指定函数，两者都从 `cases` 中选取对应的分支。 |
| Loop | 循环 | 顺序重复的步骤组。`forEach` 逐项处理，`repeat` 有次数上限。 |
| Skill | 技能 | 提供知识与指引。说明时指出读者是运行时的智能体，还是协助开发的编程 Agent。 |
| Tool | 工具 | 智能体可以调用的操作，例如同一个 Loom 内声明的代码工具。 |
| API | 接口 | 编程接口，例如代码组件可用的文件、进程、存储和用户交互接口。 |
| Context | 上下文 | 组件可用的信息与接口。区分 `CodeContext` 和 `AgentContext`。 |
| Declared Permissions | 权限声明 | `permissions` 描述预期用途。本地 Loom 具有用户的文件和命令访问权限，没有沙箱或逐项授权提示。 |

界面写“选择操作”，命令参考写“用 `--entry ID` 选择入口”。智能体可参考技能说明，通过工具查询天气。代码组件可通过 `context.fs` 读取文件。

## 运行与记录 {#runs-and-records}

| English | 中文 | 含义与用法 |
| --- | --- | --- |
| Run | 运行任务 | 内核受理的一次任务，选择一个公开入口。界面可简称“运行”。 |
| Execution | 组件执行 | 一次入口或工作流步骤中的代码组件或智能体调用。 |
| Step Attempt | 步骤尝试 | 完成某一步骤的一次尝试。区分步骤重试与循环的下一轮迭代。 |
| Tool Call | 工具调用 | 智能体在自身组件执行中调用一次工具。 |
| Question | 问题 | 需要使用者回答的请求。 |
| Answer | 回答 | 针对指定问题提交的答复。 |
| State | 运行状态 | 某一时刻的运行视图，可由快照及后续更新取得。 |
| History | 运行历史 | 运行中记录的事实与事件。History Entry 译为“历史记录”。 |
| Receipt | 回执 | 对受理运行、写入文件等操作的确认。说明时写明具体操作。 |

例如，工作流依次执行代码组件、提问、智能体、代码组件。每步首次尝试都成功，智能体调用两次工具。合计 **1 个运行任务、4 次步骤尝试、3 次组件执行、2 次工具调用**。提问、值转换、循环及子工作流编排不会额外创建组件执行。输入准备失败时，已有运行任务也可能没有组件执行。详见[组件执行](/zh/docs/internals/execution)。

## 输入、结果与数据 {#input-results-and-data}

| English | 中文 | 含义与用法 |
| --- | --- | --- |
| Input | 输入 | 提交给入口或组件的数据。默认输入 `LoomInput` 有 `prompt`、`files`、`folders` 三个可选字段，也可以自定义输入。 |
| Input Hints | 输入提示 | 控件、标签和占位符等展示信息。校验规则由 Schema 表达。 |
| Output | 输出 | 组件或步骤产生的内容。涉及文件检查时写明“声明的输出路径”。 |
| Result | 返回结果 | 操作或调用返回的数据。`RunResult` 是内核的底层运行结果记录。 |
| Run Outcome | 运行结果 | `RunOutcome` 汇总技术结束状态、业务返回值、文件交付回执和输出检查。 |
| Loom Outcome | 业务结果展示 | `LoomOutcome` 是用于展示摘要、条目与数据的可选格式。 |
| Business Value | 业务返回值 | `value` 中的业务数据。工作流成功时返回 JSON，无内容时用 `null`。 |
| Deliverable | 交付物 | 使用者实际获得的文件或其他成果。 |
| File Receipt | 文件交付回执 | `files` 中已确认的交付写入，如创建或覆盖。失败的运行也可能有回执。 |
| Output Check | 输出检查 | `outputs` 中针对声明路径的检查。仅凭文件存在无法证明它由本次运行写入。 |
| Build Artifact | 构建产物 | 编译阶段生成的软件包内容。运行时的 `ArtifactRef` 指输出引用。 |
| Store | 数据存储 | 保存 Loom 业务数据的空间，可供单次运行使用或跨运行共享。 |
| Run Store | 任务存储 | 单个运行任务的数据，`context.storage` 默认使用该范围。 |
| Loom Store | Loom 共享存储 | 同一存储身份下跨入口、跨运行共享的数据。用 `scope: "loom"` 选择。 |
| Storage | 存储接口 | 代码组件通过 `context.storage` 访问数据存储。 |
| Persistence | 系统持久化 | 内核管理的数据库、事务、系统表与迁移。 |
| Resource | 包资源 | 随 Loom 分发的模板、资料等文件。 |
| Attachment | 附件 | 提交运行任务时单独附加的文件或目录，与业务输入中的路径分别处理。 |

分别说明技术完成情况、业务判断和文件交付。例如：“运行已完成。转录内容太短，无法生成会议纪要。没有交付文件。”

## 模型设置 {#model-settings}

| English | 中文 | 含义与用法 |
| --- | --- | --- |
| Provider | 模型服务提供方 | 提供模型服务的厂商或服务类型。 |
| Provider Connection | 模型连接 | 为某个提供方配置的具体连接。模型设置中可简称“连接”。`ProviderConfig` 表示已保存的设置。Kernel 在运行时将其解析为内部类型 `ProviderConnection`。 |
| Model | 模型 | 通过该连接可用的具体模型。 |
| Model Reference | 模型引用 | `ModelRef` 用模板类型 `type` 和连接 ID `instance` 指定连接，再用 `model` 选择模型。 |
| Model Purpose | 模型用途 | `ModelPurpose` 的取值为 `default`、`reasoning` 或 `coding`。Agent 用 `modelPurpose` 选择其中一项。同一模型可满足多个用途。 |
| Reasoning Effort | 推理强度 | `reasoningEffort` 表示请求的推理强度，与模型用途分别选择。 |

例如，在 `intloom config model reasoning openai_api_key work gpt-5.4` 中，`reasoning` 是模型用途，`openai_api_key` 是模板类型，`work` 是连接 ID（帮助中写作 `INSTANCE`），`gpt-5.4` 是模型 ID。[预览已安装的独立 Loom](/zh/docs/cli/commands/loom#preview) 时，`requiredPurposes` 列出所需的模型用途，`missingPurposes` 列出其中尚无可用模型的用途。
