# Code、Agent 和 Workflow {#code-agent-and-workflow}

有关目前可用的 Code、Agent 和Workflow 执行方式，以及尚待实现的功能，请参阅[实现状态](/zh/docs/loom-authoring/references/status)。

## Code {#code}

使用 `code({ fn, ... })` 声明 Code。构造函数会添加 `kind: "code"` 并保留传入的函数，此时不会调用它。

| 字段 | 是否必填 | 含义 |
| --- | --- | --- |
| `fn` | 是 | 接收输入和 `CodeContext` 的业务函数 |
| `name` | 仅用作 Agent 工具时必填 | 显式指定给模型使用的工具名，独立于 Workflow 的 Step 名和模块导出名 |
| `description` | 除 Agent 工具外均可选 | 说明 Code 的用途。Agent 将此 Code 引用为工具时，Compiler 要求提供描述 |
| `inputSchema` | 否 | Step 或 Code 工具默认使用的 Zod 输入契约 |
| `outputSchema` | 否 | 业务结果的 Zod 契约 |

```ts
type CodeFn<Input, Output> = (
  input: Input,
  context: CodeContext,
) => Output | Promise<Output>;
```

无论函数是同步还是异步，执行层都会等待它完成。`fn` 直接返回业务值。独立 Code 和 Agent 工具可返回 `void`。作为 Workflow 步骤时必须返回 JSON 值，无业务内容时显式返回 `null`。

内联定义 `fn` 时，TypeScript 会推断上下文类型。将它提取为独立函数时，请用 `CodeContext` 标注上下文参数。普通辅助函数仍在同一个 EXE 内按常规方式调用。

### 返回供人阅读和程序处理的结果 {#returning-a-result-for-people-and-programs}

如果公开结果需要提供易读的摘要、顺序明确的明细或文件位置，请使用 `@intloom/loom-sdk` 中的 `outcome()`，只传入业务内容。公开结果也可以是纯文本、其他 JSON 值或 `void`。

```ts
import { code, outcome } from "@intloom/loom-sdk";

export default code({
  async fn(_, context) {
    const path = "receipt.txt";
    await context.fs.write({ path, content: "Order Q-1042\n", deliver: true });
    return outcome({
      summary: "Receipt Q-1042 is ready.",
      items: [{ label: "Receipt", text: "Plain text", path }],
      data: { orderId: "Q-1042" },
    });
  },
});
```

`summary` 以及每一项的 `label` 和 `text` 都必须是非空白的纯文本。`items` 和 `data` 为可选字段。`data` 可以是任意 JSON 值，包括 `null`、`false` 或 `0`。可选的 `path` 指向执行主机上的文件或目录，提供时不能为空白。相对路径以本次 Run 的 `workDir` 为起点。该字段仅描述位置，Kernel 会单独记录已确认的写入。读取结果时，该路径可能已不存在。

Workflow 可以直接返回 `outcome(...)`。用 `outputSchema: outcomeSchema()` 声明摘要和可选明细，需要带类型的 `data` 时用 `outcomeSchema(dataSchema)`。对于返回结构化结果的 Agent，可用 `resultSchema: itinerarySchema.transform(plan => outcome({ summary: plan.summary, data: plan }))`。模型看到的是业务 Schema 的输入结构。格式标记由辅助函数添加。

### 上下文 {#context}

Kernel 提供执行标识、绑定目录、取消机制、文件与进程操作、业务提问以及基于 SQLite 的存储。SDK 负责定义相应的 Context 类型。

目前已确认的只读信息分组如下。

```ts
interface KernelInfo {
  readonly version: string;
}

interface LoomInfo {
  readonly name: string;
  readonly version: string;
  readonly loomProtocol: string;
}

// On CodeContext:
// readonly kernel: KernelInfo;
// readonly loom: LoomInfo;
```

`context.kernel` 仅提供信息，不包含 Kernel 实例、数据库或调度 API。`context.loom` 描述实际运行的包。两者都不包含 npm 身份验证信息、运行时的 token 总量或总耗时。

