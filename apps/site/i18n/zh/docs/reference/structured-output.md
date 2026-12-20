# Agent resultSchema 与结构化输出 {#structured-output}

省略 `resultSchema` 时，Agent 返回最终回复的文字。声明后，最终回复必须包含一个 JSON 值。Kernel 解码回复，用作者的 Zod Schema 校验和转换，调用方得到解析后的值。

## 模型提交的内容和解析结果 {#shape}

```ts
import { agent } from "@intloom/loom-sdk";
import { z } from "@intloom/loom-sdk/zod";

export default agent({
  instructions: "Compare the supplied draft and source. List factual discrepancies.",
  resultSchema: z.strictObject({
    issues: z.array(z.string().trim().min(1))
      .describe("One item per discrepancy. Use [] when the draft is faithful."),
  }).transform(({ issues }) => ({ issues, passed: issues.length === 0 })),
});
```

模型返回 `{"issues":[]}`，调用方得到 `{"issues":[],"passed":true}`。如果模型自行加入 `passed`，会违反 `strictObject` 的要求。由问题清单计算结论，可以避免两者互相矛盾。

## 处理顺序 {#order}

1. Kernel 将 Schema 的**输入结构**投影为 Draft 7 JSON Schema，加入指令。服务端无需支持原生结构化输出。默认值和兜底值不写入提示。
2. 适配器选取最终回复，排除之前的工具调用轮次和明确标记为进度的文字。
3. 执行进程解码 JSON，检查原始数据，运行一次原始 Schema。可以使用异步校验和转换。
4. 如果 Step 声明了不同的输出 Schema，还会进一步检查解析值。复用同一个 Schema 对象时不重复解析。最终值要符合 [JSON 约定](/zh/docs/reference/data)。

## 失败条件 {#errors}

结构无法投影、没有最终答复、回复带 Markdown 代码围栏或额外说明、JSON 无效、校验未通过，都可能导致调用失败。系统不会自动修复、改为纯文本或换一个模型重试。`description` 可以指导模型生成内容，必须满足的条件要写进校验规则。

要表达有效的业务否决意见，请返回符合 Schema 的值，再由 [Workflow](/zh/docs/reference/routing) 决定下一步。参阅[使用固定回复测试分支](/zh/docs/develop/testing#branches)。
