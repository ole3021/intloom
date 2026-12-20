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
schemaVersion: "0.6"
name: Greeting
entry: ./main.ts
```

## 运行 Loom {#run-the-loom}

```sh
intloom check
intloom build
intloom run ./dist --prompt Ada
```

将 `intloom run` 打印的 Run ID 代入 `intloom result RUN_ID`，即可查看问候语 `Hello, Ada!`。
