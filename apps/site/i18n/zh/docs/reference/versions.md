# 版本兼容性与能力限制 {#versions}

文档中的示例使用 `0.6` 声明格式。安装命令未指定版本时，npm 默认使用 `latest` 标签。框架包和各个 Loom 独立发布。使用可选命令或读取可选结果字段前，请先核对本机安装的版本。

## 运行环境与格式要求 {#matrix}

| 对象 | 要求 |
| --- | --- |
| CLI 环境 | macOS 或 Linux，Node.js 26.4.0 及以上 |
| `loom.yaml`、编译后的 `schemaVersion`、项目 `intloom.json` | 字符串 `"0.6"` |
| `loom.json` 中的 `artifact.formatVersion` | 数字 `1` |
| CLI 与 Kernel 的本地协议 | `0.13` |
| `@intloom/hello-loom` | 无需模型 |
| `@intloom/meeting-notes` | 配置 `default` 和 `reasoning` |

## 排查版本不一致 {#diagnose}

```sh
node --version
intloom --version
intloom kernel status
intloom loom list
```

使用 [loom upgrade](/zh/docs/cli/commands/loom#upgrade) 更新已安装的独立 Loom。如果 `intloom help loom` 只列出 `list` 和 `info`，请更新 CLI 或按作者的安装说明更新。

在源码项目中，用 `npm ls @intloom/loom-sdk` 查看安装版本，并检查 `loom.yaml`。Compiler 不会自动升级旧声明。请先核对[当前字段](/zh/docs/reference/loom-yaml)和[入口约定](/zh/docs/reference/entry)，再重新构建。只改版本号无法完成旧组件的迁移。

正在运行的服务协议不兼容时，等活跃任务完成，[安全停止服务](/zh/docs/guide/install#update)后再切换版本。旧构建缺少 Agent 位置信息时，需要重新构建才能单独调整某个步骤的推理强度。新构建不会替换已有任务保留的构建。

## 已实现的范围 {#scope}

CLI 支持一个公开的 Code、Agent 或平铺 Workflow 入口，支持同包 Code 工具、选中的 Skill、用户提问、文件交付和符合条件的 Workflow 续跑。项目专用包需要显式[配置项目](/zh/docs/reference/intloom-json)。Trip Planner 系列是私有开发示例。

当前版本尚不支持嵌套 Workflow、跨 Loom 调用、对话式执行、在 Studio 运行 Loom、通过 CLI 发布和手动清空单个 Loom 的数据。本机执行没有安全沙箱，也不会逐项请求授权。参阅[实现状态](/zh/docs/loom-authoring/references/status)和[本机安全说明](/zh/docs/guide/security)。
