# 版本兼容性与能力限制 {#versions}

Intloom 0.8 在加载代码、迁移 Store 或执行 Loom 之前，按 `supportedLoomProtocols: ["0.8"]` 精确匹配 `loomProtocol`。包版本、产物格式、服务协议、数据库及项目配置各自独立版本化。

## 运行环境与格式要求 {#matrix}

| 对象 | 要求 |
| --- | --- |
| CLI 环境 | macOS 或 Linux，Node.js 26.4.0 及以上 |
| `loom.yaml` / `loom.json` → `loomProtocol` | `"0.8"` |
| `loom.json` → `artifact.formatVersion` | `5` |
| 项目 `intloom.json` | `"0.6"` |
| CLI 与 Kernel 的业务协议 / 生命周期控制协议 | `0.18` / `1` |
| SQLite | `17` |
| `@intloom/hello-loom` | 无需模型 |
| `@intloom/meeting-notes` | 配置 `default` 和 `reasoning` |

## 升级到 0.8.0 {#update}

切换到 0.8 前，请用原版 CLI 完成旧任务、停止服务并备份整个数据目录。为 0.8 指定新的 `--data-dir DIR`，重新配置所需模型。保留旧目录，以便用对应版本访问原有数据。Kernel 拒绝不兼容的服务和数据库，不会自动导入旧任务、设置或 Store。

请用配套的 SDK 和 Compiler 重建**所有**格式为 `4` 的 Loom，包括已经声明 `loomProtocol: "0.8"` 的包。当前[构建产物](/zh/docs/reference/artifact)使用格式 `5`。Kernel 会在创建 Run 前拒绝格式 `4`。使用协议 `0.18` 的客户端无法连接 `0.17` 服务。SQLite 结构版本 `17` 需要新目录；打开版本 `16` 的数据库会失败，原文件保持不变。

早期 0.8 草案的源码请改用 `entry({ component })` 和 `inputHints`。Code 和 Agent 入口用 `mapInput` 和 `mapOutput` 适配输入与输出。将 `loom.yaml` 中的 `fromEntryInput` 引用改为 `mapInput`。Compiler 返回 `manifest`，源码命令回执用 `sourceDir` 表示源码目录。用 `executionId` 标识组件执行，通过 `history RUN_ID --execution EXECUTION_ID` 读取单次记录。

早期草案的 Workflow 还需做以下调整：

1. 把两个 Schema 移到 `workflow({ inputSchema, outputSchema })`。用 Step 转换或 Map 代替入口适配器。
2. 统一使用 `.step(name, component, options?)` 和 `.step(name, ask(request))`。将节点名改为符合 `^[A-Za-z][A-Za-z0-9]*$` 的名称，并更新模型路径。
3. 直接返回 JSON，无业务内容时用 `null`。用领域值代替结果包装，用[路由](/zh/docs/reference/routing)代替 `next` 映射。`forEach` 用 `[CONTINUE]` 跳过收集。
4. 用 `intloom loom inspect` 核对所有出口，重新构建，再测试成功、业务拒绝和运行中断的情况。

## 排查版本不一致 {#diagnose}

```sh
node --version
intloom --version
intloom kernel status
intloom loom list
```

使用 [loom upgrade](/zh/docs/cli/commands/loom#upgrade) 更新已安装的独立 Loom。如果 `intloom help loom` 只列出 `list` 和 `info`，请更新 CLI 或按作者的安装说明更新。

在源码工程中，用 `npm ls @intloom/loom-sdk` 查看安装版本，并检查 `loom.yaml`。Compiler 不会自动升级旧声明。请先核对[当前字段](/zh/docs/reference/loom-yaml)和[入口约定](/zh/docs/reference/entry)，再重新构建。只改版本号无法完成旧组件的迁移。

使用当前 SDK 和 Compiler 重建旧 Loom，运行前检查文件交付、模型用途和控制目标。

## 已实现的范围 {#scope}

每次 Run 选择一个公开的 Code、Agent 或 Workflow 入口。步骤按顺序执行。CLI 支持同包 Code 工具、选中的 Skill、用户提问、文件交付和符合条件的 Workflow 续跑。项目专用 Loom 需要在[项目配置](/zh/docs/reference/intloom-json)中启用。Trip Planner 系列是私有开发示例。

嵌套 Workflow 在同一个 Loom 和 Run 中运行。当前版本尚不支持跨 Loom 调用、并发循环、对话式执行、在 Studio 运行 Loom、通过 CLI 发布和手动清空单个 Loom 的数据。本机执行没有安全沙箱，也不会逐项请求授权。参阅[实现状态](/zh/docs/loom-authoring/references/status)和[本机安全说明](/zh/docs/guide/security)。
