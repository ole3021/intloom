# 设计入口与输入 {#entry}

入口决定使用者要提供什么，以及第一个组件会收到什么。两者可以不同。例如，对外要求填写一个叫 `nickname` 的字段，内部的问候函数只需要一个已经去掉首尾空白的字符串。

## 把可省略的名字改为必填 {#schema}

在[问候示例](/zh/docs/develop/first-loom)里，用下面的内容替换 `main.ts`。这次修改会改变调用方式，请一并更新使用说明：

```ts
import { code, entry } from "@intloom/loom-sdk";
import { z } from "@intloom/loom-sdk/zod";

const inputSchema = z.strictObject({
  nickname: z.string().trim().min(1, { error: "Enter a nickname." }).max(50),
});

export default entry({
  inputSchema,
  inputHints: { fields: { nickname: { placeholder: "Ada" } } },
  mapInput: ({ nickname }) => nickname,
  component: code({ fn: (name: string) => `Hello, ${name}!` }),
});
```

`inputSchema` 取代默认的 `LoomInput`。校验后，`mapInput` 只提取 `nickname`，所以 `fn` 收到的是字符串。提示文字 `Ada` 方便填写，留空时不会自动使用它。

## 从使用者一侧验证 {#verify}

```sh
intloom loom build
intloom loom info ./dist --inputs
intloom run ./dist --field nickname=Ada --json
intloom run ./dist --input '{"nickname":" "}' --json
```

分别检查两次返回的结果。第一份应返回问候。第二份虽然是有效的 JSON，也可能已经拿到 Run ID，但会在入口校验时失败。原来的 `--prompt` 已经不适用于这个入口。

## 有几种合法输入时 {#alternatives}

Meeting Notes 接受 `{ prompt }` 或 `{ files }`。它用两个严格对象组成联合类型，文件分支只允许一个绝对路径。这样可以同时排除「两项都没给」和「两项都给了」，避免静默丢掉一份材料。

对于 [Workflow](/zh/docs/reference/workflow#input)，用 `workflow({ inputSchema, outputSchema })` 声明两个 Schema，入口直接继承。Meeting Notes 通过 `entry({ component: minutes, inputHints })` 补充表单提示，在 `prepare` 中去掉首尾空白。将转换放在 Workflow 内部，作为子流程调用和通过公开入口运行时就能遵循相同的规则。

把读取文件留给 Code。可以用[输入提示](/zh/docs/reference/input-description)让工作台为文字提供多行编辑器，为路径提供文件选择器。需要知道何时执行校验和适配时，见 [Entry 参考](/zh/docs/reference/entry)。

## 提供多项独立操作 {#operations}

假设使用者希望单独检查昵称，无需生成问候。保留上面的问候逻辑，向 `main.ts` 追加以下导出：

```ts
export const check = entry({
  inputSchema,
  component: code({
    fn({ nickname }: z.output<typeof inputSchema>, context) {
      return { operation: context.entryId, nickname };
    },
  }),
});
```

在 `loom.yaml` 中保留 `loomProtocol: "0.8"`，把 `entry: ./main.ts` 换成：

```yaml
defaultEntry: greet
entries:
  check:
    name: Check nickname
    entry: ./main.ts#check
  greet: ./main.ts
```

```sh
intloom loom build
intloom loom info ./dist
intloom run ./dist --field nickname=Ada --json
intloom run ./dist --entry check --field nickname=Ada --json
```

设置 `defaultEntry: greet` 后，原命令仍返回 `Hello, Ada!`。核对 `result.outcome.entryId` 是否为 `greet`。指定 `--entry check` 后，`result.outcome.value` 应为 `{"operation":"check","nickname":"Ada"}`。这里两个入口复用同一个 Schema，也可各自定义。另见[具名入口](/zh/docs/reference/loom-yaml#entries)和[测试项目专用 Loom](/zh/docs/cli/dev/run#project)。
