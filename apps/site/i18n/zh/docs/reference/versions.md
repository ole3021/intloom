# 版本兼容性与能力限制 {#versions}

Intloom `0.7.2` 支持两种声明格式的构建。已有示例使用 `0.6`。新 Loom 使用 `0.7`，可以声明多个具名入口、Workflow 提问、Agent 提问和共享 Store 迁移。Loom 的 npm 包版本独立于声明格式。

## 运行环境与格式要求 {#matrix}

| 对象 | 要求 |
| --- | --- |
| CLI 环境 | macOS 或 Linux，Node.js 26.4.0 及以上 |
| `loom.yaml` 和编译后的 `schemaVersion` | `"0.6"` 或 `"0.7"` |
| `loom.json` 中的 `artifact.formatVersion` | `"0.6"` 对应 `1`，`"0.7"` 使用 `entry` 时对应 `2`，使用 `entries` 时对应 `3` |
| 项目 `intloom.json` | `"0.6"` |
| CLI 与 Kernel 的业务协议 / 生命周期控制协议 | `0.16` / `1` |
| 系统 SQLite 结构版本 | `15` |
| `@intloom/hello-loom` | 无需模型 |
| `@intloom/meeting-notes` | 配置 `default` 和 `reasoning` |

## 升级到 0.7.2 {#update}

- 更新 CLI 后，先用 `intloom kernel upgrade --plan` 检查运行中的 `0.7.1` Kernel。新业务协议支持选择入口和项目本地来源。已有单入口包可继续运行，用 `main` 筛选时也能找到缺少入口 ID 的旧任务。
- 为一个包增加多项操作时，同时更新 SDK 和构建工具。在脚本中指定 `--entry ID`，用 `intloom wait RUN_ID --json` 等待结束或需要处理的状态。
- 用 `intloom project add ./dist --project DIR` 试用项目构建。项目会记录 `file:` 来源，共享配置前请核对路径。

从更早的版本升级时，也请核对 `0.7.1` 引入的以下变化：

- 创建 Loom 源码包使用 `intloom dev init DIR`。`intloom init` 现在用于在已有目录中[初始化项目](/zh/docs/reference/intloom-json#init)。
- 检查每一处[文件写入](/zh/docs/reference/fs)。`fs.write` 现在默认拒绝覆盖，包括旧构建中的调用。确需替换时请设置 `overwrite: true`。新源码把 `fs.save` 改为带 `deliver: true` 的 `fs.write`。旧包中的 `fs.save` 仍要求父目录已存在。
- 含 `fileOperations` 的构建需使用配套 Kernel。旧构建可能没有路径预览。
- 项目 Loom 现在按真实根目录和包名共用 Store。旧版按全局安装来源区分的项目 Store 留在原处，不自动合并。请在升级前完成未结束的任务，保留项目文件和备份。

## 排查版本不一致 {#diagnose}

```sh
node --version
intloom --version
intloom kernel status
intloom loom list
```

使用 [loom upgrade](/zh/docs/cli/commands/loom#upgrade) 更新已安装的独立 Loom。如果 `intloom help loom` 只列出 `list` 和 `info`，请更新 CLI 或按作者的安装说明更新。

在源码项目中，用 `npm ls @intloom/loom-sdk` 查看安装版本，并检查 `loom.yaml`。Compiler 不会自动升级旧声明。请先核对[当前字段](/zh/docs/reference/loom-yaml)和[入口约定](/zh/docs/reference/entry)，再重新构建。只改版本号无法完成旧组件的迁移。

用 `intloom kernel upgrade --plan` [在升级前检查服务](/zh/docs/guide/install#update)。使用协议 `0.13` 的 `0.6.x` 服务只能等待活动任务完成或终止它们，无法暂停。旧构建缺少 Agent 位置信息时，需要重新构建才能单独调整某个步骤的推理强度。已有任务仍使用各自保留的构建。

## 已实现的范围 {#scope}

每次 Run 选择一个公开的 Code、Agent 或扁平 Workflow 入口。步骤按顺序执行。CLI 支持同包 Code 工具、选中的 Skill、用户提问、文件交付和符合条件的 Workflow 续跑。项目专用包需要显式[配置项目](/zh/docs/reference/intloom-json)。Trip Planner 系列是私有开发示例。

当前版本尚不支持嵌套 Workflow、跨 Loom 调用、对话式执行、在 Studio 运行 Loom、通过 CLI 发布和手动清空单个 Loom 的数据。本机执行没有安全沙箱，也不会逐项请求授权。参阅[实现状态](/zh/docs/loom-authoring/references/status)和[本机安全说明](/zh/docs/guide/security)。
