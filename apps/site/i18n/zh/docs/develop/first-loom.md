# 创建第一个 Loom {#first-loom}

创建一个问候工具，输入 `Ada` 时返回 `Hello, Ada!`。

## 1. 创建 Loom 源码工程 {#init}

在[准备好的开发目录](/zh/docs/develop/setup)里执行：

```sh
intloom loom init ./my-greeting --name @example/my-greeting
cd my-greeting
npm install
```

`intloom loom init [DIR]` 创建最小 Code 入口。运行前请替换 `main.ts` 中的占位逻辑；占位入口可以构建，执行时会提示尚未实现。创建项目专用 Loom 时加 `--usage project`。

将 `main.ts` 替换为：

```ts
import { code } from "@intloom/loom-sdk";

export default code({
  fn({ prompt }) {
    return `Hello, ${prompt?.trim() || "world"}!`;
  },
});
```

`code()` 声明一个由程序执行的组件。没有另行声明输入时，`fn` 可以从默认输入里取得 `prompt`。函数去掉名字两侧的空白，缺少名字时使用 `world`，最后直接返回文字。

## 2. 检查、构建并运行 {#build}

```sh
intloom loom build
intloom run ./dist --prompt Ada --json
```

构建会检查源码并写入 `dist/`。用提交回执中的 `runId` 替换 `RUN_ID`：

```sh
intloom result RUN_ID --value --json
```

如果 `result.status` 还是 `not-ready`，稍后再查同一个编号。就绪后，应能看到 `result.outcome.status.reason` 为 `completed`，`result.outcome.value` 为 `"Hello, Ada!"`。

## 3. 改掉默认称呼 {#edit}

把 `main.ts` 中的 `"world"` 改为 `"friend"`，同时更新 `README.md` 对空输入的说明。重新构建，用明确的空对象启动一次，再提供一个两侧有空格的名字：

```sh
intloom loom build
intloom run ./dist --input '{}' --json
intloom run ./dist --input '{"prompt":" Ada "}' --json
```

分别查两个新编号，应该得到 `Hello, friend!` 和 `Hello, Ada!`。回到第一次的编号，结果仍是原来的问候。每次运行都有自己的输入和结果。

## 4. 下一步做什么？ {#next}

这个版本允许省略名字。如果产品要求必须填写昵称，就需要重新[设计入口与输入](/zh/docs/develop/entry)。官网的 [Hello Loom](/zh/examples/hello-loom/README) 采用 `nickname` 字段，还补充了时间与天气。

如果想做一个像 Meeting Notes 这样有多个步骤的工具，先看看[怎样设计一个 Loom](/zh/docs/develop/design)。
