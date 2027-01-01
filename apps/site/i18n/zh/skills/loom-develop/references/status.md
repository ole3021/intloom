# 实现状态 {#implementation-status}

本页对应 Intloom CLI 和 Kernel `0.9.2`，以及 SDK 和 Compiler `0.9.1`。选择接口前请核实实际安装的版本。框架包和 Loom 分别管理版本。

## 兼容性 {#compatibility}

| 边界 | 支持的契约 |
| --- | --- |
| CLI | macOS 或 Linux，Node.js 26.4.0 或更高版本。CLI 自带 Compiler 和 Kernel。 |
| 源码和构建产物 | `loom.yaml` 和 `loom.json` 使用 `loomProtocol: "0.8"`，产物格式为 `5`。更早格式的产物需要重新构建。 |
| 默认入口 | 使用 `defaultEntry` 时，构建、预览和运行都需要 Intloom 0.9.1 或更高版本。不含此字段的格式 `5` 产物仍可直接使用。 |
| 本地服务 | 业务协议 `0.18`，控制协议 `1`。切换数据目录前请查看[版本兼容性](https://intloom.ai/zh/docs/reference/versions)。 |
| 信任边界 | 检查会加载模块。本地 Run 可以访问文件和执行命令，没有沙箱，也不会逐项弹出授权提示。 |

## 已支持的方式 {#supported-paths}

- **Code** 无需模型即可运行。[快速入门](/zh/skills/loom-develop/references/quickstart)演示独立入口，[验证方法](/zh/skills/loom-develop/references/verification#test-a-project-only-loom)演示项目专用 Loom 的两项操作如何共享数据。
- **[公开网页调研](/zh/skills/loom-develop/references/code#public-web-research)** 可在 Code 和同一 Loom 的 Code 工具中使用。搜索和读取都需要宿主配置服务。
- **Agent** 接收非空白提示词。选定入口涉及的所有模型用途都需配置，包括条件分支和循环。工具来自同一个 Loom。只自动加载选中的 Skill 指令。结构化结果默认允许一次格式修正。
- **Workflow** 支持顺序步骤、值转换、向前路由、持久提问、同一 Loom 内的子工作流、顺序 `forEach` 和有次数上限的 `repeat`。子工作流共用本次 Run。工作流返回经过校验的 JSON。
- **交付**需要分别检查业务返回值和文件回执。已完成的 Run 可能决定不生成文件；失败的 Run 也可能已经交付了文件。

## 示例与限制 {#examples-and-limits}

公开包 `@intloom/hello-loom` 和 `@intloom/meeting-notes` 分别演示问候和经过复核的文档。会议纪要需要 `default` 和 `reasoning`。私有示例 Trip Planner Simple 和 Trip Planner 演示文本生成，以及结合 Skill 和 Code 工具生成结构化结果。模拟服务及模型回复的使用范围见[验证说明](https://intloom.ai/zh/docs/maintainers/development#test-scope)。

当前尚不支持跨 Loom 调用、并发循环、模型自动故障切换、对话式 Run、在 Studio 中启动 Run、手动清空单个 Loom 的数据或用 CLI 发布。承诺交付可运行的包前先说明缺少的能力。
