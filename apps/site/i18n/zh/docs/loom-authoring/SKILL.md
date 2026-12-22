---
name: loom-authoring
description: 开发和评审 Intloom 的 Loom 包。适用于创建、修改、检查或测试独立及项目 Loom、公开入口、Code、Agent、Workflow、schema、资源以及面向用户的文档。
license: Apache-2.0
compatibility: 需要能访问本目录中的参考文件，并具备受支持的 Node.js 运行时、包管理器以及版本兼容的 Intloom SDK、CLI 和 Kernel。执行示例前请先阅读 references/status.md。
---

# 编写 Intloom 的 Loom 包 {#author-an-intloom-loom}

这里介绍编程智能体的工作流程，不涉及定义运行时 Agent，也不要求每个 Loom 都包含这项 Skill。请遵守用户指定的范围和仓库指令。本文件不授予全局安装、发布、更改账号、提交或推送的权限。

## 只加载相关参考资料 {#load-only-the-relevant-reference}

先阅读[实现状态](/zh/docs/loom-authoring/references/status)，再按任务需要查阅相应资料。

- [包与声明](/zh/docs/loom-authoring/references/package)涵盖元数据、公开输入、依赖归属、README 和资源。
- [Code、Agent 和 Workflow](/zh/docs/loom-authoring/references/components)涵盖定义语义、schema、步骤控制和数据流。
- [执行模型](/zh/docs/loom-authoring/references/runtime)涵盖包解析、Run 与组件执行的边界、目录、结果和恢复。
- [编写与验证](/zh/docs/loom-authoring/references/authoring)提供最小设计示例、CLI 命令和交付检查。

这些参考资料是与人类读者共用的权威契约。不要在本技能中再复制一份定义，也不要从旧教程推断新 API。

## 工作流程 {#workflow}

### 1. 确认能力和支持情况 {#1-confirm-the-capability-and-support}

明确用户输入、预期业务结果或文件、外部服务、权限和所需工作目录。沿用已有的明确需求，仅对确实存在的歧义提问。

列出用户可以独立启动的操作。根据业务数据应该放在哪里，选择独立 Loom 或 `usage: project`。逐项明确有效与无效输入、预期结果、已有文件的处理方式，以及重试可能重复的操作。

对照实现状态，核查已安装 SDK 的声明以及 CLI 和 Kernel 的支持情况。如果目标契约还不可用，请报告缺失的框架支持。不得用复制的 SDK 类型、`as any`、`@ts-ignore`、旧声明、兼容包装或过期的构建产物掩盖缺口。只有用户明确要求仅编写源码时，才可以限于这一范围。

### 2. 选择最小且完整的设计 {#2-choose-the-smallest-complete-design}

普通业务逻辑用 Code，模型任务用 Agent，编排用 Workflow。辅助函数放在所属的执行单元内。不要仅为了展示框架特性而添加 Agent、Skill、额外工具、schema 或演示脚本。

