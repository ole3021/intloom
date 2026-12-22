# Loom 技术参考 {#reference}

本参考说明 Loom 作者可以使用的接口、类型、参数和限制。首次创建项目请从[开发指南](/zh/docs/develop/setup)开始。遇到版本不一致时，先核对[兼容性](/zh/docs/reference/versions)。

## 按开发问题查找 {#index}

| 要查什么 | 参考页面 |
| --- | --- |
| 包身份、入口位置、项目启用范围 | [package.json](/zh/docs/reference/package)、[loom.yaml](/zh/docs/reference/loom-yaml)、[intloom.json](/zh/docs/reference/intloom-json) |
| 公开调用与表单 | [entry()](/zh/docs/reference/entry)、[LoomInput](/zh/docs/reference/loom-input)、[InputDescription](/zh/docs/reference/input-description) |
| 校验与数据传递 | [Schema](/zh/docs/reference/schema)、[JSON 与类型约束](/zh/docs/reference/data) |
| 确定性逻辑与模型可调用的函数 | [Code](/zh/docs/reference/code)、[Code 工具](/zh/docs/reference/tools) |
| 模型调用 | [Agent](/zh/docs/reference/agent)、[模型用途与强度](/zh/docs/reference/models)、[结构化输出](/zh/docs/reference/structured-output) |
| 专业知识 | [Skills](/zh/docs/reference/skills) |
| 步骤、数据和分支 | [Workflow](/zh/docs/reference/workflow)、[Step](/zh/docs/reference/step)、[结果与路由](/zh/docs/reference/routing) |
| 运行信息与资源 | [Context](/zh/docs/reference/context)、[fs](/zh/docs/reference/fs)、[process](/zh/docs/reference/process)、[storage](/zh/docs/reference/storage) |
| 提问与回答 | [user.ask](/zh/docs/reference/ask) |
| 返回值和文件 | [Outcome](/zh/docs/reference/outcome)、[文件交付](/zh/docs/reference/files) |
| 排查运行问题 | [错误](/zh/docs/reference/errors)、[运行状态](/zh/docs/reference/state) |
| 从源码到安装包 | [检查与构建](/zh/docs/reference/build)、[构建产物](/zh/docs/reference/artifact) |
| 版本和未实现能力 | [版本兼容性](/zh/docs/reference/versions) |

## 导入作者接口 {#imports}

```ts
import {
  agent, ask, code, entry, formatStepPath, loomInputSchema,
  outcome, outcomeSchema, workflow,
} from "@intloom/loom-sdk";
import type {
  CodeContext, JsonValue, LoomInput, StepPath, WorkflowInput, WorkflowOutput,
} from "@intloom/loom-sdk";
import { z } from "@intloom/loom-sdk/zod";
```

只导入实际使用的符号。参数表里的 `?` 表示可省略，示意类型突出调用关系。完整的泛型推断和导出以当前安装的 SDK 声明为准。

下文用 Run 表示一次任务。入口或 Workflow 步骤实际执行一次 Code 或 Agent，就会产生一条执行记录，简称 EXE。Agent 调用的 Code 工具共用这条 EXE。

## 给编程助手的资料 {#ai}

可下载 <a href="/loom-authoring.md" download="loom-authoring.md">单文件 Markdown</a> 或 <a href="/loom-authoring.tar.gz" download="loom-authoring.tar.gz">Loom Authoring Skill</a>。两者都包含作者规范与实现状态。选择和安装方法见[使用 AI 辅助开发 Loom](/zh/docs/develop/with-ai#downloads)。
