# 执行模型 {#execution-model}

本页记录已确认的运行时职责。当前实现尚未覆盖完整模型，尝试启动 Run 前请先查阅[实现状态](/zh/skills/loom-develop/references/status)。

## 边界与职责归属 {#boundaries-and-ownership}

- Kernel 协调 Run 的生命周期、实际包绑定、能力、资源、取消和执行事实。
- 每次受理 Loom 调用时都会为选中的一个入口创建一个 Run。Workflow 的所有步骤共用这个 Run，按顺序执行。不同 Run 的执行时间可以重叠。
- 入口或 Workflow 步骤每执行一次 Code 或 Agent，就会记录一次组件执行。Agent 调用的 Code 工具共用该 Agent 的组件执行。Workflow 的编排和步骤之间的数据转换不会单独创建组件执行。
- 跨 Loom 调用尚未实现。按照目前的设计，调用另一个 Loom 的公开入口时，将创建子 Run。子 Run 负责自己的进度、结束状态和文件产物，父 Run 保存依赖引用。
- Code 的辅助函数在已有执行中按普通函数调用，不会动态调度子组件执行。提供给作者的上下文中没有 `context.exec`。

## 包发现与依赖 {#package-discovery-and-dependencies}

`package.json` 定义包标识。npm 分发包、解析依赖。Intloom 在数据目录里管理独立 Loom 的版本。只有当 Loom 必须在项目中运行时，才需要声明 `usage: project`。Kernel 从宿主指定的目录读取 npm 全局元数据，并检查所选 Intloom 项目中启用的 Loom。发现阶段不加载作者模块。

项目由目录自身的 `intloom.json` 标识。上级目录的配置、`package.json` 或选作输出位置的目录都不能确定项目身份。配置中的 `looms` 映射用于启用项目专用 Loom 并限定运行时可用的版本。

```json
{
  "schemaVersion": "0.6",
  "looms": {
    "@example/project-loom": "^1.2.0"
  }
}
```

