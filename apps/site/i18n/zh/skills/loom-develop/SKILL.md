# 开发 Intloom Loom {#develop-an-intloom-loom}

这份技能供编程 Agent 使用，无需放入 Loom 的运行时资源。
遵循用户指定的范围和仓库说明，保留已有工作。

先阅读[实现状态](/zh/skills/loom-develop/references/status)，再按需查阅下面的链接。
在线使用时读取链接指向的 Markdown，安装后按技能目录中的相对路径读取。
如果无法访问某份参考资料，使用相关接口前先核对已安装的类型声明和命令行帮助。

## 1. 明确用户要收到什么 {#1-define-what-the-user-should-receive}

把需求写成一个具有明确输入和预期结果的例子。
确认由谁提供数据、在哪个目录工作、如何判断成功。
对于复核任务，补充一个应当暂缓交付文件的例子。

- 列出用户可以单独发起的操作。每次 Run 选择一个入口。
- 独立运行时选 `usage: standalone`，依赖项目根目录时选 `usage: project`。
- 确定有效输入、输入缺失或无效时的处理方式、业务返回值和要交付的文件。
- 确定如何处理已有文件、重复请求和写入中断。
- 查明外部服务、费用、凭据和权限要求。只询问尚未确定的事项。

## 2. 检查环境 {#2-check-the-environment}

检查源码目录、包管理器、锁文件、脚本、测试和已有的公开契约。
确认项目使用的 CLI。如果能直接调用命令，运行：

```sh
node --version
intloom --version
intloom loom --help
```

对照实现状态核实已安装的 SDK、CLI 和构建格式。
优先使用项目固定的工具版本。加载第三方代码前先审查源码：
检查和构建会执行模块顶层代码。本地 Run 拥有当前用户访问文件和执行命令的权限。

如果已安装的工具缺少所需能力，说明差距及其对交付的影响。
避免复制 SDK 类型、跳过类型检查、使用过时声明或沿用旧构建产物。
只有用户要求时才单独交付源码。

## 3. 准备软件包 {#3-prepare-the-package}

新建 Loom 时参考[快速入门](/zh/skills/loom-develop/references/quickstart)。
在可写目录运行 `intloom loom init DIR`，项目专用 Loom 加上 `--usage project`。
用项目的包管理器安装依赖，替换 `main.ts` 中的占位逻辑。
修改现有 Loom 时编辑源码，保持包标识、公开入口和数据的兼容性。

查阅[包与声明](/zh/skills/loom-develop/references/package)，了解元数据、Schema、资源和迁移。
`@intloom/loom-sdk` 放入 `dependencies`，项目本地的 `@intloom/cli` 放入 `devDependencies`。
声明生成的 JavaScript 和公开类型使用的依赖。源码、资源和日志中都不要包含秘密信息。

在 `loom.yaml` 中，单项操作使用 `entry`，多项操作使用 `entries` 并指定稳定的标识。
使用 `entries` 时，如果作者希望默认运行某项操作，用 `defaultEntry` 指定它。
包描述和声明面向使用者编写。在 `README.md` 中说明前提、输入、结果和限制。

## 4. 实现操作 {#4-implement-the-operation}

选择能产生所需结果的最简单组件：

- [代码组件](/zh/skills/loom-develop/references/code)适合确定性逻辑、文件处理和调用服务。将 I/O 放在 `fn` 内。
  在边界处校验外部响应，响应取消请求，直接返回业务值。
- [智能体](/zh/skills/loom-develop/references/agent)适合由模型判断的任务。将指令与用户数据分开。
  选择模型用途，限制工具，使用 `resultSchema` 定义结构化结果。
  只有模型需要领域知识时才添加运行时技能。
- [工作流和步骤](/zh/skills/loom-develop/references/workflow)适合有依赖关系的操作、决策或有限次重复。
  用 `.step()` 调用组件或提问，用 `.map()` 做值转换，以 `.build()` 结束。
  核对每个正常出口是否满足输出 Schema。

Code 和 Agent 入口如需适配公开输入，使用 `entry({ component, inputSchema, mapInput })`。
选定的 Schema 只解析一次输入。Workflow 的两个 Schema 都在 `workflow()` 上声明，在流程内适配。
步骤间传递 JSON，没有业务数据时显式返回 `null`。业务拒绝也用值表示。
需要跨重启保留的决策使用可持久化的问题。确保操作可以安全重复。

查阅[执行模型](/zh/skills/loom-develop/references/runtime)，了解目录、存储、交付和恢复。
让新版本能够读取已有共享数据。用隔离的副本测试迁移。

## 5. 验证当前源码 {#5-verify-the-current-source}

运行项目测试，覆盖约定的示例、无效输入和最重要的失败或重试情形。
未经授权调用真实服务时，用测试数据和预设的模型回复。
启动需要模型的 Run 前，核对所有分支和循环步骤的模型要求。

在源码目录中依次执行，每一步成功后再继续：

```sh
intloom loom inspect --json
intloom loom build --json
intloom loom info ./dist --json
```

核对公开的 Schema、入口、资源和模型用途。构建失败后可能仍有旧的 `dist/`。
项目绑定、提问和独立安装见[验证方法](/zh/skills/loom-develop/references/verification)。
独立 Loom 用 `intloom run ./dist --json` 加上约定的输入来提交。
使用 `--entry ID` 分别测试各项操作。如果声明了默认操作，还需省略该选项运行一次，核对 `result.outcome.entryId`。
查看 `result.reason` 和 `result.outcome`。如需立即拿到回执，使用 `--detach --json`，再执行 `intloom wait RUN_ID --json`。

检查结束原因、业务返回值、文件交付回执和实际文件内容。
如果任务正在等待，先查看 `intloom state RUN_ID --questions --json` 再处理。
要分发时，打包本次构建产物，在源码依赖树之外测试。

## 6. 交付结果 {#6-hand-back-the-result}

向用户提供可用的示例、预期结果和文件位置。
说明做了哪些改动、运行了什么、哪些失败、还有哪些未经验证。
分别报告定义检查、业务测试、实际 Run、独立安装和真实服务验证。
发布、修改账号、全局安装、提交或推送前需要明确授权。
