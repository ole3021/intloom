# 设计返回结果和交付文件 {#outcomes}

给使用者一眼就能读懂的结论，再提供需要带走的文件和程序可以继续使用的数据。三者可以同时出现，也可以只返回其中一项。

## 选择适合的返回形式 {#value}

简单问候直接返回字符串即可。计算百分比的 Code 可以返回数字。Meeting Notes 既要让人快速浏览要点，又要说明完整纪要在哪里，适合使用 SDK 的 `outcome()`。

下面的入口把已确认的文字保存成一份 Markdown 文件。它只演示交付，不做内容复核。在 `loom.yaml` 里声明 `permissions: [storage.create]`：

```ts
import { code, entry, outcome } from "@intloom/loom-sdk";
import { z } from "@intloom/loom-sdk/zod";

const input = z.strictObject({ minutes: z.string().trim().min(1) });

export default entry({
  inputSchema: input,
  component: code({
    inputSchema: input,
    async fn({ minutes }, context) {
      const path = "minutes.md";
      await context.fs.write({ path, content: `${minutes}\n`, deliver: true });
      return outcome({
        summary: "The minutes are ready.",
        items: [{ label: "Minutes", text: "Markdown", path }],
        data: { saved: true },
      });
    },
  }),
});
```

先等待 `write` 成功再返回「已保存」。`items` 给人阅读，`data` 可以供程序读取。`path` 帮助定位，Kernel 在成功写入后按请求登记交付。

## 处理同名文件 {#conflict}

默认不会覆盖已有的 `minutes.md`。在同一个工作目录运行两次，第二次会遇到 `EEXIST`。上面的最小版本让任务失败，防止覆盖。Meeting Notes 则尝试带序号的新文件名，遇到其他写入错误会继续抛出。

## 核对最终交付 {#verify}

```sh
intloom result RUN_ID --value --json
intloom result RUN_ID --files --json
intloom result RUN_ID --locate ABS_PATH --json
```

分别核对业务结论、写入回执和当前位置。文件已经改名时，前两项仍可能保留原路径。Workflow 可以在最后实际执行的步骤返回成果；中间步骤保持业务数据即可。

详见 [Outcome 参考](/zh/docs/reference/outcome)和[文件交付规则](/zh/docs/reference/files)。
