# 让使用者参与任务 {#interaction}

根据谁需要回答、可能要等多久，选择提问的位置。

- 如果两个步骤之间必须得到用户决定，请用 [Workflow 提问步骤](/zh/skills/loom-develop/references/workflow#workflow-questions)。`ask` 步骤可以跨服务重启等待，等待期间无需保留进程。
- 如果正在运行的 Code 函数需要用户决定，调用 `context.user.ask`。在可重试的步骤中，只有同一问题仍对应同一决定时才提供稳定的 `key`。例如复核文档时，键中应包含文档的修订号。
- 如果要让模型按需提问，请在 [Agent](/zh/docs/reference/agent) 中设置 `ask: true`。模型可以调用 `askUser`，也可以直接继续。

## 先想清楚回答会改变什么 {#decision}

假设你想在保存纪要前，请使用者确认是否保留「建议周五交稿」这句话。下面的独立入口演示怎样提问。已发布的 Meeting Notes 采用自动复核，不会提出这个问题。

```ts
import { code } from "@intloom/loom-sdk";

export default code({
  async fn(_, context) {
    const answer = await context.user.ask({
      mode: "confirm",
      question: "Keep Friday as a proposed delivery date?",
      context: "Chen will confirm the schedule with the client by Wednesday.",
      allowDefer: true,
    });
    return answer.value ? "Friday is tentative." : "Delivery date unspecified.";
  },
});
```

「否」也是有效回答。这里的两个分支分别保留建议日期和省略日期，都没有把周五写成承诺。若还允许跳过，需要先处理 `answer.status === "skipped"`，再读取 `value`。

## 在两个终端中验证 {#test}

先用 `intloom run ./dist --input '{}'` 在终端直接回答。要测试跨终端作答，另起一次运行并加上 `--json`。预期退出码为 `3`，题目在 `result.questions` 中。也可以用返回的 `runId` 查询。

```sh
intloom run ./dist --input '{}' --json
intloom state RUN_ID --questions --json
```

问题出现后，复制它的 `questionId`。另开一个终端，使用同一个数据目录，试着先暂缓，再回答：

```sh
intloom answer QUESTION_ID --defer
intloom answer QUESTION_ID --yes
intloom result RUN_ID --value
```

暂缓后函数仍在等待，问题编号不变。回答被接受后，任务会继续执行。等任务结束，再查结果，应当看到 `Friday is tentative.`。如果结果还没就绪，稍后用原来的 Run ID 再查一次。

## 哪些情况不用提问？ {#alternatives}

每次都需要的材料放在入口。已有根据的内容由程序或 Agent 处理。任务最后给出的建议可以直接写在结果里。只有系统需要等答案才能继续时，才创建问题。

回答和被拒绝的尝试都可能进入历史，请勿索取密钥。题型、返回类型和校验规则见 [user.ask](/zh/docs/reference/ask)，命令用法见 [answer](/zh/docs/cli/commands/answer)。
