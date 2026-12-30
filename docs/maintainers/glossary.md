# Intloom glossary

Use these English and Chinese terms when naming code, writing documentation or reviewing a translation. Choose the word that fits the reader. A developer exposes an **Entry**; a user chooses an **Operation**. Keep identifiers, flags and file names in their exact spelling. Check [version compatibility](../reference/versions.md) before copying examples between versions.

## Projects and packages

| English | 中文 | Meaning and use |
| --- | --- | --- |
| Intloom | Intloom | The framework for building and running Looms. Use this capitalization in prose, `intloom` for the command and `@intloom` for the npm scope. |
| Loom | Loom | A reusable set of operations for a particular job, such as preparing meeting notes. |
| Loom Package | Loom 包 | The software that distributes a Loom under a package name and version. |
| Loom Source Project | Loom 源码工程 | The directory where a developer edits and builds the Loom. Use `sourceDir` for this path. |
| Loom Build | Loom 构建产物 | The installable contents the Compiler produces, usually in `dist/`. |
| Intloom Project | Intloom 项目 | A directory where the user enables Looms in `intloom.json`. Use `projectDir` for its root and “project” in the product interface. |
| Standalone Loom | 独立 Loom | A Loom with `usage: standalone` can run without a project. UI: “Runs independently”. |
| Project-only Loom | 项目专用 Loom | Users enable a Loom with `usage: project` in each project that needs it. UI: “Requires a project”. |
| Installation | 安装实例 | A locally available package with its runtime dependencies. Installing a package and enabling it in a project are separate actions. |
| Binding | 绑定信息 | The package, version, location and source selected for a Run. UI: “Selected version and source”. |
| Working Directory | 工作目录 | The `workDir` for business files. A project-only Loom uses the real project root. |
| Data Directory | 数据目录 | The `dataDir` where Kernel keeps installations, settings, history and Stores. |
| Temporary Directory | 临时目录 | The `tempDir` for one Run. Save durable deliverables in the working directory. |

For example, a developer builds Notes in `notes/`. Users can enable `notes/dist/` in both `research/` and `team/`. Each project has its own [project configuration](../reference/intloom-json.md) and Loom Store. Within one data directory, changing the entry, version or source preserves the Store for the same real project root and package name. Removing the Loom from a project disables it and leaves its package, files and data in place.

## Files and framework

| English | 中文 | Meaning and use |
| --- | --- | --- |
| npm Package | npm 包 | The whole package, including its code and resources. |
| npm Package Manifest | npm 包配置 | The `package.json` that declares the name, version and dependencies. Specify whether you mean the source or the build copy. |
| npm Package Metadata | npm 包元数据 | Facts read from the package manifest, such as the name and version. |
| npm Configuration | npm 配置 | Settings for the npm client, for example in `.npmrc`. |
| Loom Declaration | Loom 声明 | The developer's `loom.yaml` describing usage, entries and resources. |
| Loom Manifest | Loom 构建清单 | The `loom.json` that Compiler writes and Kernel reads. |
| Project Configuration | 项目配置 | The user's `intloom.json` recording enabled Looms, sources, version requirements and project settings. |
| Skill Definition | Skill 定义 | The `SKILL.md` containing a Skill's metadata and instructions. |
| Intloom Maintainer | Intloom 维护者 | A person or coding agent maintaining Intloom, its tools, protocols or documentation. |
| Loom Developer | Loom 开发者 | A person or coding agent using the framework to develop a Loom. A maintainer can also be a Loom developer. |
| Coding Agent | 编程 Agent | An AI assistant working on code, tests or documentation. Use Agent for a model component inside a Loom. |
| Loom SDK | Loom 开发工具包 | `@intloom/loom-sdk` provides developer APIs and shared definitions. |
| Loom Compiler | Loom 编译器 | `@intloom/compiler` checks the source, previews the structure and builds the package. |
| Intloom Kernel | Intloom 内核 | `@intloom/kernel` manages installations, Runs, Executions, data and host resources. |
| Runtime | 运行时 | The part of Kernel that owns scheduling, active Runs and shutdown. |
| Service | 服务 | The local process that makes Kernel operations available to clients. |
| Client | 客户端 | A caller that connects to the service to request operations and read results. |
| Intloom CLI | Intloom 命令行工具 | The `intloom` package provides the standard command `intloom` and its shortcut `int`. Both launch `@intloom/cli` and share the same configuration, Kernel and history. |
| Development Launcher | 开发版启动器 | `intloom-dev` runs the CLI built from a maintainer's checkout. It defaults to a separate `~/.intloom-dev`. |
| Intloom Studio | Intloom Studio | The desktop app. The current shell has no Run integration. |
| Intloom Website | Intloom 官网 | The product site, Loom catalog, bilingual documentation and developer downloads. |

