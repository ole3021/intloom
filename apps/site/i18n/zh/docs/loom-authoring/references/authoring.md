# 编写与验证 {#authoring-and-verification}

先阅读[实现状态](/zh/docs/loom-authoring/references/status)。下方的 Code 示例采用当前工作区 SDK 和 Compiler 已支持的 `0.6` 编写契约。使用已安装的工具链前，请核实兼容性。

## 1. 定义面向用户的契约 {#1-define-the-user-contract}

明确能力、所需输入、业务结果、文件要求、外部服务和权限。选择最简单且完整的形式。普通逻辑用 Code，模型任务用 Agent，编排用 Workflow。即使由编程智能体开发，也不必因此给 Loom 添加 Agent 或 Skill。

编写面向用户的包描述和 README。编写工具及框架细节应放在这里的开发者文档中，不要写入包简介。

## 2. 准备元数据和依赖 {#2-prepare-metadata-and-dependencies}

用 `intloom dev init ./my-loom --name @your-scope/my-loom` 在新目录中创建源码包。初始项目使用默认的 `LoomInput`，无需模型。下例将 `prompt` 改为必填的 `nickname`。

将以下字段合并到 `my-loom/package.json`，保留自动生成的包名、版本、`private`、`type` 和 `dependencies`：

```json
{
  "description": "Enter a nickname to receive a personal welcome to Intloom.",
  "scripts": {
    "typecheck": "intloom check",
    "build": "intloom build",
    "start": "intloom run ./dist"
  }
}
```

