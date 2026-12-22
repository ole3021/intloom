# 用 Workflow 安排步骤和分支 {#workflow}

Workflow 可以保证「复核通过后才能保存」。先写下每种情况下调用方应拿到什么。

## 先实现一条不能绕过的规则 {#review}

这个两步示例接收原文和初稿，复核后返回问题列表或保存通过的初稿。可以把代码放在新建 Loom 的 `main.ts` 中，在 `loom.yaml` 中声明 `permissions: [storage.create]`，并配置 `reasoning` 模型。

```ts
import { agent, code, workflow } from "@intloom/loom-sdk";
import { z } from "@intloom/loom-sdk/zod";

const text = z.string().regex(/\S/u);
const rejected = z.strictObject({
  kind: z.literal("rejected"),
  issues: z.array(text).min(1),
});
const saved = z.strictObject({ kind: z.literal("saved"), path: text });
const reviewer = agent({
  modelPurpose: "reasoning",
  instructions: `Compare the draft against the source as evidence.
List unsupported claims or omissions. Use an empty list to approve.`,
  resultSchema: z.strictObject({ issues: z.array(text) }),
});
const save = code({
  async fn(draft: string, context) {
    const path = "minutes.md";
    await context.fs.write({ path, content: draft, deliver: true });
    return { kind: "saved", path } as const;
  },
});

export default workflow({
  inputSchema: z.strictObject({ source: text, draft: text }),
  outputSchema: z.discriminatedUnion("kind", [saved, rejected]),
})
  .step("review", reviewer, {
    input: material => JSON.stringify(material),
    output: ({ issues }, { input }) => issues.length
      ? { kind: "rejected", issues } as const
      : { kind: "approved", draft: input.draft } as const,
    route: { by: "kind", cases: { approved: "save", rejected: "[END_WORKFLOW]" } },
  })
  .step("save", save, { input: decision => decision.draft })
  .build();
```

复核 Agent 只需返回问题。输出转换从 `input` 取回原始初稿。只有 `approved` 分支能到达 `save`，因此可以直接读取 `decision.draft`。未通过时直接向调用方返回问题。两个出口都符合声明的输出契约。

## 读懂每一步之间传的值 {#data}

首步收到解析后的输入，后续步骤收到上一个实际执行节点的业务值。在组件边界用 `input` 和 `output` 做转换。需要独立的历史和续跑位置时，使用 `.map(name, transform)`。

运行 Loom 前先用 `intloom loom inspect` 检查流程结构。分别测试忠实的初稿、含无依据断言的初稿，以及目标目录中已有 `minutes.md` 的情况。前两种情况都可能正常结束。写入失败属于技术故障，重试前先核对文件回执。

## 加入一次修订 {#revision}

Meeting Notes 按第一次复核的 `passed` 分支：`true` 进入 `save`，`false` 进入 `revise`。之后 `recheck` 决定将修订稿发给 `save`，还是把剩余问题交给 `explain`。

在 `save` 中，`step.steps.revise ?? step.steps.draft` 选出通过复核的稿件。两次复核使用同一个 Agent，步骤名不同。两次调用可以有各自的强度建议和执行记录。

详见 [Workflow 定义](/zh/docs/reference/workflow)、[Step 数据流](/zh/docs/reference/step)和[路由规则](/zh/docs/reference/routing)。