For example, `intloom loom init ./notes --usage project` creates a Loom source project. `intloom project init ./research` initializes an existing directory where a user can enable the Loom. After installation, `int loom inspect ./notes` is equivalent to `intloom loom inspect ./notes`. Maintainers use `intloom-dev loom inspect ./notes` to test the checkout's CLI. Use `intloom` in scripts and `npx intloom` for one-off commands.

## Operations and components

| English | 中文 | Meaning and use |
| --- | --- | --- |
| Operation | 操作 | A task the user can start, such as “Search notes”. In a protocol description, a Kernel operation is a request a client can make. |
| Entry | 入口 | The developer's public interface for one operation. Keep `entry`, `entries`, `defaultEntry`, `entryId` and `--entry` in technical instructions. |
| Component | 组件 | The Code, Agent or Workflow that implements an entry. |
| Code | 代码组件 | Program logic defined with `code()`. |
| Agent | 智能体 | A component defined with `agent()` that uses a model to complete a task. |
| Workflow | 工作流 | A component defined with `workflow()` that connects steps and controls how values flow between them. |
| Step | 步骤 | A named position in a Workflow. Use `.step()` to invoke Code, an Agent or a child Workflow, or to ask a question. `WorkflowView` gives callbacks a read-only view of the current position and earlier results. |
| Map | 值转换 | A `.map()` node computes a JSON value and commits it at its own position. A step's input or output transform belongs to that step. |
| Child Workflow | 子工作流 | A Workflow called by a step within the same Loom and Run. It has its own input and local step results. |
| Step Path | 步骤路径 | A `StepPath` locates a nested step. Use the static path `documents.review.check` for model settings and the runtime path `documents[16].review.check` for the seventeenth item in history. |
| Route | 路由 | The `route` that selects a destination after a step. Use `by` for a field or `select` for a function that chooses a key in `cases`. |
| Loop | 循环 | A group of steps repeated sequentially for items with `forEach` or up to a limit with `repeat`. |
| Skill | 技能 | Knowledge and instructions. Identify the reader: a runtime Agent or a coding agent helping with development. |
| Tool | 工具 | An action an Agent can call, such as a Code tool from the same Loom. |
| API | 接口 | A programming interface, such as the file, process, storage and user interaction interfaces available to Code. |
| Context | 上下文 | The information and interfaces available to a component. Distinguish `CodeContext` from `AgentContext`. |
| Declared Permissions | 权限声明 | `permissions` describes intended use. Local Looms run with the user's file and command access, without a sandbox or individual permission prompts. |

Write “Choose an operation” in the interface and “Select the entry with `--entry ID`” in a command reference. An Agent can follow a Skill and call a Tool to look up the weather. Code can read files through `context.fs`.

## Runs and records

| English | 中文 | Meaning and use |
| --- | --- | --- |
| Run | 运行任务 | One task accepted by Kernel for a single public entry. The interface can use “Run”. |
| Execution | 组件执行 | One invocation of Code or an Agent as an entry or Workflow step. |
| Step Attempt | 步骤尝试 | One attempt to complete a step. Distinguish a retry from the next iteration of a loop. |
| Tool Call | 工具调用 | One use of a Tool within the Agent's Execution. |
| Question | 问题 | A request for a user response. |
| Answer | 回答 | A response submitted for a particular question. |
| State | 运行状态 | The view of a Run at a point in time, available from a snapshot and subsequent updates. |
| History | 运行历史 | The facts and events recorded during a Run. A history entry is one record in that history. |
| Receipt | 回执 | Confirmation of an action, such as accepting a Run or writing a file. Name the action. |