在 `dependencies` 中保留 `@intloom/loom-sdk`。如果项目自带 CLI，将兼容的 `@intloom/cli` 放在 `devDependencies`。在 `my-loom` 目录中安装依赖，例如运行 `npm install`。参阅[推荐目录和依赖规则](/zh/docs/loom-authoring/references/package#source-package)。构建时无须单独安装 TypeScript 或创建 `tsconfig.json`。

## 3. 定义最小 Code {#3-define-a-minimal-code}

用以下内容替换 `my-loom/main.ts`：

```ts
import { code, entry } from "@intloom/loom-sdk";
import { z } from "@intloom/loom-sdk/zod";

const inputSchema = z.object({
  nickname: z.string().trim().min(1),
});

const greet = code({
  inputSchema,
  fn({ nickname }, context) {
    context.signal.throwIfAborted();
    return `Hello, ${nickname}! Welcome to Intloom.`;
  },
  outputSchema: z.string(),
});

export default entry({ inputSchema, exec: greet });
```

更新 `my-loom/loom.yaml`：

```yaml
schemaVersion: "0.6"
name: Personal welcome
description: Enter a nickname to receive a personal welcome to Intloom.
entry: ./main.ts
```

在 `my-loom/README.md` 中说明新的输入方式 `{ "nickname": "Ada" }` 和预期的问候语。选定的公开 schema 在调用 `fn` 前解析一次输入，函数直接返回字符串。这里无需包装为 Workflow 结果，也不需要声明文件产物。异步业务逻辑可以使用异步 `fn`，定义形式不变。

将任务的 I/O 放在 `fn` 内。[入口](/zh/docs/loom-authoring/references/package#public-input)选择公开 schema 和可选适配器。这里同一个 schema 也为 `greet` 提供类型，使它可作为 Step 复用。导入外部模块时使用已声明的依赖，导入同包辅助模块时使用普通相对路径。

仓库的 `examples/hello-loom/` 源码展示了这种结构，包含天气、本地化和 Intloom 简介。它的 README 面向用户。不要将过期的 `dist/` 或其他旧版示例目录视为当前版本可以构建的证据。

## 4. 检查与构建 {#4-check-and-build}

将兼容的 CLI 工具安装为开发依赖后，在编写 Loom 的项目中运行上面的脚本。

```sh
bun run typecheck
bun run build
```

如果 `intloom` 已加入 `PATH`，也可以在 `my-loom` 的上一级目录运行以下命令：

```sh
intloom check ./my-loom
intloom build ./my-loom
```

路径从调用方的当前目录解析。[CLI 指南](/zh/apps/cli/README#check-and-build)介绍了帮助、JSON 诊断、以 `-` 开头的路径和退出码。

`check` 和 `build` 共用准备流程。检查会校验定义、类型和资源，不写入 `dist/`。准备失败时保留已有产物。准备成功后，构建会替换 `dist/` 的全部内容。Compiler 不会主动调用任务函数、schema 的细化校验或转换函数，也不会调用模型来验证业务行为。

准备工作按以下顺序进行。

1. 校验源码声明、类型和依赖，将 ESM、公开类型声明和映射文件编译到临时包中。
2. 准备最终交付给消费方的 `package.json`、默认包文档和显式声明的资源。加载定义前，检查[打包后入口的声明](/zh/docs/loom-authoring/references/package#distribution)。
3. 在新进程中加载生成的模块，只检查所选入口、可选主 Agent 及它们组合的组件。未选中的导出不会带入 Skill。
4. 校验并复制其余 Skill 材料。将[产物清单和构建 ID](/zh/docs/loom-authoring/references/package#distribution) 写入 `loom.json`，检查文件、引用和依赖。
5. 启动**第二个全新的检查进程**，将声明的结构与准备好的包中的实际定义和 schema 比对。结构发生变化会导致准备失败。
6. 每次加载须在 30 秒内完成，且不能改变临时包中的文件。成功后，检查命令移除临时包，构建命令用准备好的内容替换 `dist/`。清理警告不影响构建成功。失败时请按提示的文件、字段和修正建议处理。

每次准备都会使用两个独立于 TypeScript 编译器进程的定义加载进程。它们不调用任务函数、动态业务指令、Step 转换或业务 schema 回调。最终加载不会复用发现阶段的 ESM 缓存。临时目录与最终的 `dist/` 目录仍然不同，使用本地 Kernel 需要另外进行。

**加载定义不提供沙箱隔离。** 两个进程在**各自加载时**都会以自身权限执行模块顶层代码，可能产生副作用。启动或关闭进程不会撤销文件系统或网络操作。只检查可信源码，将业务 I/O 放在执行函数中。这两次加载都不构成 Kernel RUN，也不能证明任意运行时值的有效性、业务正确性、未来依赖环境的兼容性或模型可靠性。

Compiler 只在当前环境中加载并读取准备好的产物，不做独立安装，也不调用 Kernel。构建成功后，在 `my-loom` 的上一级目录执行：

```sh
intloom run ./my-loom/dist --input '{"nickname":"Ada"}'
```

将回执中的任务编号填入 `intloom result RUN_ID --value`。结果就绪后，应能看到问候语 `Hello, Ada! Welcome to Intloom.`。

使用项目本地可执行文件时，可在该项目中通过上面的 `start` 脚本执行 `bun run start --input '{"nickname":"Ada"}'`。运行是显式发起的业务操作，不会自动重新构建。输入文件、模型、工作目录和提问方式见 [CLI 指南](/zh/apps/cli/README#run-a-loom)。宿主仍可使用 [Kernel 库](/zh/packages/kernel/README#code-runs)。在同一路径重新构建同一个 Loom 会复用其数据。桌面端尚未接入运行能力，详见[实现状态](/zh/docs/loom-authoring/references/status)。

重置状态需要用户显式执行管理操作，构建或重新加载时不会重置。计划提供手动清理单个 Loom 数据的命令，但删除范围和语法尚未定稿。不要据此虚构命令，也不要删除 Store、运行历史、生成的产物、包文件或业务工作目录。

## 5. 验证将要交付的内容 {#5-verify-what-will-be-delivered}

请分别记录以下证据。

1. **类型和定义检查**　核实实际支持的 SDK 声明、公开输入和结果类型、模块引用及资源诊断。
2. **业务测试**　检查输入约束、预期结果、外部服务失败时的行为以及取消操作。适当使用确定性测试夹具，并与真实服务或模型的测试区分开。
3. **全新构建**　检查本次实际生成的 ESM、声明、元数据、README 和资源，不使用旧输出目录。
4. **独立使用**　在作者的依赖树之外安装打包产物，仅使用已发布的依赖来导入该包并使用其公开类型声明。
5. **运行时执行**　通过兼容的 Kernel 运行该包，验证实际输入和结果处理、目录、取消及运行时事实。仅直接测试函数不足以证明 Kernel 的执行行为。

独立使用归档和运行时执行是两项单独的工程与交付检查。Compiler 不会自动执行它们，也不要求每次检查或构建之后都默认执行。遵循任务授权的验证范围。Compiler 成功加载产物不表示已经做过这两项检查。

在本仓库中工作时，请按根目录的包脚本和维护者文档使用锁定的工具链及 CI 验证矩阵。本地构建或缓存任务结果无法替代完整的平台验证或发布验证。

已确认的后续 CLI 发布操作以作者项目为操作上下文，发布该项目的构建产物，开发目录本身不参与发布。发布策略保留在源码项目中。构建产物保留供消费方使用的元数据、公开包信息和源码中的 `private` 设置。`private: true` 禁止发布，且不会被自动移除。具体发布选项仍待确定，当前 CLI 没有发布命令。发布、更改账号、修改版本、提交和推送都需要用户明确授权，本指南不能授予这些权限。
