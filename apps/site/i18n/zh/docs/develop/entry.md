# 设计入口与输入 {#entry}

入口决定使用者要提供什么，以及第一个组件会收到什么。两者可以不同。例如，对外要求填写一个叫 `nickname` 的字段，内部的问候函数只需要一个已经去掉首尾空白的字符串。

## 把可省略的名字改为必填 {#schema}

在[问候项目](/zh/docs/develop/first-loom)里，用下面的内容替换 `main.ts`。这次修改会改变调用方式，请一并更新使用说明：

```ts
import { code, entry } from "@intloom/loom-sdk";
import { z } from "@intloom/loom-sdk/zod";

const inputSchema = z.strictObject({
  nickname: z.string().trim().min(1, { error: "Enter a nickname." }).max(50),
});

export default entry({
  inputSchema,
  inputDescription: { fields: { nickname: { placeholder: "Ada" } } },
  fromEntryInput: ({ nickname }) => nickname,
  exec: code({ fn: (name: string) => `Hello, ${name}!` }),
});
```

`inputSchema` 取代默认的 `LoomInput`。校验后，`fromEntryInput` 只提取 `nickname`，所以 `fn` 收到的是字符串。提示文字 `Ada` 方便填写，留空时不会自动使用它。

## 从使用者一侧验证 {#verify}

```sh
intloom dev build
intloom loom info ./dist --inputs
intloom run ./dist --field nickname=Ada --json
intloom run ./dist --input '{"nickname":" "}' --json
```

分别查询两次任务的 [result](/zh/docs/cli/commands/result)。第一份应返回问候。第二份虽然是有效的 JSON，也可能已经拿到 Run ID，但会在入口校验时失败。原来的 `--prompt` 已经不适用于这个入口。

## 有几种合法输入时 {#alternatives}

Meeting Notes 接受 `{ prompt }` 或 `{ files }`。它用两个严格对象组成联合类型，文件分支只允许一个绝对路径。这样可以同时排除「两项都没给」和「两项都给了」，避免静默丢掉一份材料。

把读取文件留给 Code。在工作台里可以用[输入说明](/zh/docs/reference/input-description)为文字提供多行编辑，为路径提供文件选择。需要知道何时执行校验和适配时，见 [Entry 参考](/zh/docs/reference/entry)。
