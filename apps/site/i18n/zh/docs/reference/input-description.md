# InputDescription 与表单提示 {#input-description}

`entry({ inputDescription })` 为公开输入提供静态显示信息。`InputDescription<typeof schema>` 按 `z.input` 推断提交时的字段，未提供 Schema 时对应 [LoomInput](/zh/docs/reference/loom-input)。

## 描述对象字段 {#fields}

```ts
import { code, entry, type InputDescription } from "@intloom/loom-sdk";
import { z } from "@intloom/loom-sdk/zod";

const input = z.strictObject({
  notes: z.string().trim().min(1),
  style: z.enum(["brief", "full"]),
});
const hints = {
  fields: {
    notes: { label: "Meeting notes", control: "multiline" },
    style: { enumLabels: { brief: "Highlights", full: "Full minutes" } },
  },
} satisfies InputDescription<typeof input>;

export default entry({
  inputSchema: input,
  inputDescription: hints,
  exec: code({ inputSchema: input, fn: ({ style }) => style }),
});
```

选择 `Highlights` 后，函数收到并返回 `brief`。显示文字不改变字段名、值、默认值或校验方式。

## 节点属性 {#options}

| 属性 | 适用类型和限制 |
| --- | --- |
| `label?`、`description?` | 任意节点上的非空文字。字段说明优先于 Schema 的 `.describe()` |
| `fields?` | 按原始对象键嵌套说明，不接受不存在的字段 |
| `items?` | 数组或单元素元组的元素说明 |
| `control?` | 自由字符串用 `text` 或 `multiline`；路径用 `file` 或 `folder` |
| `placeholder?` | 自由文字或数字的输入提示，不用于路径控件 |
| `enumLabels?` | 已有字符串枚举值或字面量到标签的映射，可以只标注一部分 |

路径控件支持字符串、字符串数组和单元素字符串元组。允许的数量仍取决于 Schema。联合类型中的共享提示必须适用于包含该字段的每个分支。

## 构建和使用 {#projection}

Compiler 会对照可投影的输入结构检查提示，不匹配时可能报告 `INVALID_INPUT_DESCRIPTION`。复杂输入可能只显示 JSON 编辑器。`z.lazy()` 会使公开输入失去静态投影，详见 [Schema](/zh/docs/reference/schema#projection)。

用 `intloom loom info ./dist --inputs` 核对键名，再用工作台查看实际编辑方式。参阅[启动表单](/zh/docs/cli/workspace/setup)。
