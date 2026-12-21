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

将 `intloom run` 打印的 Run ID 代入 `intloom result RUN_ID`，即可查看问候语 `Hello, Ada!`。

## 兼容性与验证 {#compatibility-and-verification}

`src/loom/` 定义源码和构建格式，包括 `migration()`。`src/exec/` 负责 Code、Agent 和 Workflow 类型。`src/tools/user.ts` 定义问题和回答结构。Workflow 步骤在 `exec` 和 `ask` 中二选一。Agent 通过 `ask: true` 启用 `askUser`。Code 问题可用 `key` 标识重试时的同一个决定。

同时保持 `0.6` 声明与格式 `1`、`0.7` 声明与格式 `2` 可读。在本包运行 `bun run typecheck`、`bun run build` 和 `bun run test`。从工作区根目录运行 `bun run verify:product`，检查安装后的声明和使用旧版 SDK 的消费方。