Consider a Workflow with four steps: Code, a question, an Agent and Code. Each succeeds on the first attempt. The Agent uses two tools. Count **1 Run, 4 Step Attempts, 3 Executions and 2 Tool Calls**. Questions, Maps, loops and child Workflow orchestration create no additional Executions. A Run can also fail during input preparation with zero Executions. See [component execution](../internals/execution.md).

## Input, results and data

| English | 中文 | Meaning and use |
| --- | --- | --- |
| Input | 输入 | Data supplied to an entry or component. The default `LoomInput` has optional `prompt`, `files` and `folders`. Developers can define a custom input. |
| Input Hints | 输入提示 | Presentation details such as controls, labels and placeholders. A schema supplies validation rules. |
| Output | 输出 | What a component or step produces. Use “declared output path” when referring to a file check. |
| Result | 返回结果 | What an operation or invocation returns. `RunResult` is Kernel's underlying result record. |
| Run Outcome | 运行结果 | `RunOutcome` combines the technical end state, business value, file receipts and output checks. |
| Loom Outcome | 业务结果展示 | `LoomOutcome` is an optional format for presenting a summary, items and data. |
| Business Value | 业务返回值 | Application data returned in `value`. A successful Workflow returns JSON, with `null` for no payload. |
| Deliverable | 交付物 | A file or other work product the user actually receives. |
| File Receipt | 文件交付回执 | A confirmed delivery write in `files`, such as a creation or overwrite. Even a failed Run can have receipts. |
| Output Check | 输出检查 | An inspection of a declared path in `outputs`. An existing file alone cannot prove that this Run wrote it. |
| Build Artifact | 构建产物 | Package contents produced at build time. At run time, `ArtifactRef` refers to an output. |
| Store | 数据存储 | Storage for a Loom's business data, scoped to one Run or shared across Runs. |
| Run Store | 任务存储 | Data for a single Run. This is the default scope of `context.storage`. |
| Loom Store | Loom 共享存储 | Data shared across entries and Runs with the same storage identity. Select `scope: "loom"`. |
| Storage | 存储接口 | The interface through which Code accesses a Store: `context.storage`. |
| Persistence | 系统持久化 | Kernel's databases, transactions, system tables and migrations. |
| Resource | 包资源 | A template, reference file or other asset distributed with a Loom. |
| Attachment | 附件 | A file or directory attached to a Run separately from the paths in the business input. |

Describe completion, the business decision and delivery separately. For example: “Run completed. The transcript was too short to prepare minutes. No files delivered.”

## Model settings

| English | 中文 | Meaning and use |
| --- | --- | --- |
| Provider | 模型服务提供方 | A model service vendor or provider type. |
| Provider Connection | 模型连接 | One configured connection to a provider. Use “Connection” within model settings. `ProviderConfig` holds the saved settings. Kernel resolves them into an internal `ProviderConnection` at runtime. |
| Model | 模型 | A specific model available through a connection. |
| Model Reference | 模型引用 | A `ModelRef` identifies a connection by template `type` and connection ID `instance`, then selects a `model`. |
| Model Purpose | 模型用途 | `ModelPurpose` is `default`, `reasoning` or `coding`. An Agent selects one with `modelPurpose`. The same model can serve several purposes. |
| Reasoning Effort | 推理强度 | `reasoningEffort` controls how much reasoning to request, independently of the purpose. |

For example, in `intloom config model reasoning openai_api_key work gpt-5.4`, `reasoning` is the purpose, `openai_api_key` is the template type, `work` is the connection ID (`INSTANCE` in help) and `gpt-5.4` is the model ID. When you [preview an installed standalone Loom](../cli/commands/loom.md#preview), `requiredPurposes` lists the purposes the Loom needs and `missingPurposes` lists those without a usable model.
