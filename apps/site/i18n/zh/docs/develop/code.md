# 用 Code 实现业务规则 {#code}

Code 适合实现可以明确写出、反复验证的规则。函数接收已经准备好的输入和运行上下文，直接返回业务结果。它可以独立运行，也可以在 Workflow 中承担一个步骤。

## 从一条可检验的规则开始 {#rule}

前面设想的审稿 Loom 要核对调查比例。把「同意人数不能超过调查总人数」写在输入校验中，把计算放进普通函数。新建一个 Loom，`main.ts` 可以这样写：

```ts
import { code, entry } from "@intloom/loom-sdk";
import { z } from "@intloom/loom-sdk/zod";

const counts = z.strictObject({
  agreed: z.int().nonnegative(),
  total: z.int().positive(),
}).refine(({ agreed, total }) => agreed <= total, {
  error: "The count cannot exceed the sample size.",
  path: ["agreed"],
});

function percentage(agreed: number, total: number) {
  return (agreed / total) * 100;
}

const calculate = code({
  inputSchema: counts,
  outputSchema: z.number().min(0).max(100),
  fn({ agreed, total }) {
    return percentage(agreed, total);
  },
});

export default entry({ inputSchema: counts, component: calculate });
```

构建后用 `--input '{"agreed":8,"total":10}'` 运行，结果是数字 `80`。再试试总人数为 `0` 或同意人数为 `11` 的情况。比例计算只证明数字关系，无法判断调查对象能否代表全部用户。

## 各层分别检查什么？ {#boundaries}

`entry` 选用 `counts` 作为公开输入。`calculate` 也声明了它，便于以后用作步骤或工具。在这次入口调用中只解析一次。`fn` 无需重新校验人数，也无需把返回值写成 `{ data: 80 }`。

如果要读取资料或保存结果，可以把 `fn` 改成异步函数，用第二个参数提供的 [Context](/zh/docs/develop/context)。纯计算仍放在普通函数里，便于单独测试。

## 什么时候给 Agent 调用？ {#tool}

如果审稿 Agent 需要按原文中的数字自行核算，可以把 `calculate` 定义成一个[工具](/zh/docs/reference/tools)，为它补上唯一名称和清楚的适用说明。如果每次审稿都必须核算，直接安排一个 Code 步骤更合适。

参数、返回值和可选字段详见 [Code 参考](/zh/docs/reference/code)。