[`context.runtime`](/zh/docs/loom-authoring/references/runtime#execution-runtime-information) 描述 Kernel 的运行环境。Code 进程的实际运行环境单独记录在 EXE 诊断元数据中。这些信息只供读取，不能用于修改系统。Kernel 的[内部 EXE 结果封装](/zh/docs/loom-authoring/references/runtime#internal-exe-result-envelope) 将元数据与作者返回的业务值分开，作者无需构造或处理这层封装。字段及隐私规则以运行时参考文档为准。

新版上下文不再提供 `scope`、`exec` 或 `reject`。失败时抛出普通错误，通过 `context.signal` 配合取消，使用 Workflow 或 Agent 工具编排执行。不要通过本地封装重新引入已移除的能力。

RUN 中的 Code 上下文提供只读的 ISO 时间戳 `startedAt`。它表示原始 RUN 的启动时间，与当前 Step 的开始时间无关，续跑时保持不变。如果应用需要按执行环境的日期显示时间，可用 `context.runtime.timeZone` 设置格式化时区。

执行模式为 `"run"`。Code 会获得 `context.runId` 和 `context.exeId`。在 Workflow 中，`context.stepName` 是本地节点名，`context.stepPath` 包含父级调用和循环索引。可用 Run ID、完整路径和业务操作构成幂等键。重试时路径不变，重新执行会获得新的 EXE ID。Agent 工具与所属 Agent 共用一个 EXE。Agent 指令在准备阶段收到路径，此时尚未创建 EXE。

`context.entryId` 标识调用方选中的操作。单入口声明使用 `main`。Workflow 步骤、Agent 指令、工具调用和续跑期间，入口 ID 保持不变。

暂停、等待回答、可恢复失败及等待处理的中断都会保留 `tempDir`。正常完成、取消、无法恢复的失败或显式 `abandon` 后会清理临时目录。需长期保留的文件应写入工作目录。

用 `await context.fs.write({ path, content, overwrite?, deliver? })` 写入 UTF-8 文件。相对路径以 `workDir` 为基准。自动创建父目录，成功时返回 `void`。两个开关均默认 `false`。目标已存在且未指定 `overwrite: true` 时抛出 `LoomError`，且 `details.code === "EEXIST"`。冲突策略由 Loom 决定。设置 `deliver: true` 后，Kernel 记录 `workDir` 下非临时位置的每次成功交付，结果按路径列出最近一次交付。业务说明写入 `outcome()`。

调用 `context.fs`、`context.process.run` 和 `context.user.ask` 时，将顶层可选参数设为 `undefined` 与省略该键含义相同。例如，可以向 `fs.write` 传入 `deliver: settings.deliver`，或向 `process.run` 传入 `timeoutMs: settings.timeoutMs`。遇到未知键、缺少必填参数，或 `args`、`env` 内含有 `undefined` 时，校验会失败。业务值和存储数据仍必须是 JSON。

调用 `context.user.ask` 时，把问题写在 `question` 中，把作答要求和示例写在 `context` 中。用 `mode` 和选项指定作答方式。可选的 `schema` 接受 Zod 或 JSON Schema，用于校验提交的答案。把使用者需要了解的限制直接写进题目。

重试 Code 步骤时，如果可以沿用原答案，提供稳定的 `key`，例如 `"approve-draft:42"`。键中应包含文档修订号等会影响决定的业务条件。Kernel 匹配任务、步骤、键和问题详情，再重新校验当初提交的值。只有校验结果相同才能复用。省略键或决定条件改变时会重新提问。键无法保证写文件或外部请求只发生一次。

`context.storage` 按键存储 JSON 值。`get`、`set`、`delete` 和 `list` 方法默认作用于当前 Run。传入 `{ scope: "loom" }` 即可在不同 Run 和入口之间共享值。项目 Loom 通过真实项目根目录和包名标识此 Store。使用前校验读出的数据，尤其是在切换版本之后。键不存在时返回 `undefined`，不会转去另一个作用域查找。已存入的 `null` 仍返回 `null`。

```ts
await context.storage.set("draft", draft);
await context.storage.set("format", "bullets", { scope: "loom" });
const format = await context.storage.get("format", { scope: "loom" });
```

`storage.set` 接受由接口描述的 JSON 数据，包括嵌套记录和目录列表。缺失字段可以省略，也可以显式传入 `null`。日期需先转成字符串。将方法传给辅助函数时，可从 `@intloom/loom-sdk` 导入 `StorageSet`。

`user.ask` 的 schema 输入须能接受该题型的一种可能回答，输出仍须符合题型。文本题可限定字面量，也可以先自动转换再返回文本。明确的输入类型冲突会在展示问题前报错。回答时校验失败，可用同一个问题编号更正。

可以导出返回 `context.user.ask` 的辅助函数，调用方仍能检查题型并推导答案类型。单独定义问题时，使用 `as const satisfies AskRequest` 保留题型和选项的字面量。调用 `ask` 时会检查 schema 与这些值是否匹配。

## Schema {#schemas}

作者通过 Zod 声明 schema。调用 Code 时，**Kernel** 在调用 Exec 前选择实际生效的输入 schema，并通过 `parseAsync` 解析输入。Exec 返回后，Kernel 会先调用实际生效的输出 schema，再进入后续工作流或输出处理。Exec 只负责执行准备好的 Code 并返回结果或失败信息，不选择或运行作者定义的业务 schema。

Code 运行时将 Kernel 调用封装层和轻量的 Exec 放在同一个受管执行环境中。封装层负责 schema 策略，Executor 不参与，也不会为每个 schema 单独启动进程。Kernel 主进程负责数据、能力、RUN 和 EXE 的执行事实以及取消操作。

该机制支持同步和异步的细化校验及转换。作者无需在 `fn` 中再次解析相同输入，也无需自行捕获框架的校验失败。

- 输入 schema 生成传给业务代码的值，类型为 `z.output<InputSchema>`。
- 函数的原始返回值必须符合 `z.input<OutputSchema>`。
- 输出解析后，适配器收到 `z.output<OutputSchema>`。
- Step 显式声明的输入或输出 schema 会替换相应的 Code 默认值。在该边界上，选定的 schema 只执行一次解析。
- Step 输入 schema 生成的值必须能被调用目标接受。假如 Code 接收字符串，`z.number().transform(String)` 符合要求，`z.number()` 则不符合。在 schema 之前执行的 `input.transform` 要提供这个 schema 的**输入**，本例中为数字。
- 公开入口使用 Loom 的公开 schema 解析输入，不会用 Code 默认的输入 schema 再解析一次。
- schema 回调即使是异步的，也不会因此获得 Kernel 能力。数据仍须满足执行进程边界的要求。

Exec 的输入和原始结果本身就必须满足纯 JSON 传输契约。只有独立 Code 和 Agent 工具可返回 `void`。Kernel 的输出解析无法补救不可传输的原始结果。返回前请将原生 JavaScript 对象显式转换为约定的业务表示。

违反约束和回调抛出异常不一定属于同一类错误。Agent 的结果 schema 遵循下文所述的边界，不会再次套用 Code 的 schema。

### 作者自定义的校验消息 {#author-defined-validation-messages}

业务校验消息由 Loom 作者负责。Zod 4 允许在 schema 或单项检查上设置 `error` 字符串或函数，包括 `min`、`max` 和 `regex` 等检查。Kernel 保留每个问题的 `code`、`path` 和 `message`，不会为昵称等具体字段生成专用文案，也不会用翻译后的业务规则替换作者的消息。

```ts
const nickname = z
  .string({ error: "Provide a nickname." })
  .trim()
  .min(1, { error: "A nickname cannot be blank." })
  .max(50, { error: "A nickname can contain at most 50 characters." });
```

其他业务格式检查也可以使用同一选项。`describe()` 用于提供输入元数据，不能用来设置错误消息。检查或 schema 上的消息优先于单次解析和全局错误映射。使用全局 `z.config()` 设置本地化会影响进程中的其他 schema，因此 Loom 应优先提供自己的消息或翻译回调，避免更改共享的全局错误策略。

Kernel 仍负责传输和定义错误的分类，以及运行时错误信息的投射。这些通用的边界信息与作者编写的业务约束消息各有用途。不要在自定义消息中回显敏感输入值，框架无法清除作者写入消息中的任意秘密信息。

Zod 回调不会自动获得 CodeContext。解析公开输入时尚未创建 Code 上下文，因此输入 schema 的错误回调不会隐式收到 `context.runtime`。如果将来要为校验提供按 RUN 指定的语言信息契约，需要单独确认。即使如此，业务文案和 Code 工具也不应进入 Kernel 的校验策略。

### 共享错误 {#shared-errors}

Kernel 定义 `LoomError extends Error` 及其可序列化数据契约。作者无需导入 Kernel 的错误类。Compiler 和 SDK 的语义读取器使用定义诊断信息。

| 字段 | 契约 |
| --- | --- |
| `type` | 供程序读取的稳定错误类别，无需重复设置 `code` 字段或匹配消息内容 |
| `message` | 对发生情况的简明说明 |
| `cause` | 通过原生 `Error.cause` 在内存中保留原始 Error 或抛出的值 |
| `details?` | Kernel 选取的只读上下文，兼容 JSON，可包含阶段、目标或校验问题。这里不存放运行中的上下文、schema 或资源 |
| `info?` | 可选的用户纠错或修复建议，初版为纯文本，不会自动执行 |

作者可以抛出普通错误。Kernel 在相应的边界将其规范化。修复建议不会触发自动重试。

内存中的 `cause` 与 IPC 或数据库中的记录是不同的对象。传输时应使用经过校验的 JSON 表示，保留共享错误契约和必要的原因信息。不要直接使用 `JSON.stringify(error)`，也不要假定跨进程的 `instanceof` 判断有效。用户界面主要显示 `message/info`，不自动向用户展示技术细节、原因和调用栈，也不自动将这些信息全部写入日志。切勿附加令牌、环境变量或完整的执行上下文。框架无法保证移除作者嵌入错误消息中的任意秘密信息。

## Agent {#agent}

Agent 声明指令、可选工具、技能和 `resultSchema`。省略结果 Schema 时返回文本。通过 `modelPurpose` 选择 `default`（默认）、`reasoning` 或 `coding`，具体模型由用户配置。

声明 `resultSchema` 后，JSON 无法解析或普通结果校验不通过时，默认额外修正一次。`resultRetries` 设为 `0` 或 `false` 可禁用，也可设为 `1` 到 `5`。修正请求在同一个 EXE 内使用上一份回复和校验问题，禁用工具和提问。业务不通过、Schema 回调抛错和额外的 Step 校验失败都不会触发修正。

调用 Agent 时可以传入提示词字符串或 `{ prompt, instructions? }`。字符串等价于 `{ prompt }`。调用时提供的指令仅覆盖这一次调用，并跳过定义中的回调。否则由定义提供文本或同步、异步的 `instructions(context)` 函数。函数会收到最终的 `context.prompt` 和执行信息。无论作为入口还是 Step，Kernel 都按普通函数调用它，不会将 Agent 绑定为 `this`。请用闭包捕获该定义特有的规则，并将任务材料与可信的行为指令和工具配置分开。

对于 Agent 入口，[入口适配器](/zh/docs/loom-authoring/references/package#public-input) `fromEntryInput` 将已解析的 Loom 公开输入转换为上述调用格式。自定义输入本身可以是字符串或调用对象，否则需要适配器。既没有自定义 schema 也没有适配器时，根 Agent 使用 `LoomInput.prompt`。准备好的提示词不能为空白。默认 `LoomInput` 中不能包含文件或文件夹，也不接受附带的 `inputResources`。Kernel 不会擅自将任意数据转换为字符串或将附件发送给模型。

无论 Agent 用作入口还是Workflow 的 Step，一次 Agent 调用对应一个 EXE。多轮模型交互和工具调用都属于这次 Agent 执行，不会生成独立的 Workflow Step 或子 EXE。

`Agent.resultSchema` 的输入结构必须能用 JSON Schema 表达。Kernel 会将它写入模型指令。每次最终回复必须是单个 JSON 值，不能带 Markdown 代码围栏或其他说明文字。受管进程解码后，对每份候选值应用一次原始 Zod schema。细化校验和转换可以是异步的。前面的工具调用轮次和进度文本不属于最终回复。Step 可以用另一个输出 schema 进一步约束已校验的值。复用同一个 schema 时不会重复解析。

可以用 schema 描述告诉模型何时包含可选字段或选择哪个结果分支。描述只指导生成，不会添加校验规则。所有被接受的结果都必须满足的要求，应写入 schema 本身。

Agent 入口和 Step 都需要非空白提示词。如果业务对象包含额外字段，请用 `fromEntryInput` 或 `input.transform` 只选取 `prompt` 和可选的 `instructions`。模型提示省略默认值和兜底值，原 schema 在解析回复时应用这些规则。

提供工具时，让 `agent()` 同时推导工具和结果。可用 `agent({...}) satisfies AgentDefinition<MyResult>` 检查结果契约。跨模块复用时，直接导出推导出的组件或使用 `typeof`。过宽的注解可能丢失 schema 或首步的输入类型。

### 推理强度 {#reasoning-effort}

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

### Agent 提问 {#agent-questions}

声明格式为 `0.8` 时，用 `ask: true` 允许模型调用 `askUser`。该 Agent 会保留这个工具名。请选择支持工具的模型，并说明在什么条件下提问：

```ts
import { agent } from "@intloom/loom-sdk";

export const reviewer = agent({
  instructions: "Check the brief. Ask the user if the intended audience is unclear.",
  ask: true,
});
```

模型可请求文字、确认、单选或多选。该工具和 Code 使用相同的问题与答案记录。重试 Agent 步骤时，服务会将该步骤之前已确认的问答作为用户数据提供给模型。新的调用仍可能再次提问。若必须取得用户决定，请使用 [Workflow 提问步骤](#workflow-questions)。

### Skill 和工具 {#skills-and-tools}

`skills` 显式列出相对于 Loom 的目录。这些目录须符合 [Agent Skills 格式](https://agentskills.io/specification)，目录名与技能名一致，`SKILL.md` 中包含 YAML 元数据和任务指令。Compiler 打包选定的目录，包括其中的 `references/` 或 `assets/`。Kernel 只提供选定的 `SKILL.md` 正文，不会把每个资源文件都传给模型。已声明的 Code 工具可以按需读取随包附带的参考资料。Skill 指令和 `allowed-tools` 不授予额外能力，随包附带的脚本也不会自动执行。

将 `tools` 声明为同一 Loom 中的 Code 对象列表，例如 `tools: [readGuidance]`。每个工具都需要非空白的 `description` 和在该 Agent 内唯一的显式 `name`。系统不会推断工具名，也不支持名称到 Code 的映射或内置字符串引用。只要 schema 匹配，同一定义也可以用作 Workflow 的 Code Step。每个工具都会收到本次 Run 的 `CodeContext`。

对于带参数的工具，请声明可以转换为对象类型 JSON Schema 的 `inputSchema`。省略时，Compiler 会提供只接受 `{}` 的 schema，工具以 `fn({}, context)` 的形式执行，不能悄悄丢弃参数。受管执行层负责应用实际的 Code 输入 schema 和可选的输出 schema。适配器只收到转换后的 JSON Schema 和普通 JSON 结果。工具没有返回结果时，可以告知模型执行已完成，无需虚构业务值。工具在限定范围内串行执行。失败、拒绝和取消都不会被当作 Agent 结果。

## Workflow 和 Step {#workflow-and-step}

声明 `workflow({ inputSchema, outputSchema })`，添加至少一个节点，再调用 `.build()`。构建后的定义既可以导出为入口，也可以用作同一个 Loom 内的组件。`WorkflowInput<typeof count>` 和 `WorkflowOutput<typeof count>` 描述公开边界，与内部的步骤组合无关。

```ts
import { workflow, loomInputSchema } from "@intloom/loom-sdk";
import { z } from "@intloom/loom-sdk/zod";

export const count = workflow({ inputSchema: z.string(), outputSchema: z.number() })
  .map("lines", text => text.split(/\r?\n/).filter(line => line.trim()))
  .map("length", lines => lines.length)
  .build();

export default workflow({ inputSchema: loomInputSchema, outputSchema: z.number() })
  .step("count", count, { input: ({ prompt }) => prompt ?? "" })
  .build();
```

Workflow 的两个 Schema 都必须可静态描述 JSON。可用基本类型、字面量、枚举、数组、元组、严格对象、字符串键记录、联合类型、可空值和只读值。可选字段限于对象内部。可用简单范围约束、无标志或仅带 `u` 的正则表达式。避免 `z.object()` 剥离字段、强制类型转换、默认值、自定义细化、数据转换和延迟求值。数据规范化放在序列内。Kernel 使用原始 Zod Schema 校验实际输入和每个正常出口。这些限制不扩展到内部组件的 Schema。

| 目标 | 含义 | 执行边界 |
| --- | --- | --- |
| `.step(name, component, options?)` | Code 或 Agent | 每次调用一个 EXE |
| `.step(name, child, options?)` | 已构建的 Workflow | 同一个 Run 内独立的输入和结果，只有其中的 Code 和 Agent 调用创建 EXE |
| `.step(name, ask(request), options?)` | 必须取得的决定 | 持久化的问题，无 EXE |
| `.map(name, transform)` | 同步的 JSON 纯转换 | 独立的历史和提交位置，无 EXE |

技术名须符合 `^[A-Za-z][A-Za-z0-9]*$`。同级名称唯一，不能遮蔽可见的外层结果。用 `label` 提供展示文案。组件步骤中的数据按以下顺序流转。

```text
parsed Workflow input / round input / preceding business value
→ optional input.transform(value, step)
→ selected input schema
→ target invocation
→ selected output schema
→ optional output.transform(value, step)
→ JSON validation and route selection
→ Workflow output validation on exit
→ commit value and next position together
```

`input: fn` 和 `output: fn` 分别等价于在对应边界设置 `{ transform: fn }`。同时需要 Schema 和转换时用 `{ schema, transform }`，只校验时用 `{ schema }`。Step Schema 会替代 Code 对应的默认值。子流程仍会校验自己的输入输出，Agent 仍会校验自己的结果。转换可以异步执行。I/O 放在 Code 中。

子流程从自己的输入开始，初始时没有本地结果。调用方只看到经过校验的返回值。双方共享 Run ID、固定构建、工作目录、Store、模型设置和文件回执。不支持递归和跨 Loom 调用。

转换函数接收 `(value, step)`。只读视图包含 `step.name`、`step.previous?.name`、`step.input`、`step.steps` 和 `step.loop`。`step.input` 是当前 Workflow 解析后的输入。`step.steps` 按本地名称提供先前的业务值，跳过的节点没有结果。分支汇合处接收各条可达路径传入值的联合类型。

### Workflow 提问步骤 {#workflow-questions}

如果 Workflow 必须等到用户决定后再继续，且服务重启后仍要保留等待状态，请使用独立提问步骤。下面的 `0.8` 示例先询问姓名，再用校验后的姓名生成确认问题：

```ts
import { ask, loomInputSchema, workflow } from "@intloom/loom-sdk";
import { z } from "@intloom/loom-sdk/zod";

export default workflow({ inputSchema: loomInputSchema, outputSchema: z.boolean() })
  .step("name", ask({
      mode: "text",
      question: "Which name should appear on the report?",
      schema: z.string().trim().min(1),
      allowDefer: true,
  }))
  .step("approve", ask(step => ({
      mode: "confirm",
      question: `Use ${step.steps.name?.value} on the report?`,
  })), { output: answer => answer.value })
  .build();
```

静态 `ask` 定义可用 Zod 或 JSON Schema。Kernel 可以从固定构建中重新加载原静态校验器。同步或异步的问题工厂接收步骤视图，必须返回可序列化的问题。此处可以使用 JSON Schema 或省略校验规则，不能返回依赖运行时闭包的 Zod 校验器。

步骤直接收到答案：`{ status: "answered", value }`；设置 `allowSkip: true` 后，也可能是 `{ status: "skipped" }`。暂缓后仍等待同一道题。`ask` 步骤可以指定 `label`、输出转换和 `route`。在问题本身声明校验规则。

Kernel 先保存问题再释放执行进程。校验未通过时问题保持待答；接受时先保存答案，再确认并继续。如果继续时失败，续跑会使用已保存的答案。只有当步骤结果和下一位置一起提交后，进度才会推进。

### 结果和流程控制 {#result-and-control}

每个成功的数据节点都返回 JSON 值。没有业务内容时显式返回 `null`。不允许省略返回值、返回 `undefined` 或 `Promise<void>`。`data`、`error`、`next` 都是普通业务字段。用领域联合表达预期内的拒绝，技术故障抛出异常。

省略 `route` 时按顺序继续。设置后，在输出转换完成时选择唯一目标：

- `route: "save"` 选择后续同级节点。
- `route: { by: "kind", cases: { ready: "save", needs_review: "explain" } }` 收窄判别联合。分支键是非空业务字符串，可以包含下划线。布尔和数字字段使用对应的字符串键。
- `route: { select: value => value > 0 ? "some" : "none", cases: { some: "save", none: "explain" } }` 保留完整的业务类型。`select(value, step)` 同步执行。
- `[END_WORKFLOW]` 从当前 Workflow 返回，即使当前位置在嵌套循环内。`[BREAK]` 和 `[CONTINUE]` 控制本 Workflow 内最近的一层循环。

声明所有可能的分支。未知分支键会使步骤失败。禁止回跳和跨作用域跳转。`.build()` 检查所有正常出口的类型。作为入口执行时，校验后的最终值成为 `RunOutcome.value`。

用 `intloom dev inspect [DIR] [--entry ID] [--json]` 检查源码，预览 Schema、节点、路由、模型用途和工具。`--step-effort` 通过 `documents.review.check` 定位 Agent。运行时路径包含索引，如 `documents[16].review.check`。

### 顺序循环 {#sequential-loops}

```ts
import { code, workflow } from "@intloom/loom-sdk";
import { z } from "@intloom/loom-sdk/zod";

const length = code({ fn: (s: string) => s.length });
export default workflow({ inputSchema: z.array(z.string()), outputSchema: z.number() })
  .forEach("rows", flow => flow.step("measure", length), {
    label: "Rows",
    initial: 0,
    reduce: (sum, n) => sum + n,
  })
  .build();
```

顺序循环可串联或嵌套。回调返回非空的循环体构建器。首个节点接收本轮元素或状态，`step.loop.input` 保留该原始值，`step.loop.index` 从 0 开始。循环体能读取先前的外层结果和本轮已提交的结果。循环外按循环名读取整体结果。

`forEach` 提供 `step.loop.total`，按顺序收集每轮末值，包括 `null`。`[CONTINUE]` 跳过本轮聚合，`[BREAK]` 聚合当前值后退出。可选的 `map` 在收集或 `reduce` 前执行。`initial` 和 `reduce` 必须一起提供。空输入返回 `[]` 或 `initial`。

`repeat` 把每轮末尾的状态传给下一轮，首轮输入与轮末状态类型须兼容。先判断 `until(state)`，再检查总轮数上限 `max`（可读 `step.loop.max`）。`[CONTINUE]` 消耗一轮并判断 `until`，`[BREAK]` 携带状态直接退出。达到上限时可用 `onLimit` 指定后续步骤接收最后状态；省略时任务终止失败。续跑保留轮数。`map`、`reduce` 和 `until` 应是同步纯函数。

续跑沿用原 Run ID、入口、固定构建、工作目录和已提交的输入。转换或路由失败后，可以复用已落盘的成功 EXE 或子流程返回值。已提交的 Map 不会重复执行。循环的 `map`、`reduce` 或 `until` 失败时只重做本轮末尾计算。结果落盘前已经发生的副作用仍可能重复，请使用幂等写入或业务键。
