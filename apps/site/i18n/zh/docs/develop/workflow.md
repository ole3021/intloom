# 用 Workflow 安排步骤和分支 {#workflow}

Workflow 适合把「复核通过后才能保存」这样的要求写成执行顺序。先确定有哪些结束方式，再给每一步取名，写清下一步需要什么数据。

## 先实现一条不能绕过的规则 {#review}

下面的简化版接收原文和已有初稿。复核发现问题就返回意见，否则保存原稿。它只有两步，没有正式版 Meeting Notes 的自动修订。可以把这段代码作为独立项目的 `main.ts`，在 `loom.yaml` 中声明 `permissions: [storage.create]`，并配置 `reasoning` 模型。

```ts
import { agent, code, workflow } from "@intloom/loom-sdk";
import { z } from "@intloom/loom-sdk/zod";

const text = z.string().trim().min(1);
const input = z.strictObject({ source: text, draft: text });
const reviewer = agent({
  modelPurpose: "reasoning",
  instructions: `Compare the draft against the source as evidence.
List any unsupported claims or omissions. Use an empty list to approve.`,
  resultSchema: z.strictObject({ issues: z.array(text) }),
});

export default workflow(input)
  .step("review", {
    exec: reviewer,
    input: { transform: (_, step) => JSON.stringify(step.input) },
    output: {
      transform: ({ issues }) =>
        issues.length
          ? { error: { issues }, next: "[END_WORKFLOW]" }
          : { data: "approved" },
    },
  })
  .step("save", {
    input: { transform: (_, step) => step.input.draft },
    exec: code({
      async fn(draft: string, context) {
        await context.fs.write({ path: "minutes.md", content: draft, deliver: true });
        return "Saved minutes.md";
      },
    }),
  })
  .build();
```

这里 `step.input` 保留校验过的公开输入。复核 Agent 只需返回问题，无需重新生成全文。`save` 从原始输入取回初稿，避免把复核意见当成要保存的内容。

## 读懂每一步之间传的值 {#data}

第一步接收入口准备好的值。后续步骤通常接收上一个实际执行步骤的完整结果，例如 `{ data: "approved" }`。需要换成字符串或另一种结构时，用 `input.transform` 明确转换。

`output.transform` 决定提交什么结果，以及接下来走哪条路。上面有问题时用 `error` 携带复核意见，`[END_WORKFLOW]` 正常结束整个流程。省略 `next` 时按声明顺序继续。

## 加入一次修订 {#revision}

正式版在 `review` 后面依次声明 `revise`、`recheck` 和 `save`。第一次通过时，`review` 返回 `next: "deliver"`，通过该步骤的 `next: { deliver: "save" }` 跳过修订。如果复核未通过，就按顺序修订再复核。

保存时选择 `step.steps.revise ?? step.steps.draft`，取得实际要交付的稿件。两次复核都未通过时不会进入 `save`。每条路径都向前走，修订次数也就有了明确上限。

详见 [Workflow 定义](/zh/docs/reference/workflow)、[Step 数据流](/zh/docs/reference/step)和[路由规则](/zh/docs/reference/routing)。
