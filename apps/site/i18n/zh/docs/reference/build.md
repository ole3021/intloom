# Compiler 检查、构建与诊断 {#build}

`intloom loom build` 检查声明、TypeScript、依赖、组件和资源，成功后替换 `dist/`。准备失败时保留原有构建。

## 输入和编译设置 {#source}

从包含 [loom.yaml](/zh/docs/reference/loom-yaml) 和 [package.json](/zh/docs/reference/package) 的目录开始，先安装依赖。Compiler 从选中的模块沿导入关系进行编译。TypeScript 设置固定，包括 ES2022、NodeNext、`strict`、`exactOptionalPropertyTypes`、`noUncheckedIndexedAccess` 和 `verbatimModuleSyntax`。源码目录中的 `tsconfig.json` 不会改变这些设置。

- 本地实现采用 `.ts` 或 `.mts`。相对导入可以写源码扩展名，也可以写对应的 `.js`、`.mjs`。不支持把本地 JavaScript 实现模块和手写声明文件作为编译输入。
- 导入 JSON 时使用 `import settings from "./settings.json" with { type: "json" }`。根目录的 `package.json` 和 `loom.json` 保留给软件包元数据。
- 文件和命令操作使用 [context.fs](/zh/docs/reference/fs) 和 [context.process](/zh/docs/reference/process)。编译后的模块导入 `fs`、`fs/promises` 或 `child_process`（包括 `node:` 写法）会产生 `UNMANAGED_CAPABILITY`。
- 源码和资源留在包内。不要使用符号链接、根目录的 `dist/` 文件，也不要按自身 npm 包名导入模块。

## 验证范围 {#verification}

Compiler 检查类型、入口适配器、依赖声明、编译结果以及其他包能否使用生成的声明。第一个独立 Node 进程检查选中的定义、输入 Schema、输入提示和工具。收集 Skill 并组装[构建产物](/zh/docs/reference/artifact)后，第二个进程会加载完整软件包，对照检查定义和文件清单。

每次检查进程的时限为 30 秒。两个进程都不会调用 `fn` 或生成模型回复。本地检查也没有验证压缩包的实际安装。参阅[测试 Loom](/zh/docs/develop/testing)。

## 结果与诊断 {#diagnostics}

`@intloom/compiler` 提供 `check(sourceDir)`、`inspect(sourceDir)` 和 `build(sourceDir)`。三个函数各接收一个字符串，分别返回解析为 `CheckResult`、`InspectResult` 和 `BuildResult` 的 Promise。当前目录用 `"."` 表示。三者都进行两轮检查，只有 `build` 替换 `dist/`。

| 结果 | 字段 |
| --- | --- |
| 检查通过 | `passed: true`，可选 `warnings` |
| 预览通过 | `passed: true`、`manifest`，可选 `warnings` |
| 构建成功 | `built: true`、绝对路径 `outputDir`、`manifest`，可选 `warnings` |
| 失败 | `passed: false` 或 `built: false`，以及非空的 `issues` |

CLI 的 [loom inspect](/zh/docs/cli/dev/inspect) 从 `manifest` 选取 `name`、`package` 和 `entries` 放进 JSON 回执。`loom build --json` 在 `result` 中返回完整的构建结果。

`CompilerIssue` 包含 `code`、`message`，还可能提供相对于源码目录的 `file`、从 1 开始的 `line` 和 `column`、字段 `path` 和 `suggestion`。先修正声明错误，再排查后续的导入问题。准备失败时原构建仍然保留。`OUTPUT_RESTORE_FAILED` 会指出保留的备份，`CLEANUP_FAILED` 也可能在构建成功时出现。
