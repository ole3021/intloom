# 版本兼容性与能力限制 {#versions}

Intloom `0.7.1` 支持两种声明格式的构建。已有示例使用 `0.6`。新 Loom 使用 `0.7`，可以声明 Workflow 提问、Agent 提问和共享 Store 迁移。Loom 的 npm 包版本独立于声明格式。

## 运行环境与格式要求 {#matrix}

| 对象 | 要求 |
| --- | --- |
| CLI 环境 | macOS 或 Linux，Node.js 26.4.0 及以上 |
| `loom.yaml` 和编译后的 `schemaVersion` | `"0.6"` 或 `"0.7"` |
| `loom.json` 中的 `artifact.formatVersion` | `"0.6"` 对应 `1`，`"0.7"` 对应 `2` |
| 项目 `intloom.json` | `"0.6"` |
| CLI 与 Kernel 的业务协议 / 生命周期控制协议 | `0.15` / `1` |
| 系统 SQLite 结构版本 | `15` |
| `@intloom/hello-loom` | 无需模型 |
| `@intloom/meeting-notes` | 配置 `default` 和 `reasoning` |

## 升级到 0.7.1 {#update}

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

CLI 支持一个公开的 Code、Agent 或平铺 Workflow 入口，支持同包 Code 工具、选中的 Skill、用户提问、文件交付和符合条件的 Workflow 续跑。项目专用包需要显式[配置项目](/zh/docs/reference/intloom-json)。Trip Planner 系列是私有开发示例。

当前版本尚不支持嵌套 Workflow、跨 Loom 调用、对话式执行、在 Studio 运行 Loom、通过 CLI 发布和手动清空单个 Loom 的数据。本机执行没有安全沙箱，也不会逐项请求授权。参阅[实现状态](/zh/docs/loom-authoring/references/status)和[本机安全说明](/zh/docs/guide/security)。
