# 版本兼容性与能力限制 {#versions}

Intloom CLI 0.9.2 使用 Kernel 0.9.2。Kernel 在加载代码、迁移 Store 或执行 Loom 之前，按 `supportedLoomProtocols: ["0.8"]` 精确匹配 `loomProtocol`。包版本、产物格式、服务协议、数据库及项目配置各自独立版本化。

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

## 升级时的数据与构建产物 {#update}

从 CLI 0.9.0 或 0.9.1 升到 0.9.2 时，可以沿用数据目录、模型设置和已有的格式 `5` 构建产物。从 0.8.4 升级时，还需更新依赖即时回执的[脚本](/zh/docs/cli/commands/scripts)。

声明了[默认入口](/zh/docs/reference/loom-yaml#entries)的 Loom 需要 Intloom 0.9.1 或更高版本来构建、预览和运行。Intloom 0.9.0 会拒绝含有 `defaultEntry` 的 `loom.yaml` 和 `loom.json`。旧客户端也会拒绝带有该字段的预览结果。请一起更新 CLI 和 Kernel。

只读命令可能复用仍在运行的旧服务。用 `intloom kernel status` 核对版本。若运行的是旧版 Kernel，用 `intloom kernel upgrade --plan` 查看计划，再用 `intloom kernel upgrade --wait` [等待当前任务结束后升级](/zh/docs/cli/commands/kernel#upgrade)。

从 0.8 以前的 Kernel 升级时，请指定新的 `--data-dir DIR`，在新目录中配置所需模型。Kernel 拒绝不兼容的服务和数据库，保持旧数据库原样，不导入旧任务、设置或 Store。保留原目录和对应版本的 CLI，以便访问旧任务。

即使 Loom 已声明 `loomProtocol: "0.8"`，Kernel 也要求[产物格式为 `5`](/zh/docs/reference/artifact)。格式为 `4` 的构建产物会在创建 Run 前被拒绝。

## 排查版本不一致 {#diagnose}

```sh
node --version
intloom --version
intloom kernel status
intloom loom list
```

使用 [loom upgrade](/zh/docs/cli/commands/loom#upgrade) 更新已安装的独立 Loom。

在 Loom 源码工程中，用 `npm ls @intloom/loom-sdk` 查看安装版本，核对 [Loom 声明](/zh/docs/reference/loom-yaml)和[入口约定](/zh/docs/reference/entry)。运行 `intloom loom inspect` 预览入口和模型需求，再用 `intloom loom build` 生成构建产物。

## 已实现的范围 {#scope}

每次 Run 选择一个公开的 Code、Agent 或 Workflow 入口。步骤按顺序执行。CLI 支持同包 Code 工具、选中的 Skill、用户提问、文件交付和符合条件的 Workflow 续跑。项目专用 Loom 需要在[项目配置](/zh/docs/reference/intloom-json)中启用。Trip Planner 系列是私有开发示例。

嵌套 Workflow 在同一个 Loom 和 Run 中运行。当前版本尚不支持跨 Loom 调用、并发循环、对话式执行、在 Studio 运行 Loom、通过 CLI 发布和手动清空单个 Loom 的数据。本机执行没有安全沙箱，也不会逐项请求授权。参阅[实现状态](/zh/skills/loom-develop/references/status)和[本机安全说明](/zh/docs/guide/security)。
