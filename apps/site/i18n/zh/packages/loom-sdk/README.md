# @intloom/loom-sdk {#intloomloom-sdk}

用 TypeScript 编写 Loom。`code()` 负责业务逻辑，`agent()` 处理需要模型的任务，`workflow({ inputSchema, outputSchema })` 将多个步骤连在一起。

## 创建问候语 {#create-a-greeting}

先确认能从终端运行 Intloom CLI，再进入一个空目录。这个示例无需模型。

```sh
npm init -y
npm pkg set name=my-greeting type=module
npm install @intloom/loom-sdk
```

创建 `main.ts`：

```ts
import { code } from "@intloom/loom-sdk";

export default code({
  fn({ prompt }) {
    return `Hello, ${prompt?.trim() || "World"}!`;
  },
});
```

在 `loom.yaml` 中指定入口：

```yaml
loomProtocol: "0.8"
name: Greeting
entry: ./main.ts
```

## 运行 Loom {#run-the-loom}

```sh
intloom loom build
intloom run ./dist --prompt Ada
```

将 `intloom run` 打印的 Run ID 代入 `intloom wait RUN_ID`，即可查看问候语 `Hello, Ada!`。

要提供多项操作，将 `entry` 替换为 `entries` 下的[具名入口](/zh/skills/loom-develop/references/package#named-entries)。从 Intloom 0.9.1 起，可在顶层设置 `defaultEntry`，值为 `entries` 中的 ID。调用方省略 `--entry ID` 时执行对应操作，显式选择则优先使用指定的操作。只有一个入口时会自动选中。

Code、Agent 工具和动态指令可以从 `context.entryId` 读取所选 ID。单独声明 `entry` 时使用 `main`。每项操作有自己的输入和结果，共享 Loom Store 和迁移。

## 公开网页调研 {#public-web-research}

Code 和同一 Loom 的 Code 工具可以使用 `CodeContext.web` 搜索和读取网页。`src/tools/web.ts` 定义输入与返回类型。Kernel 负责服务商配置、网络访问和请求限制。用法见[作者参考](/zh/skills/loom-develop/references/code#public-web-research)。

## 兼容性与验证 {#compatibility-and-verification}

作者编写的 `loom.yaml` 对应 `loomDeclarationSchema` 和 `LoomDeclaration`，生成的 `loom.json` 对应 `CompiledLoom`。`@intloom/loom-sdk/framework` 还提供 `toJsonSchema()`，用于将 Zod schema 转为 JSON Schema。通过 `WorkflowStep.component` 可以查看步骤的调用目标。

`ModelPurpose` 的取值为 `default`、`reasoning` 和 `coding`。Agent 定义、构建清单、设置和组件执行记录中的模型用途统一用 `@intloom/loom-sdk/framework` 导出的 `modelPurposeSchema` 校验。

`src/loom/` 定义源码和构建格式，包括 `migration()`。`src/exec/` 负责组件类型。`src/tools/user.ts` 定义问题和回答结构。Workflow 使用 `.step(name, ask(request))`。Agent 通过 `ask: true` 启用 `askUser`。Code 问题可用 `key` 标识重试时的同一个决定。

在 `src/exec/workflow/` 中，`builder.ts` 规范化 Step 选项，`connections.ts` 检查路由、循环和出口的数据流。构建后的 Workflow 类型只保留两个 Schema 参数。`definition.ts` 校验节点树，`schema.ts` 检查静态契约，`graph.ts` 负责路径、遍历和路由目标。Compiler 和 Kernel 通过框架导出共用这些规则。

协议 `0.8` 和产物格式 `5` 下，`src/loom/describe.ts` 生成递归的 `definition.steps` 和 Workflow 的 `definition.result.schema`。`entries[ID].output` 描述文件。在包内用 `bun run typecheck` 检查作者类型推断，用 `bun run build` 和 `bun run test` 验证运行时校验。仓库的归档测试通过独立安装检查声明。
