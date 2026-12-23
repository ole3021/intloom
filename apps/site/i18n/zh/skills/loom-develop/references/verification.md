# 验证 Loom {#verify-a-loom}

## 检查与构建 {#check-and-build}

在包含 `loom.yaml` 的源码目录中运行：

```sh
intloom loom inspect --json
intloom loom build --json
intloom loom info ./dist --json
```

路径从调用方的当前目录解析。[CLI 指南](https://intloom.ai/zh/apps/cli/README#check-and-build)介绍了帮助、JSON 诊断、以 `-` 开头的路径和退出码。

`intloom loom inspect` 与 `intloom loom build` 共用同一套准备流程。在 `result.entries` 中检查公开 Schema、路由和嵌套 Agent 的路径。可用 `--entry ID` 在整个包检查通过后筛选要显示的入口。只有构建成功才替换 `dist/`。两条命令都不创建 Run。

准备工作按以下顺序进行。

1. 校验源码声明、类型和依赖，将 ESM、公开类型声明和映射文件编译到临时包中。
2. 准备最终交付给消费方的 `package.json`、默认包文档和显式声明的资源。加载定义前，检查[打包后入口的声明](/zh/skills/loom-develop/references/package#distribution)。
3. 在新进程中加载生成的模块，检查每个声明的入口、可选主 Agent 及它们组合的组件。未选中的导出不会带入 Skill。
4. 校验并复制其余 Skill 材料。将[产物清单和构建 ID](/zh/skills/loom-develop/references/package#distribution) 写入 `loom.json`，检查文件、引用和依赖。
5. 启动**第二个全新的检查进程**，将声明的结构与准备好的包中的实际定义和 schema 比对。结构发生变化会导致准备失败。
6. 每次加载必须在 30 秒内完成，且不能改动准备好的文件。构建成功后检查清理警告。

每次准备都会使用两个独立于 TypeScript 编译器进程的定义加载进程。它们不调用任务函数、动态业务指令、Step 转换或业务 schema 回调。最终加载不会复用发现阶段的 ESM 缓存。临时目录与最终的 `dist/` 目录仍然不同，使用本地 Kernel 需要另外进行。

**加载定义不提供沙箱隔离。** 两个进程在**各自加载时**都会以自身权限执行模块顶层代码，可能产生副作用。启动或关闭进程不会撤销文件系统或网络操作。只检查可信源码，将业务 I/O 放在执行函数中。这两次加载都不构成 Kernel Run，也不能证明任意运行时值的有效性、业务正确性、未来依赖环境的兼容性或模型可靠性。

## 运行独立 Loom {#run-a-standalone-loom}

对[快速入门](/zh/skills/loom-develop/references/quickstart)中的问候工具，运行：

```sh
intloom run ./dist --prompt Ada --json
```

受理回执包含 `runId`、`requestId` 和 `entryId`（本例为 `main`）。将 `runId` 填入 `intloom wait RUN_ID --timeout 60 --json`。检查 `result.outcome.value` 是否为 `Hello, Ada!`。

重置状态需要用户显式执行管理操作，构建或重新加载时不会重置。计划提供手动清理单个 Loom 数据的命令，但删除范围和语法尚未定稿。不要据此虚构命令，也不要删除 Store、运行历史、生成的产物、包文件或业务工作目录。

## 测试项目专用 Loom {#test-a-project-only-loom}

这个示例有两项操作，只需要 SDK 和 CLI。在单独的源码目录中执行 `intloom loom init . --usage project --name @example/notes`，再执行 `npm install`。用以下内容替换初始的 `loom.yaml`：

```yaml
loomProtocol: "0.8"
name: Notes
usage: project
entries:
  save: ./main.ts#save
  read: ./main.ts#read
```

用以下内容替换 `main.ts`：

```ts
import { code, entry } from "@intloom/loom-sdk";
import { z } from "@intloom/loom-sdk/zod";

export const save = entry({
  inputSchema: z.strictObject({ note: z.string().trim().min(1) }),
  inputHints: { fields: { note: { label: "New note" } } },
  mapInput: ({ note }) => note,
  component: code({
    async fn(note: string, context) {
      await context.storage.set("latest", { note }, { scope: "loom" });
      return context.entryId;
    },
  }),
});

export const read = code({
  async fn(_, context) {
    return (await context.storage.get("latest", { scope: "loom" })) ?? null;
  },
});
```

更新包描述和 README。新建一个同级目录放业务数据。每一步成功后再执行下一步，把两次回执中的 `runId` 分别填入等待命令：

```sh
intloom loom build
intloom loom info ./dist --json
intloom loom info ./dist --entry save --inputs
mkdir ../playground
intloom project init ../playground
intloom project add ./dist --project ../playground
intloom project status --project ../playground --json
intloom run --package @example/notes --project ../playground --entry save --field note=Coffee --json
intloom wait SAVE_RUN_ID --timeout 60 --json
intloom run --package @example/notes --project ../playground --entry read --json
intloom wait READ_RUN_ID --timeout 60 --json
intloom runs --loom @example/notes --entry read --json
```

`project status --json` 应为这个 Loom 返回 `readiness: "ready"`。若为 `partial` 或 `unavailable`，请在 `info.entries` 查看每项操作的 `ready`、`missingPurposes` 和 `effortPlan`。用 `loom info NAME --project DIR --entry ID` 对已启用的包预览推理强度。项目专用构建产物的静态预览不接受强度选项。

两次 `result.outcome.value` 应依次为 `save` 和 `{"note":"Coffee"}`。两个 Run 编号不同，使用该项目中同一份 Loom 共享存储。重复写入相同内容，再核对一次。实际业务如何处理重复、冲突、无效输入和写入中断，需要由作者明确决定。脚本漏选入口或指定未知入口时会在创建 Run 前失败。

`wait` 的退出码：完成为 `0`，失败、取消或找不到任务为 `1`，参数错误为 `2`，遇到问题、暂停、中断或超时为 `3`。查看 `result.reason`。用 `intloom state RUN_ID --questions --json` 了解情况，按需执行 `intloom answer QUESTION_ID` 或 `intloom resume RUN_ID`。超时或按 `Ctrl+C`（退出码 `130`）均保留任务。失败时检查 `intloom history RUN_ID --failures --json`、`result.outcome.error` 和可能存在的 `failedStep`。对照 `result.outcome.files` 核查实际文件。

`intloom run --source DIR --wait` 先构建源码，再等待完成或需要处理的情况。构建失败即停止提交，即使已有 `dist/`。`usage: project` 需要加 `--project ROOT`，并事先用 `project add` 绑定同一份 `dist/`。运行不会初始化项目或更改绑定。`--wait` 与 `wait RUN_ID` 使用相同的原因和退出码。`intloom runs --project ROOT` 按真实项目目录筛选。

## 验证独立安装 {#verify-an-independent-installation}

请分别记录以下证据。

1. **类型和定义检查**　核实实际支持的 SDK 声明、公开输入和结果类型、模块引用及资源诊断。
2. **业务测试**　检查输入约束、预期结果、外部服务失败时的行为以及取消操作。适当使用确定性测试夹具，并与真实服务或模型的测试区分开。
3. **全新构建**　检查本次实际生成的 ESM、声明、元数据、README 和资源，不使用旧输出目录。
4. **独立使用**　在作者的依赖树之外安装打包产物，仅使用已发布的依赖来导入该包并使用其公开类型声明。
5. **运行时执行**　通过兼容的 Kernel 运行该包，验证实际输入和结果处理、目录、取消及运行时事实。仅直接测试函数不足以证明 Kernel 的执行行为。

执行 `npm pack ./dist --json`，将返回的文件清单与 `artifact.files` 加上 `loom.json` 进行比对。在源码树之外的空目录中执行 `npm init -y` 和 `npm install /absolute/path/to/package.tgz`。以上例为例，在消费模块中写入 `import { save, read } from "@example/notes"`，用严格的 NodeNext 解析规则检查类型。在该目录执行 `intloom project init` 和 `intloom project add @example/notes`，再用 `--project .` 重复提交。逐项验证要交付的操作。这些检查无须发布。

在本仓库中工作时，请按根目录的包脚本和维护者文档使用锁定的工具链及 CI 验证矩阵。本地构建或缓存任务结果无法替代完整的平台验证或发布验证。

当前 CLI 没有发布命令。计划中的发布操作会从 Loom 源码工程读取发布策略，只发布构建产物。构建产物保留供消费方使用的元数据、公开包信息和源码中的 `private` 设置。`private: true` 禁止发布，且不会被自动移除。具体发布选项仍待确定。发布、更改账号、修改版本、提交和推送都需要用户明确授权，本指南不能授予这些权限。
