# Agent {#agent}

Agent 声明指令、可选工具、技能和 `resultSchema`。省略结果 Schema 时返回文本。通过 `modelPurpose` 选择 `default`（默认）、`reasoning` 或 `coding`，具体模型由用户配置。

声明 `resultSchema` 后，JSON 无法解析或普通结果校验不通过时，默认额外修正一次。`resultRetries` 设为 `0` 或 `false` 可禁用，也可设为 `1` 到 `5`。修正请求在同一次组件执行中使用上一份回复和校验问题，禁用工具和提问。业务不通过、Schema 回调抛错和额外的 Step 校验失败都不会触发修正。

调用 Agent 时可以传入提示词字符串或 `{ prompt, instructions? }`。字符串等价于 `{ prompt }`。调用时提供的指令仅覆盖这一次调用，并跳过定义中的回调。否则由定义提供文本或同步、异步的 `instructions(context)` 函数。函数会收到最终的 `context.prompt` 和执行信息。无论作为入口还是 Step，Kernel 都按普通函数调用它，不会将 Agent 绑定为 `this`。请用闭包捕获该定义特有的规则，并将任务材料与可信的行为指令和工具配置分开。

对于 Agent 入口，[入口适配器](/zh/skills/loom-develop/references/package#public-input) `mapInput` 将已解析的 Loom 公开输入转换为上述调用格式。自定义输入本身可以是字符串或调用对象，否则需要适配器。既没有自定义 schema 也没有适配器时，根 Agent 使用 `LoomInput.prompt`。准备好的提示词不能为空白。默认 `LoomInput` 中不能包含文件或文件夹，也不接受附带的 `inputResources`。Kernel 不会擅自将任意数据转换为字符串或将附件发送给模型。

无论 Agent 用作入口还是 Workflow 的 Step，一次 Agent 调用对应一次组件执行。多轮模型交互和工具调用都属于这次 Agent 执行，不会生成独立的 Workflow Step 或子组件执行。

`Agent.resultSchema` 的输入结构必须能用 JSON Schema 表达。Kernel 会将它写入模型指令。每次最终回复必须是单个 JSON 值，不能带 Markdown 代码围栏或其他说明文字。受管进程解码后，对每份候选值应用一次原始 Zod schema。细化校验和转换可以是异步的。前面的工具调用轮次和进度文本不属于最终回复。Step 可以用另一个输出 schema 进一步约束已校验的值。复用同一个 schema 时不会重复解析。

可以用 schema 描述告诉模型何时包含可选字段或选择哪个结果分支。描述只指导生成，不会添加校验规则。所有被接受的结果都必须满足的要求，应写入 schema 本身。

Agent 入口和 Step 都需要非空白提示词。如果业务对象包含额外字段，请用 `mapInput` 或 `input.transform` 只选取 `prompt` 和可选的 `instructions`。模型提示省略默认值和兜底值，原 schema 在解析回复时应用这些规则。

提供工具时，让 `agent()` 同时推导工具和结果。可用 `agent({...}) satisfies AgentDefinition<MyResult>` 检查结果契约。跨模块复用时，直接导出推导出的组件或使用 `typeof`。过宽的注解可能丢失 schema 或首步的输入类型。

## 推理强度 {#reasoning-effort}

任何模型用途的 Agent 都可以通过 `modelOptions.reasoningEffort` 建议 `low`、`medium` 或 `high`。没有偏好时省略 `modelOptions`。同一个 Agent 用于多个 Step 时，可在某个 Step 单独指定建议。下面两次复核使用同一个模型。

```ts
import { agent, workflow } from "@intloom/loom-sdk";
import { z } from "@intloom/loom-sdk/zod";

const reviewer = agent({
  instructions: "Compare each claim with the source and identify omissions.",
  modelPurpose: "reasoning",
  modelOptions: { reasoningEffort: "medium" },
});

export default workflow({ inputSchema: z.string(), outputSchema: z.string() })
  .step("review", reviewer)
  .step("recheck", reviewer, {
    modelOptions: { reasoningEffort: "high" },
    input: {
      transform: (previousReview, step) =>
        JSON.stringify({ source: step.input, previousReview }),
    },
  })
  .build();
```

Code、Code 步骤和 Agent 输入对象均不接受 `modelOptions`。由用户选择服务连接、账号和模型。

用户可以在设置中覆盖建议，也可以只调整本次 Run 或某个 Step。自动模式下，Kernel 优先采用 Step 建议，省略时采用 Agent 建议。若模型不支持该档位或支持情况未知，Kernel 会省略强度参数并提示原因。必要的检查应写在 Workflow 和结果 schema 中，让它们在每种强度下都生效。

## Agent 提问 {#agent-questions}

声明格式为 `0.8` 时，用 `ask: true` 允许模型调用 `askUser`。该 Agent 会保留这个工具名。请选择支持工具的模型，并说明在什么条件下提问：

```ts
import { agent } from "@intloom/loom-sdk";

export const reviewer = agent({
  instructions: "Check the brief. Ask the user if the intended audience is unclear.",
  ask: true,
});
```

模型可请求文字、确认、单选或多选。该工具和 Code 使用相同的问题与答案记录。重试 Agent 步骤时，服务会将该步骤之前已确认的问答作为用户数据提供给模型。新的调用仍可能再次提问。若必须取得用户决定，请使用 [Workflow 提问步骤](/zh/skills/loom-develop/references/workflow#workflow-questions)。

## Skill 和工具 {#skills-and-tools}

`skills` 显式列出相对于 Loom 的目录。这些目录须符合 [Agent Skills 格式](https://agentskills.io/specification)，目录名与技能名一致，`SKILL.md` 中包含 YAML 元数据和任务指令。Compiler 打包选定的目录，包括其中的 `references/` 或 `assets/`。Kernel 只提供选定的 `SKILL.md` 正文，不会把每个资源文件都传给模型。已声明的 Code 工具可以按需读取随包附带的参考资料。Skill 指令和 `allowed-tools` 不授予额外能力，随包附带的脚本也不会自动执行。

将 `tools` 声明为同一 Loom 中的 Code 对象列表，例如 `tools: [readGuidance]`。每个工具都需要非空白的 `description` 和在该 Agent 内唯一的显式 `name`。系统不会推断工具名，也不支持名称到 Code 的映射或内置字符串引用。只要 schema 匹配，同一定义也可以用作 Workflow 的 Code Step。每个工具都会收到本次 Run 的 `CodeContext`。

对于带参数的工具，请声明可以转换为对象类型 JSON Schema 的 `inputSchema`。省略时，Compiler 会提供只接受 `{}` 的 schema，工具以 `fn({}, context)` 的形式执行，不能悄悄丢弃参数。受管执行层负责应用实际的 Code 输入 schema 和可选的输出 schema。适配器只收到转换后的 JSON Schema 和普通 JSON 结果。工具没有返回结果时，可以告知模型执行已完成，无需虚构业务值。

Kernel 按顺序执行工具。从 Kernel 0.8.4 起，工具调用次数和模型轮次没有固定上限。请在指令中说明何时已有足够信息作答，以及查不到新信息时应该怎么做。确保重复写入也安全。工具执行失败或取消会中止本次 Agent 调用。