单项操作沿用 `entry`。工具包使用 `entries` 声明带有稳定 ID 的[具名入口](/zh/docs/loom-authoring/references/package#named-entries)。每次 Run 选择一项操作，有前后依赖的工作用 Workflow 步骤顺序执行。检查所选入口所有分支和循环步骤的模型要求。内容取舍、冲突处理、数据兼容性和幂等性由 Loom 负责。

对于 Code 和 Agent，用 `entry({ component, inputSchema, mapInput })` 关联公开 Schema、可选适配器和目标。对于 Workflow，必须使用 `workflow({ inputSchema, outputSchema })`。采用可静态描述的 JSON 结构，对象用 `z.strictObject()`。入口继承两个契约，可以增加 `inputHints`。转换放在流程内部。详见 [Workflow 和 Step](/zh/docs/loom-authoring/references/components#workflow-and-step)。

需要跨重启等待的决定使用 `.step(name, ask(request))`。Code 内同一业务决定需要跨重试复用时提供稳定的 `key`。可能重复的操作应具备幂等性。

使用 `.step(name, component, options?)` 和 `.map(name, transform)`。直接传递 JSON 值，无业务内容时显式返回 `null`。领域联合表达业务拒绝，`route` 选择前向分支，异常表示技术故障。技术名符合 `^[A-Za-z][A-Za-z0-9]*$`。按需组合包内已构建的 Workflow，嵌套顺序 `forEach` 和有界 `repeat`。确认所有出口都符合 `outputSchema`。

默认保持共享数据可读。新版需要转换数据时，按版本追加[共享 Store 迁移](/zh/docs/loom-authoring/references/package#shared-store-migrations)，保留旧节点，并使用隔离的数据验证升级。不要用真实用户数据执行构建验证。

SDK 负责按共用语义读取定义。宿主负责文件解析、导入和执行环境。Compiler 验收只检查当前环境中能否加载，不涵盖独立安装或 Kernel 业务执行。通过 CLI 正常使用本地构建产物时查阅执行模型参考，遇到不可用的 API 时查阅实现状态。编写 Loom 时不要另行实现加载器、Runtime 或测试框架。

### 3. 为使用者编写包说明 {#3-write-the-package-for-its-users}

包描述、YAML 描述和 README 应面向 Loom 使用者，说明用途、输入、结果、前置条件和相关限制。将 SDK 和构建说明及实现证据放入开发者文档，不写入这份 README。可用性说明要让用户看得懂。

声明 JavaScript 和公开类型声明实际需要的依赖。项目本地 CLI 是开发工具，自行声明对 Compiler 和 Kernel 的依赖。不要把它列为 Loom 运行时依赖。源码、资源、产物和日志中都不得包含身份验证文件或密钥。

### 4. 实现时保持契约不变 {#4-implement-without-changing-contracts}

模块顶层只保留定义。业务 I/O 放在执行函数内，在边界处校验外部响应，并响应取消请求。不要在 `fn` 中再次用已选定的输入 schema 解析同一输入，也不要编造运行时长或 token 总量。

保留无关工作和已确认的包标识与版本。要求编写 Loom 或其文档，不代表用户授权重新设计框架、更改默认安装方式或发布包。

### 5. 检查、构建和验证 {#5-check-build-and-verify}

`intloom loom init [DIR]` 创建最小 Code 入口。运行前请替换 `main.ts` 中的占位逻辑。创建项目专用 Loom 时加 `--usage project`。用 `intloom loom inspect [DIR] [--entry ID] [--json]` 检查流程和模型路径，保留 `dist/`，不创建 Run。`intloom loom build` 检查声明、TypeScript、依赖、组件和资源，成功后替换 `dist/`。准备失败时保留原有构建。

用 `intloom loom info ./dist --json` 核对构建及目标入口的输入。项目专用 Loom 按[本地项目测试](/zh/docs/loom-authoring/references/authoring#test-a-project-only-loom)在隔离的 Intloom 项目中验证。多入口时脚本每次提交都要指定 `--entry ID`。保留回执，用 `intloom wait RUN_ID --json` 等待，核对返回原因、历史、结果及文件实际内容后再继续。

获得运行授权后，使用 `intloom run --source DIR --wait` 构建并运行当前源码。项目专用 Loom 需要指定 `--project ROOT` 且绑定匹配。使用已有构建时，指定构建目录，或通过 `--package NAME` 选择已安装的包。位置参数优先匹配同名本地路径。独立包名或确切版本可以请求[在数据目录中安装包](/zh/apps/cli/README#run-a-loom)。指定确切版本会保留现有默认值。运行可能调用服务或写入文件。

遵循验证参考，分别记录类型和定义检查、确定性业务测试、全新构建产物、独立使用归档和声明、通过兼容 Kernel 实际运行的证据。真实模型或服务验证以及各平台验证必须单独报告。检查实际产物时也要核对包内面向用户的 README 和随包文件。

不要编造发布、服务、历史或续跑命令，也不要为了完成某个提议中的流程而擅自调用 npm。自动化只使用文档说明的 `--json` 输出。实际发布、更改账号、提交或推送均需用户明确授权。

### 6. 准确报告结果 {#6-report-the-outcome-accurately}

列明改动、实际执行的命令和测试、覆盖范围，以及尚未支持或未经验证的内容。区分缓存结果、直接调用函数的测试、类型检查、包消费验证和真实 Run。构建失败后，绝不能以原有的 `dist/` 为依据宣称成功。
