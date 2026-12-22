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
loomProtocol: "0.8"
name: Greeting
entry: ./main.ts
```

## 运行 Loom {#run-the-loom}

```sh
intloom dev build
intloom run ./dist --prompt Ada
```

将 `intloom run` 打印的 Run ID 代入 `intloom wait RUN_ID`，即可查看问候语 `Hello, Ada!`。

要提供多项操作，将 `entry` 替换为 `entries` 下的[具名入口](/zh/docs/loom-authoring/references/package#named-entries)，用 `--entry ID` 选择一项。Code、Agent 工具和动态指令可以读取 `context.entryId`。传统 `entry` 使用 `main`。每项操作有自己的输入和结果，共享 Loom Store 和迁移。

## 兼容性与验证 {#compatibility-and-verification}

`src/loom/` 定义源码和构建格式，包括 `migration()`。`src/exec/` 负责 Code、Agent 和 Workflow 类型。`src/tools/user.ts` 定义问题和回答结构。Workflow 步骤在 `exec` 和 `ask` 中二选一。Agent 通过 `ask: true` 启用 `askUser`。Code 问题可用 `key` 标识重试时的同一个决定。

Compiler 将 `loomProtocol: "0.8"` 写入 `loom.json`，产物格式为 `4`。单入口 `entry` 编译为 `entries.main`。每个 `entries[ID]` 保存入口引用、`definition`、`output` 以及可选的适配器和工具。静态定义包含标签、路由、可选循环描述和模型用途。可执行回调保留在模块中。

用 `.step(name, component, options?)` 直接传递上一步的业务值。`label` 和 Agent 的 `modelOptions` 不会改变连接方式。需要完整结果、转换或路由时用 `.step(name, { exec, ... })`。技术名在同一入口内唯一，标签可重复。允许 `OCR`、`PDF` 等名称，方括号保留给控制目标。
