# agent() 与 AgentInput {#agent}

`agent(options)` 返回带有 `kind: "agent"` 的 `AgentDefinition<Result>`，描述指令、可用工具和预期回复。每次调用的材料由[公开入口](/zh/docs/reference/entry)或 Workflow 步骤提供。

## 定义字段 {#options}

| 字段 | 类型与行为 |
| --- | --- |
| `instructions` | 必填，非空文字或 `(context: AgentContext) => string \| Promise<string>` |
| `modelPurpose?` | 默认 `default`，也可以选 `reasoning` 或 `coding` |
| `modelOptions?` | `{ reasoningEffort: "low" \| "medium" \| "high" }`，见[模型选择](/zh/docs/reference/models) |
| `skills?` | 相对于包根目录的 [Skill 目录路径](/zh/docs/reference/skills)只读数组 |
| `tools?` | [Code 工具](/zh/docs/reference/tools)只读数组 |
| `ask?` | 在 `0.7` 中设为 `true` 可启用 [Agent 提问](/zh/docs/loom-authoring/references/components#agent-questions)。该 Agent 的工具会保留名称 `askUser` |
| `resultSchema?` | [结构化结果](/zh/docs/reference/structured-output)的 Zod Schema，省略时返回字符串 |
| `thinking?` | 已弃用的用途选择方式，不能与 `modelPurpose` 同时使用 |

定义中不接受 `model` 字段。建议让构造函数推断工具和结果类型。如果要额外校验类型，可以用 `agent({...}) satisfies AgentDefinition<MyResult>` 保留具体的工具类型。

## 调用输入 {#input}

```ts
type AgentInput = string | { prompt: string; instructions?: string };
```

字符串等价于 `{ prompt }`。`prompt` 必须包含非空白文字。多余字段会被拒绝，包括 `modelOptions`。对于业务对象，可以用 `fromEntryInput` 或 `input.transform` 选择字段。模型需要知道数据结构时，再显式把材料转换为字符串。

调用输入中的 `instructions` 只覆盖本次调用的定义指令，并跳过定义中的指令回调。避免把不受信任的用户输入直接传入该字段。

## 动态指令 {#instructions}

```ts
import { agent } from "@intloom/loom-sdk";

export default agent({
  instructions: ({ startedAt }) =>
    `Summarize the meeting. The task began at ${startedAt}. ` +
    "Use only the source to establish the meeting date.",
});
```

Kernel 在创建 Agent EXE 前等待回调返回。回调能取得最终 `prompt` 和[执行信息](/zh/docs/reference/context#agent)，调用时不绑定 `this`。确定指令后再追加 Skill 和结果格式要求。多轮模型调用和工具调用都属于这一次 EXE。带自定义输入的复核 Agent 见[开发指南](/zh/docs/develop/agent)。
