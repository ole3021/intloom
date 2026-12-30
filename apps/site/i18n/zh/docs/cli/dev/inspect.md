# 预览 Loom 结构：loom inspect {#inspect}

运行前可用 `intloom loom inspect [DIR] [--entry ID] [--json]` 检查源码工程并查看公开入口。该命令保留现有 `dist/`，不创建 Run，也不调用模型。

## 阅读流程结构 {#structure}

请先安装 Loom 的依赖，在包含 `loom.yaml` 的目录中运行：

```sh
intloom loom inspect
intloom loom inspect --entry main --json
```

概览显示全部入口，并标注已声明的默认入口。JSON 中的 `result.defaultEntry` 给出该入口的 ID。单个 `entry` 的 ID 为 `main`。使用 `entries` 的包应选择其中声明的 ID。`--entry` 在整个包通过 [Compiler 检查](/zh/docs/reference/build)后筛选显示结果。

对于 Workflow，先核对输入和结果是否符合预期，再逐条检查路由，包括提前结束的分支。`documents.review.check` 这样的嵌套名称表示 Agent 的静态位置。将该路径传给 `--step-effort`，设置对每一轮生效。在[历史](/zh/docs/cli/commands/history)中，`documents[16].review.check` 表示第十七项。

## 阅读 JSON 回执 {#json}

成功时 `command` 为 `loom inspect`，`sourceDir` 指向源码目录。`result` 中包含 `passed: true`、`name`、`package`、`entries` 和可能出现的 `warnings`。对每个选中的入口，检查：

- `definition.input` 以及 Workflow 的 `definition.result.schema`。
- `definition.steps` 中的嵌套调用、循环、转换和路由。选择函数显示为 `select: true` 并附带分支表。
- `definition.requiredPurposes` 中所有分支所需的模型用途，以及声明了工具时的 `tools.entry` 或 `tools.steps`。

编译错误（包括无效的 `defaultEntry`）返回退出码 `1`、`result.passed: false` 和 `result.issues`。给 `--entry` 传入未知 ID 时返回用法错误，退出码为 `2`。

## 哪些行为仍需实际运行？ {#limits}

仅检查可信源码。准备阶段会以本机权限导入模块，检查声明的结构，不执行步骤。要验证模型回复、实际路由和文件交付，请[构建](/zh/docs/cli/dev/build)后使用有代表性的输入[运行](/zh/docs/cli/dev/run) Loom。
