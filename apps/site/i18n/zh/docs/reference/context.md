# ExecutionInfo、CodeContext 与 AgentContext {#context}

Kernel 将 `CodeContext` 作为 `fn` 的第二个参数，将 `AgentContext` 传给动态 `instructions` 回调。两者都包含以下 `ExecutionInfo` 只读字段。

## 共有字段 ExecutionInfo {#info}

| 字段 | 类型 | 含义 |
| --- | --- | --- |
| `mode` | `"run"` | 当前执行模式 |
| `runId` | `string` | 任务编号，续跑时保留 |
| `entryId` | `string` | 本次选择的操作，步骤和工具也能读取。单独声明 `entry` 时为 `main` |
| `stepName?` | `string` | Workflow 中的本地节点名 |
| `stepPath?` | `StepPath` | 由 `workflow`、`loop` 和 `step` 段组成的只读序列，包含从 0 开始的循环索引 |
| `startedAt` | `string` | ISO 格式的任务最初开始时间，续跑时不变 |
| `workDir` | `string` | 业务工作目录的绝对路径 |
| `tempDir` | `string` | 本次任务专用的临时目录，会被清理 |

独立 Loom 优先使用本次任务指定的目录，然后是已保存的目录。两者都没有时，除非 `requireWorkDir` 要求用户提供目录，否则由 Kernel 分配。项目专用 Loom 使用项目根目录。详见 [loom.yaml](/zh/docs/reference/loom-yaml#fields)。

对于 Workflow 调用，`formatStepPath(path)` 返回 `documents[16].review.check` 这样的运行位置。`formatStepPath(path, "static")` 返回模型配置所用的 `documents.review.check`。从 `@intloom/loom-sdk` 导入该函数。

## CodeContext {#code}

`CodeContext` 包含 `CodeApi`，提供取消信号以及 `FileApi`、`ProcessApi`、`StorageApi`、`UserApi` 和 `WebApi` 接口。可直接通过上下文访问。这些类型都从 `@intloom/loom-sdk` 导入。

| 新增字段 | 内容 |
| --- | --- |
| `executionId` | 本次调用的编号，重试时会新建。工具共用对应 Agent 的编号 |
| `kernel` | `KernelInfo`，包含框架版本 `version` |
| `loom` | `LoomInfo`，包含实际软件包的 `name`、`version` 和声明格式 `loomProtocol` |
| `runtime` | `RuntimeInfo`，包含字符串字段 `locale`、`timeZone`、`platform`、`arch`、`nodeVersion` |
| `signal` | 用于响应取消的 `AbortSignal` |
| `fs`、`process` | [文件操作](/zh/docs/reference/fs)和[受管理的命令](/zh/docs/reference/process) |
| `web` | [搜索和读取公开网页](/zh/skills/loom-develop/references/code#public-web-research)，返回来源网址和检索时间 |
| `storage`、`user` | [业务数据存储](/zh/docs/reference/storage)和[用户提问](/zh/docs/reference/ask) |

`runtime` 描述 Kernel 进程的环境。实际执行进程或模型适配器的信息在组件执行元数据中单独记录。`kernel` 只提供版本信息。当前没有 `context.exec`、`context.reject` 或 `context.scope`。

## AgentContext {#agent}

`AgentContext` 在 `ExecutionInfo` 基础上增加最终的 `prompt: string`。指令在组件执行开始前确定，所以这个回调没有 `executionId`，也没有 `CodeApi`。需要让模型按需发起操作时，请声明 [Code 工具](/zh/docs/reference/tools)。

入口适配器、Step 转换和 Zod 回调各自接收约定的参数，都不会收到这里的 Context。目录和日期的选择见[用 Context 访问运行环境](/zh/docs/develop/context)。

暂停、等待回答、可恢复失败及等待处理的中断都会保留 `tempDir`。正常完成、取消、无法恢复的失败或显式 `abandon` 后会清理临时目录。需长期保留的文件应写入工作目录。

Code 和 Workflow 入口收到的标准文件和目录输入是真实绝对路径。Kernel 保留外部文件引用。执行和续跑期间请保持原件可用。自定义 JSON 中的字符串仍由业务解释。
