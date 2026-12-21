# 开发 Loom 需要准备什么？ {#setup}

开发第一个 Loom，只需要一个能运行 Intloom CLI 的终端、一个文本编辑器和基本的 TypeScript 知识。接下来的问候项目完全在本机运行，无需模型账号。

## 检查开发环境 {#environment}

本指南使用 macOS 或 Linux、Node.js 26.4.0 及以上版本和 Intloom CLI。先检查本机环境：

```sh
node --version
npm --version
intloom --version
```

如果还没有 CLI，请按[安装说明](/zh/docs/guide/install)准备。下文假设 `intloom` 已经在 `PATH` 中，可以从终端直接调用。团队项目也可以把 `@intloom/cli` 固定在 `devDependencies`，通过项目脚本调用。

## 哪些工具会参与开发？ {#tools}

| 工具 | 开发时怎样用 |
| --- | --- |
| `@intloom/loom-sdk` | 在源码里定义输入、执行逻辑和结果。初始项目已经声明这项依赖 |
| Compiler | 由 `intloom dev check` 和 `intloom dev build` 调用，检查 TypeScript 和 Loom 定义，准备可安装的软件包 |
| Kernel | 由 `intloom run` 使用，执行构建好的 Loom，提供文件、提问、模型和运行记录等能力 |

CLI 会带上所需的 Compiler 和 Kernel。普通 Loom 不需要单独安装它们。编译使用固定的严格设置，无需创建 `tsconfig.json`。有关源码依赖的选择，参阅[软件包配置](/zh/docs/reference/package)。各个工具如何配合，见 [Intloom 的整体架构](/zh/docs/internals/architecture)。

## 开始前选好工作位置 {#trust}

选择一个你有权写入的开发目录。检查和构建会执行模块顶层代码，实际运行还能访问当前账号有权使用的文件和服务。阅读第三方源码后再安装依赖和执行命令。调试时使用可公开的样本，把密钥留在项目之外。

下一步：[创建第一个 Loom](/zh/docs/develop/first-loom)。如果希望让编程助手参与，可以同时准备 [AI 开发资料](/zh/docs/develop/with-ai)。开发时可以随时在[技术参考](/zh/docs/reference/overview)中查找接口和类型。
