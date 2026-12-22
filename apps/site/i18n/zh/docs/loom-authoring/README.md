# Loom 包定义与编写 {#loom-package-definition-and-authoring}

**Loom** 是围绕一类专业任务组织的工具包。例如，一个笔记包可以提供保存笔记、检索内容、检查引用等独立操作。每项操作都有自己的[公开入口](/zh/docs/loom-authoring/references/package#named-entries)、输入和结果。使用者每次 Run 选择一项操作。各入口共用包版本、设置、资源和共享 Store。

新建包使用声明格式 **`0.7`**，原有的 **`0.6`** 仍受支持。选择依赖或使用 Workflow 提问、Agent 提问及共享 Store 迁移之前，请先阅读[实现状态](/zh/docs/loom-authoring/references/status)。

## 参考文档 {#reference}

| 主题 | 涵盖内容 |
| --- | --- |
| [包与声明](/zh/docs/loom-authoring/references/package) | 包标识、`loom.yaml`、公开输入、依赖、README 和资源 |
| [Code、Agent 和 Workflow](/zh/docs/loom-authoring/references/components) | 定义职责、schema、步骤间的数据流和控制方式 |
| [执行模型](/zh/docs/loom-authoring/references/runtime) | RUN 与 EXE 的边界、包解析、目录、结果和恢复 |
| [编写与验证](/zh/docs/loom-authoring/references/authoring) | 最小 Code 示例、CLI 用法和交付所需的验证证据 |
| [实现状态](/zh/docs/loom-authoring/references/status) | 已支持的行为、尚未支持的契约和未定稿的接口 |

契约以这些参考文件为准。[面向智能体的编写技能](/zh/docs/loom-authoring/SKILL) 直接引用这些文件，不另行维护一套定义。

## 职责 {#responsibilities}

| 负责方 | 职责 |
| --- | --- |
| Loom 作者 | 业务输入、行为、面向用户的说明、资源、依赖和共享数据兼容性 |
| SDK | 作者共用的定义、类型、契约，以及读取和校验定义的公共逻辑 |
| Compiler | 项目准备、类型和定义检查、构建输出、在当前环境中加载产物。独立安装和 Kernel 执行不在其职责范围内 |
| CLI | 面向作者的命令和诊断，以及通过 Kernel 显式运行已构建或已安装的 Loom。发布到 npm 仍属后续工作 |
| npm | 依赖安装、注册表身份验证和包分发 |
| Kernel | 安装版本、包选择、执行、资源生命周期、历史及受支持构建格式的兼容性 |

## 术语 {#terms}

- **Code** 是定义对象，由其中的 `fn` 执行业务逻辑。
- **Agent** 是作者提供的定义，Kernel 依据宿主配置将其组装成可执行的智能体。
- **Workflow** 是由 Kernel Runtime 协调的有序流程，可以包含分支。
- **Step** 是 Workflow 中有名称的步骤。可以调用同包的 Code 或 Agent，也可以提问。尚不支持嵌套 Workflow 或跨 Loom 调用。
- **RUN** 指一次已受理的 Loom 调用。一个 Workflow 的所有步骤都属于同一个 RUN。
- **EXE** 记录入口或步骤对 Code 或 Agent 的一次调用。Agent 调用的 Code 工具共用它的 EXE。Workflow 编排和步骤转换本身不生成 EXE。

## 不同读者应该看什么？ {#who-reads-what}

- **Loom 用户**阅读 Loom 的 `description` 和包内的 `README.md`，了解用途、所需输入、预期结果和相关限制。
- **开发者**阅读本参考文档并研究包源码。请将框架教程和实现日志放在包 README 之外。
- **编程智能体**阅读 [SKILL.md](/zh/docs/loom-authoring/SKILL)，按需加载相关参考文件。这项技能用于辅助编写 Loom，不是运行时 Agent，也无需将它作为 Skill 加入每个 Loom。

面向智能体的入口遵循 [Agent Skills 开放格式](https://agentskills.io/specification)。该目录包含编写任务需要的指令和参考文件。向智能体客户端注册这项技能需要另外操作。
