# @intloom/loom-sdk {#intloomloom-sdk}

用 TypeScript 编写 Loom。`code()` 负责业务逻辑，`agent()` 处理需要模型的任务，`workflow()` 将多个步骤连在一起。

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
schemaVersion: "0.7"
name: Greeting
entry: ./main.ts
```

## 运行 Loom {#run-the-loom}

```sh
intloom dev check
intloom dev build
intloom run ./dist --prompt Ada
```

将 `intloom run` 打印的 Run ID 代入 `intloom wait RUN_ID`，即可查看问候语 `Hello, Ada!`。

要提供多项操作，将 `entry` 替换为 `entries` 下的[具名入口](/zh/docs/loom-authoring/references/package#named-entries)，用 `--entry ID` 选择一项。Code、Agent 工具和动态指令可以读取 `context.entryId`。传统 `entry` 使用 `main`。每项操作有自己的输入和结果，共享 Loom Store 和迁移。

## 兼容性与验证 {#compatibility-and-verification}

`src/loom/` 定义源码和构建格式，包括 `migration()`。`src/exec/` 负责 Code、Agent 和 Workflow 类型。`src/tools/user.ts` 定义问题和回答结构。Workflow 步骤在 `exec` 和 `ask` 中二选一。Agent 通过 `ask: true` 启用 `askUser`。Code 问题可用 `key` 标识重试时的同一个决定。

同时保持 `0.6` 的格式 `1`、`0.7` 的格式 `2` 和具名入口的格式 `3` 可读。宿主通过 `@intloom/loom-sdk/framework` 中的 `compiledEntries()` 以统一的入口映射读取三种格式。在本包运行 `bun run typecheck`、`bun run build` 和 `bun run test`。从工作区根目录运行 `bun run verify:product`，检查安装后的声明和使用旧版 SDK 的消费方。