npm 来源使用确切版本、语义化版本范围或 `*`（默认不含预发布版本）。即使没有 `package.json`，Kernel 也会优先使用根目录 `node_modules` 中的实际安装。在 `dependencies` 中声明后还可以按 Node 的规则查找提升到上级的包。项目本地安装由用户自行管理。本地和全局都缺包时，`intloom project add` 可以通过 `npm install -g --ignore-scripts` 全局安装。详见[安装解析](https://intloom.ai/zh/docs/reference/intloom-json#resolve)。

npm 来源的实际版本必须满足 `looms` 以及所有可比较的 npm 版本要求。本地安装损坏或不兼容时会报错，不会改用全局版本。如果 npm 指定的来源无法用版本描述，必须使用实际安装的本地依赖。

要测试项目专用 Loom，使用 `intloom project add ../notes/dist`。CLI 从调用目录解析路径，再相对真实项目根目录保存为 `file:../notes/dist` 等值。`project-file` 来源必须是完整的项目专用 Loom，包名和依赖版本范围须匹配。构建无效时直接报错，不回退 npm，也不会自动构建。`project add NAME` 复检已有来源，`project add NAME@RANGE` 切换到 npm，`project remove NAME` 停用该包并保留构建和数据。

在普通 Run 中准备业务目录和文件。启用时可针对 Compiler 识别的已有路径提示用户，不会执行 Loom 或授予覆盖权限。真实根目录和包名标识共享 Store，切换版本或安装来源时保持一致。项目文件应保留足够的业务信息，支持克隆或移动后从全新 Store 开始使用。

对于独立 Loom，[CLI](https://intloom.ai/zh/apps/cli/README#run-a-loom) 将位置参数解析为包名后，可以请求安装。省略版本时优先使用默认版本，其次导入完整的全局安装，最后才从 npm 获取。`NAME@VERSION` 可以新增一个版本，保留默认值。使用 `--package NAME` 时，包必须已经安装。导入后的 Loom 沿用原设置和共享 Store，更换 npm 前缀也不影响。该名称下的所有受管版本都共享这些数据。

绑定记录实际的包标识、版本、目录和来源，并单独记录项目目录。即使用了全局安装的包，仍在所选项目中运行。有关如何列出、加载和启动选定的 npm Loom，请参阅 [Kernel 发现 API](https://intloom.ai/zh/packages/kernel/README#npm-loom-discovery)。安装发生变化后必须重新选择。Kernel 将经过验证的构建产物及其实际解析出的运行时依赖以固定副本保存在所选数据目录中。构建 ID 描述打包的文件和结构，安装 ID 还涵盖实际解析出的依赖树。

将来支持子 Loom 后，应按 npm 的常规依赖规则，从调用方 Loom 的实际安装树中解析依赖。子依赖缺失或不兼容时，需要修复安装。请勿借用无关的全局包，也不要从业务工作目录中选择其他版本。目前尚未实现跨 Loom 执行。

## 共享的定义读取逻辑 {#shared-definition-reading}

SDK 负责通用的语义规则，包括选择模块导出、定义分类与校验、识别受支持的 schema、匹配引用类型和报告共通的失败信息。Compiler 和 Kernel 遵循同一套规则，避免各自解释 Loom。

各宿主仍负责实际文件解析、原生模块导入及其运行环境。SDK 不会因此引入 Node 的文件系统或进程代码、Kernel 服务或额外的加载器包。各宿主分别创建自己的函数和 schema 对象，不会把已检查的对象序列化后交给另一个进程还原。语义一致并不能保证未来的依赖树、权限或平台行为相同。

SDK 提供以下共享读取器。

```ts
readDefinition(namespace, exportName, expectedKind?);
readSchema(namespace, exportName);
readEntryTransform(namespace, exportName);
```

这些同步读取器来自 `@intloom/loom-sdk/framework`。`readDefinition` 解析带类型的入口或直接声明的 Code、Agent、Workflow，并检查是否符合预期类型。`readSchema` 和 `readEntryTransform` 选择公开 schema 和适配器，不会解析样例数据或执行回调。业务 schema 仍然可以是异步的。读取成功时保留原始值或引用。遇到预期的契约错误时返回 `{ ok: false, issues }`，每个问题都带有 `code`、`message` 和逻辑 `path`。宿主补充文件和源码位置，并处理原生模块导入失败。指定的具名导出不存在时，不会自动改用其他导出。

除了检查声明、类型和资源，Compiler 的产物验收还能证明准备好的输出在**当前环境**下可以加载和解析。它不会独立安装该包、启动 Kernel 或调用业务函数及模型。准备阶段先在一个新进程中发现定义，再补全清单和资源，随后用生成的引用在另一个新进程中加载准备完毕的包。完整的检查和构建流程见[编写与验证](/zh/skills/loom-develop/references/verification#check-and-build)。

`openKernel()` 创建的嵌入式宿主和本地服务客户端使用相同的操作。`kernel.call("resolveLoom", { directory })` 选择已构建的独立包。选择受管默认版本或全局包时传入 `{ name }`，选择确切版本时传入 `{ name, version }`，选择项目专用 Loom 时传入 `{ name, projectDir }`。响应中的 `loom` 给出绑定信息，响应还包括展示信息和所选入口的输入提示。预览只读取清单，不导入业务模块。调用方负责收集输入。Run 进程在准备阶段将加载的结构与清单比对，并执行输入校验。详见 [Kernel API](https://intloom.ai/zh/packages/kernel/README#code-runs)。

有多个入口时，初次预览会列出全部 `entries` 和已声明的 `defaultEntry`。传入 `entryId` 可以预览某个入口的 `input` 和 `entryKind`。带 `reasoningEffort` 的预览需要选定一项，省略 ID 时使用默认入口。

调用 `startRun` 时传入同一个 ID 即可执行预览过的操作。省略 `entryId` 时，Kernel 使用唯一入口或已声明的默认入口。指定未知 ID 或漏选必选项时，会在创建 Run 前失败。续跑沿用原来的入口。

还可向 `resolveLoom` 传入 `{ directory, inspectOnly: true }` 预览项目专用 Loom，无须启用、打开 Store 或检查项目设置。启动时使用项目绑定。

独立 Loom 的本地构建通过构建目录的真实路径和 Loom 包名标识来源。在同一路径重新构建时保留 Store。不同目录或受管 npm 安装各自保存数据，即使包版本相同。

源码、构建元数据和 `context.loom` 中都应保留原始包名和版本。由宿主在来源标识中注明本地来源，不要改写 npm 包。Run 会记录本次调用实际使用的包、版本、位置和来源。即使版本未变，重新构建后构建 ID 也可能变化。续跑时，Kernel 会核验为原 Run 保留的副本。如果副本缺失或已被修改，Kernel 会拒绝续跑。

[CLI](https://intloom.ai/zh/apps/cli/README#run-a-loom) 能够运行本地构建产物或已安装的包、收集 JSON 输入、回答问题、读取 History，并显式续跑符合条件的 Workflow。它采用常规的 Kernel 服务、数据根目录和结果契约。Studio 尚未接入运行功能，也尚不支持手动清除单个 Loom 的数据。重新构建不会清除数据。使用客户端或恢复功能前，请查阅[实现状态](/zh/skills/loom-develop/references/status)。

## 目录与本地访问 {#directories-and-local-access}

包来源、项目目录、业务工作目录 `workDir` 和 Kernel 数据目录 `dataDir` 各有用途。全局 npm 安装目录永远不会成为默认的业务工作目录。服务进程的当前目录也不会被隐式当作客户端请求的目录。

- 项目专用 Loom 无论安装在哪里，都绑定到所选项目的真实根目录。传入不同的工作目录会报错，不会因此切换项目或退回全局版本。
- 独立 Run 优先使用为本次 Run 选择的工作目录，其次使用为此 Loom 保存的目录。如果两者均未设置且允许自动分配，Kernel 会使用所绑定 Loom 的 `runs/<runId>/` 目录。选择某个项目作为输出目录不会改变包绑定。
- 设置 `requireWorkDir: true` 后，必须提供项目根目录或明确选择的目录。自动分配的目录不符合要求。
- 每个 Run 都有独立的 `tempDir`。未来子 Loom 的目录选项尚未确定。

暂停、等待回答、可恢复失败及等待处理的中断都会保留 `tempDir`。正常完成、取消、无法恢复的失败或显式 `abandon` 后会清理临时目录。需长期保留的文件应写入工作目录。

受信任的本地 Loom 具有用户本人访问文件系统和执行命令的权限。文件和命令操作不会触发 Kernel 的审批提示，但仍可能因常规操作系统限制而失败。用户选定的输入用于标识任务资源。声明的权限摘要只起说明作用。内部数据根目录及其子目录不能选作外部 `workDir`。当不同 Loom 使用同一个外部工作目录时，Kernel 会记录这一情况。

Code 和 Workflow 入口收到的标准文件和目录输入是真实绝对路径。Kernel 保留外部文件引用。执行和续跑期间请保持原件可用。自定义 JSON 中的字符串仍由业务解释。

## 业务结果与运行时事实 {#business-results-and-runtime-facts}

### 执行时的运行环境信息 {#execution-runtime-information}

目前已实现两组来自不同进程的信息。**`context.runtime` 描述 Kernel 进程的环境**，**组件执行诊断元数据描述实际调用 Code 或 Agent 的进程**。两者都只提供只读信息，不包含 Kernel 服务、客户端计算机配置档案、`local-build` 标记或原始环境变量字典。当前运行时支持的执行能力见[实现状态](/zh/skills/loom-develop/references/status)。

| 字段 | 含义 |
| --- | --- |
| `locale` | 所描述的进程中实际生效的区域设置 |
| `timeZone` | 该进程中实际生效的时区标识符 |
| `platform` | 该进程所在的操作系统平台 |
| `arch` | 进程架构，不代表物理 CPU 的型号 |
| `nodeVersion` | 该进程使用的 Node.js 版本，与 `context.kernel.version` 中的框架包版本分开记录 |

两组信息共用以下包含五个字段的类型。

```ts
interface RuntimeInfo {
  readonly locale: string;
  readonly timeZone: string;
  readonly platform: string;
  readonly arch: string;
  readonly nodeVersion: string;
}

// On CodeContext:
// readonly runtime: RuntimeInfo;
```

SDK 负责公开类型和只读契约。Kernel 通过专用模块只采集这些字段，形成不含敏感信息的视图。组装 Context 时只需调用简单的信息读取函数，编排代码无需了解底层采集细节。采集器不管理任务状态、权限、存储或业务工作。

启动或续跑 Run 时，Kernel 记录自身环境，通过 `context.runtime` 提供给 Code。Code 执行器在实际可执行文件及其配置生效后，另行记录工作进程的环境信息。Agent 执行记录适配器所在的 Kernel 宿主进程的运行环境。内置适配器将与模型服务的通信交给独立进程处理。比较这两组信息可以解释 `nodePath`、架构或执行设置造成的差异，二者不能相互替代。后续读取使用已记录的快照，不会重新探测环境或调用时钟 API。

组件执行的诊断上下文只保留明确指定的必要信息，包括提供给执行方的 Kernel 和 Loom 信息、Kernel 运行环境快照，以及一份单独的实际执行环境快照。它们持久化在 `ExecutionRecord.metadata` 中，分为 `context: { kernel, loom, runtime }` 和记录实际环境的独立字段 `runtime`。既有的执行关联和输入数据仍由原模块负责。目录信息从关联的 Run 读取，不复制到运行环境信息中。请勿序列化整个 CodeContext、取消信号、方法、资源句柄或原始环境。诊断元数据与作者的业务 `value` 及输出 schema 分开处理。

Kernel 在创建组件执行时便记录元数据，此时还未调用作者的 Code 或 Agent 适配器，无需等到执行成功。即使执行失败、取消或进程崩溃，已知的元数据仍会保留。如果输入准备阶段没有创建组件执行，系统也不会为了诊断而补建一条。缺少元数据的历史记录仍可读取，不会用后来的环境信息补齐缺失字段。

这份信息中不得包含用户名、主机名、用户主目录路径、IP、PID、凭据、令牌、原始 `process.env` 或完整的 `process.versions` 对象。既有的执行标识、目录、Kernel 和 Loom 版本、能力及运行时观测信息各自遵循原有契约，不在此处重复记录。

执行设置决定环境。Kernel 和 Code 分别报告各自实际生效的环境值，无法通过这些信息修改环境。该契约本身不会改变环境变量的继承方式，也没有规定自动转发宿主区域设置的策略。服务超时和 Kernel 调度同样不受影响。等待期间的反馈由 CLI 负责。

每个进程在相应边界使用专用的运行环境信息采集器。Code 收到冻结的 Kernel 运行环境快照，SDK 将其字段和引用都声明为只读。Hello 使用其中的区域设置和时区。Code 工作进程配置的时区仍可能不同，组件执行诊断信息中可以看到这一差异。

作者通过 CodeContext 接入这些信息。Workflow 编排不会创建自己的组件执行，模型提示词也不会收到内部诊断封装。上述行为不能证明 CLI 或 Studio 的运行界面或某个发布版本已经通过验证。

### 内部组件执行结果封装 {#internal-execution-result-envelope}

Kernel 将 Code 和 Agent 的实际调用统一封装为内部结果 `{ result, value?, metadata, agent? }`。`result` 记录技术层面的成功、失败或取消。存在业务返回值时，`value` 保存经过校验的值。`metadata` 提供诊断信息。可选的 `agent` 包含 Kernel 采集到的模型及用量信息。Run 受理后，准备阶段可能在任何调用发生前就失败。此时失败信息记录在 Run 上，不会创建组件执行。

Loom 作者无需返回、导入、解包或校验这层封装。`fn` 直接返回业务值或抛出普通错误。它的输出 schema 只看到业务值。Workflow 的输出转换同样只收到业务值，不接收 Kernel 元数据。没有返回值与返回 `null`、`false`、零或空文本含义不同。失败或取消的结果封装不会把迟到或未经校验的数据当成业务值。

运行时只在创建组件执行时持久化一次元数据。完成记录保留技术结果、可选的业务值和 Agent 执行信息。用 `kernel.call("historyDetail", { runId, executionId })` 查看一次调用。状态为 `found` 时，响应中的 `execution` 包含已记录的 `metadata`，调用结束后还会包含 `completion`。Kernel 负责选择 schema、管理 Run 状态和采集元数据。

一次 Agent 执行可以包含多轮模型交互和多次 Code 工具调用。宿主侧的适配器请求受管执行进程在本次 Run 的 Context 中调用已声明的工具。如有调用记录，可在 `execution.toolCalls` 中查看。History 和 Run 订阅会报告每次调用的开始和结果，不保留完整的参数或工具返回值。中断时仍未结束的活动不会被标记为成功。只有适配器取得模型用量时才会报告相应数据。

### Run 状态、更新与结果 {#run-state-updates-and-results}

Kernel 通过 `{ kind: "open" }` 或 `{ kind: "ended", reason: "completed" | "failed" | "cancelled" }` 表示本次执行是否已经提交最终结论。尚未结束的 Run 可能处于准备、等待回答、暂停中、已暂停、取消中或中断状态。执行阶段、待回答问题和文件情况是单独记录的事实。Loom 代码不会收到或设置自身 Run 的技术结论。

| 操作 | 职责 |
| --- | --- |
| `kernel.call("state", { runId })` | 返回 `not-found` 或带有 `snapshot` 的 `found`。快照包括 `state`、`revision` 和对应的事件游标 `cursor` |
| `kernel.subscribeRunState(runId, { cursor })` | 从快照游标之后按顺序接收通知，续跑前后保持连续。只有包含 `updateState` 的事件会改变本地状态。还可传入 `signal` 和 `fileDeltas`，详见 [Kernel 使用示例](https://intloom.ai/zh/packages/kernel/README#following-the-state-of-one-run) |
| `kernel.call("history", { runId })` | 按提交顺序读取一页摘要。将 `nextCursor` 作为 `cursor` 传入可继续翻页。用 `kernel.call("historyDetail", { runId, historyId })` 查看单条记录的详情，详见[历史与结果](https://intloom.ai/zh/packages/kernel/README#reading-history-and-results) |
| `kernel.call("result", { runId })` | 即使没有订阅，也会立即返回 `not-found`、`not-ready` 或带有当前 `outcome` 的 `ready` |

`kernel.call("runs", { status: "open" })` 按状态筛选摘要。要查看已结束的任务，将状态改为 `"ended"`。`waitRun`、`getRunResult` 等读取底层记录的方法由 `@intloom/kernel/diagnostics` 提供的诊断服务使用。通过 `openKernel()` 接入的应用用 `call("result", …)` 读取公开结果。

Kernel 持久化 RunState 及续跑需要的事实，包括准备好的输入、已提交的步骤结果和已接受的答案。客户端的 `state` 视图包含生命周期、标识、进度、交互、诊断信息和结果可用性。快照与游标对应同一个一致的读取时点。客户端从该游标之后继续接收更新，并根据变更类型更新本地视图。Kernel 连接、执行进程句柄和凭据不写入记录。

业务结果正文不通过状态流传输。重新连接时，可以按 ID 读取当前 Outcome，也可以从最后应用的游标处继续。如果回放存在缺口，需要重新获取快照。使用相同 ID 续跑失败的 Workflow 时，Run 会重新变为 `open`，当前 Outcome 变为 `not-ready`。此前已提交的最终结论仍保留在 History 中。

结果就绪后，`snapshot.state.elapsedMs` 是 `updatedAt` 与 `createdAt` 相差的毫秒数，包括等待和中断的时间。执行期间，`updatedAt` 表示最后一次更新的时刻，显示实时耗时应使用当前观察时间。组件执行的 `createdAt` 和 `completedAt` 记录一次调用的起止时间，其中也包括等待时间。

### 业务值与观测信息 {#business-values-and-observations}

`RunOutcome.value` 是 Code 或 Agent 的公开结果，或 Workflow 通过校验的 JSON 返回值。`data`、`error` 和 `next` 都是普通字段。`null`、`false`、`0` 和空字符串都保留为有效值。独立 Code 返回 `void` 时结果中没有 `value`。

客户端调用 SDK 的 `readLoomOutcome(outcome.value)`。该函数**只在根节点**识别 SDK 的 `intloom.loom-outcome/v1` 格式，并忽略已知 v1 对象中的附加字段。如果返回 `undefined` 且原始结果有值，应展示原始文本或 JSON。未知格式和格式错误的展示字段不会影响 Run 的技术结论。详见[作者侧示例](/zh/skills/loom-develop/references/code#returning-a-result-for-people-and-programs)。

Kernel 分别报告 Run 的技术 `status`、可能出现的技术 `error`、已确认的 `files`（包括失败或取消之前写入的文件），以及检查声明路径得到的 `outputs`。声明的文件缺失属于一项检查结果。文件缺失或业务拒绝都不会将正常完成的执行改判为技术失败。

文件回执标识路径，不保留文件内容的历史副本。当前尚不支持跨 Loom 执行，也没有 `step.childRun` 视图。按照目前的规划，子 Run 完成收尾后，父 Run 才能取得它的业务结果。

## Code 调用前的准备 {#code-invocation-preparation}

提交时可以携带客户端生成的请求 UUID。如果提交响应丢失，可通过 [CLI 回执查询命令](https://intloom.ai/zh/apps/cli/README#recover-a-submission-receipt)找到已受理的 Run。暂时查不到的回执稍后仍可能出现。请求 ID 用于防止重复受理，但重新执行尚未提交的 Workflow Step 仍可能再次产生外部影响。

Kernel 在受理和续跑前检查选中入口的全部模型用途，包括条件分支和循环内的步骤。纯 Code 入口无需配置模型。缺少的用途会一次列出。

调用 `fn` 前，Kernel 会校验 Code 的公开输入。校验失败时，Kernel 将准备失败信息记在 Run 上，不创建组件执行。校验成功后，Kernel 创建一次组件执行，调用 `fn` 并校验返回值，再进入后续转换。即使组件执行成功，Run 仍可能在路由选择或收尾时失败。

Agent 入口在准备公开输入和 Agent 请求期间也保持 `preparing` 状态。准备成功后启动一次 Agent 执行，不会启动 Workflow。Kernel 调用配置好的模型，校验结果后再结束 Run。即使 Run 已受理，不可用的输入、结果 schema 或工具声明仍可能使其在发出模型请求或创建组件执行之前失败。

业务数据跨越进程或持久化边界时必须兼容 JSON，包括准备好的输入和原始返回结果。在允许使用 `void` 的场景中，它表示没有业务返回值。`null`、`false`、零和空文本仍是实际值。请在返回前将 JavaScript 实例转换为兼容 JSON 的数据。

Kernel 在同一个受管执行环境中解析输入、调用 Code 函数并解析输出。Kernel 主进程管理连接、接口访问和执行记录。

## 取消、错误与恢复 {#cancellation-errors-and-recovery}

作者使用普通错误报告失败，并通过收到的信号配合取消。运行时会忽略可能推动已取消 Run 继续执行的迟到结果。业务拒绝用领域值表达，可以正常完成。

准备阶段、等待 schema 解析和实际执行都受同一次 Run 取消操作控制。异步解析本身无法中断任意回调。取消宽限期结束后，宿主可以终止受管进程。关闭观测迭代器只会停止观测，不会停止任务。系统没有针对 schema 单独设置超时或重试策略。

使用 `pause` 停止 Workflow 的当前尝试，任务仍未结束。Kernel 等待工作进程和受管命令停止，保留临时材料。取消优先。独立 `ask` 步骤保留待答问题和原步骤尝试。已终止的 Code 或 Agent 调用中的提问需要重新尝试。独立的 Code 和 Agent 入口无法暂停或续跑。

续跑沿用原 Run ID、入口、固定构建、工作目录和已提交的输入。Kernel 按完整路径恢复活动调用和循环。转换失败后可复用已记录的成功组件执行或子流程返回值。已提交的 Map 不会重复执行。循环的 `map`、`reduce` 或 `until` 失败时只重做本轮末尾计算。结果落盘前已经发生的副作用仍可能重复。存在路径时，可在业务键中使用 `formatStepPath(context.stepPath)` 区分不同轮次。

暂停和等待中的 Workflow 保留模型引用。Kernel 只记录环境变量名，重启后请重新提供值。若回答已保存但未能继续执行，请续跑原 Run，无需再次提交答案。

续跑加载的是 Kernel 为原 Run 保留并核验过的构建和依赖副本。重新构建或移除原目录不会替换这份副本。如果保留的副本缺失或已被修改，Kernel 会拒绝续跑。外部输入和工作目录中的文件仍可能发生变化。

宿主崩溃后，本地 Kernel 服务会检查之前的工作进程和受管命令进程组。确认它们停止后，即可根据已记录的事实完成 Run 收尾，无需加载原始构建产物或调用 Step。如果无法充分确认它们已停止，结果会保持 `not-ready`。只有显式续跑才会再次执行 Step。

CLI 0.9.2 使用 Kernel 0.9.2，可以沿用 CLI 0.8.4 的数据目录。从 0.8 以前的 Kernel 升级时，请用原版 CLI 完成旧任务、停止服务并备份整个数据目录。指定新的 `--data-dir DIR`，重新配置所需模型。保留旧目录，以便用对应版本访问原有数据。Kernel 拒绝不兼容的服务和数据库，不会自动导入旧任务、设置或 Store。
