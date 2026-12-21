# 创建第一个 Loom {#first-loom}

我们来做一个可以反复使用的问候工具。使用者输入 `Ada`，它就回复 `Hello, Ada!`。先运行初始版本，再改一处行为，验证修改是否生效。

## 1. 创建项目 {#init}

在[准备好的开发目录](/zh/docs/develop/setup)里执行：

```sh
intloom dev init ./my-greeting --name @example/my-greeting
cd my-greeting
npm install
```

如果已经用 [init](/zh/docs/cli/dev/init) 创建了项目，跳过第一行，进入已有目录并确认依赖已安装。`package.json` 声明 SDK 依赖，`loom.yaml` 里的 `entry: ./main.ts` 指向入口。打开 `main.ts`：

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
intloom dev check
intloom dev build
intloom run ./dist --prompt Ada --json
```

每一步成功后再继续。`check` 验证源码，`build` 写出 `dist/`，`run` 提交本地构建。记下回执中的 `runId`，用它替换 `RUN_ID`：

```sh
intloom result RUN_ID --value --json
```

如果 `result.status` 还是 `not-ready`，稍后再查同一个编号。就绪后，应能看到 `result.outcome.status.reason` 为 `completed`，`result.outcome.value` 为 `"Hello, Ada!"`。

## 3. 改掉默认称呼 {#edit}

把 `main.ts` 中的 `"world"` 改为 `"friend"`，同时更新 `README.md` 对空输入的说明。重新构建，用明确的空对象启动一次，再提供一个两侧有空格的名字：

```sh
intloom dev build
intloom run ./dist --input '{}' --json
intloom run ./dist --input '{"prompt":" Ada "}' --json
```

分别查两个新编号，应该得到 `Hello, friend!` 和 `Hello, Ada!`。回到第一次的编号，结果仍是原来的问候。每次运行都有自己的输入和结果。

## 4. 下一步做什么？ {#next}

这个版本允许省略名字。如果产品要求必须填写昵称，就需要重新[设计入口与输入](/zh/docs/develop/entry)。官网的 [Hello Loom](/zh/examples/hello-loom/README) 采用 `nickname` 字段，还补充了时间与天气。

如果想做一个像 Meeting Notes 这样有多个步骤的工具，先看看[怎样设计一个 Loom](/zh/docs/develop/design)。
