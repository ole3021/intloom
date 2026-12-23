# JSON 数据与类型约束 {#data}

跨执行边界传递的业务数据必须可以直接表示为 JSON。SDK 导出 `JsonValue`，其中的数组和对象按只读数据使用：

```ts
type JsonValue =
  | null
  | boolean
  | number
  | string
  | readonly JsonValue[]
  | { readonly [key: string]: JsonValue };
```

## 可以传递什么？ {#values}

| 值 | 处理规则 |
| --- | --- |
| `false`、`0`、`""`、`null` | 都是有效的 JSON 值，是否满足业务要求由 Schema 决定 |
| `number` | 只接受有限数，排除 `NaN` 和正负无穷 |
| 普通对象和数组 | 递归检查所有数据。对象可以使用普通原型或空原型；不能有循环引用或数组空位 |
| 可选字段 | 缺失时省略键。不要用 `{ value: undefined }` 表示缺省 |
| `Date`、`Map`、类实例、函数、`bigint` | 在业务函数内先显式转换成约定的字符串、数组或普通对象 |

例如，`new Date()` 可以在函数内使用。要把时间写进结果，先调用 `toISOString()`。原始返回值在输出 Schema 之前就需要满足数据传递要求，不能依靠后续转换修复无法传递的对象。

## 没有结果与返回空值 {#absence}

独立 Code 和 Agent 工具可返回 `void`。入口没有业务结果时可以省略 `value`。Workflow 的每个数据节点都必须返回 JSON。没有业务内容的 Workflow 用 `outputSchema: z.null()` 和 `return null`，最终结果中保留 `value: null`。Agent 的结构化结果也必须是 JSON 值。

读取对象时可以用 `Object.hasOwn(result, "value")` 区分字段缺失和假值。`context.storage.get` 在键不存在时返回 `undefined`，存入的 `null` 仍然是 `null`。

## 类型不能替代运行时校验 {#runtime}

TypeScript 的 `number` 也包括无穷值，外部 API 还可能返回与声明不符的内容。先在收到数据时校验，再传给其他步骤。参阅 [Schema](/zh/docs/reference/schema)、[Step 结果](/zh/docs/reference/routing)和[存储](/zh/docs/reference/storage)。
